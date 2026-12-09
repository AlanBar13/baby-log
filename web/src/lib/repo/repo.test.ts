import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memory';
import { createRepo } from './repo';

const input = {
  householdName: 'Casa', memberName: 'Ana', role: 'parent' as const, color: '#aabbcc',
  baby: { name: 'Bebé', due_date: '2026-12-01', sex: null, birth_at: null }
};
let clock = 1_700_000_000_000;
const now = () => clock;
async function setup() {
  const db = await openMemoryDb();
  return { db, repo: await createRepo(db, { now }) };
}
const outbox = async (db: Awaited<ReturnType<typeof openMemoryDb>>) =>
  (await db.query<{ n: number }>('SELECT count(*) AS n FROM outbox'))[0]!.n;
const hlcOf = async (db: Awaited<ReturnType<typeof openMemoryDb>>, id: string) =>
  (await db.query<{ hlc: string }>('SELECT hlc FROM events WHERE id = ?', [id]))[0]!.hlc;

describe('repo', () => {
  it('session is null before onboard, full after', async () => {
    const { repo, db } = await setup();
    expect(await repo.getSession()).toBeNull();
    await repo.onboard(input);
    const s = await repo.getSession();
    expect(s?.household.name).toBe('Casa');
    expect(s?.member.display_name).toBe('Ana');
    expect(s?.baby.name).toBe('Bebé');
    expect(await outbox(db)).toBe(3);
  });

  it('hlc strictly increases even if the clock goes back 1h; reopen keeps state', async () => {
    const { repo, db } = await setup();
    await repo.onboard(input);
    const a = await repo.startEvent('contraction', {});
    clock -= 3_600_000;
    const b = await repo.startEvent('contraction', {});
    expect((await hlcOf(db, b.id)) > (await hlcOf(db, a.id))).toBe(true);
    const again = await createRepo(db, { now });
    expect(again.deviceId).toBe(repo.deviceId);
    expect(await again.getSession()).not.toBeNull();
    const c = await again.startEvent('contraction', {});
    expect((await hlcOf(db, c.id)) > (await hlcOf(db, b.id))).toBe(true);
    clock += 3_600_000;
  });

  it('event lifecycle and tombstone', async () => {
    const { repo, db } = await setup();
    await repo.onboard(input);
    const e = await repo.startEvent('contraction', {}, clock - 1000);
    await repo.startEvent('fetal_movement_session', { count: 2 }, clock - 5000);
    expect((await repo.getOpenEvent('contraction'))?.id).toBe(e.id);
    await repo.endEvent(e.id);
    expect(await repo.getOpenEvent('contraction')).toBeNull();
    expect(await repo.listEvents({ type: 'contraction' })).toHaveLength(1);
    expect(await repo.listEvents({ type: 'contraction', since: clock })).toHaveLength(0);
    let seen: string[] = [];
    repo.subscribe((t) => (seen = t));
    await repo.deleteEvent(e.id);
    expect(seen).toEqual(['events']);
    expect(await repo.listEvents({ type: 'contraction' })).toHaveLength(0);
    const r = await db.query('SELECT deleted FROM events WHERE id = ?', [e.id]);
    expect(r[0]!.deleted).toBe(1);
    expect(await db.query("SELECT 1 FROM outbox WHERE row_id = ?", [e.id])).toHaveLength(1);
  });

  it('invalid data throws and writes nothing', async () => {
    const { repo, db } = await setup();
    await repo.onboard(input);
    const e = await repo.startEvent('fetal_movement_session', { count: 1 });
    const before = await db.query('SELECT hlc FROM events');
    await expect(repo.startEvent('fetal_movement_session', { count: -1 })).rejects.toThrow();
    await expect(repo.updateEvent(e.id, { data: { count: -1 } })).rejects.toThrow();
    expect(await db.query('SELECT hlc FROM events')).toEqual(before);
    expect(await outbox(db)).toBe(4);
    await repo.updateEvent(e.id, { data: { count: 5 } });
    expect((await repo.getOpenEvent('fetal_movement_session'))?.data).toEqual({ count: 5 });
  });

  it('appointments', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    const late = await repo.createAppointment({ kind: 'prenatal', scheduled_at: 2000, questions: ['a', 'b'] });
    await repo.createAppointment({ kind: 'pediatra', scheduled_at: 1000 });
    expect(late.questions.every((q) => !q.answered && q.id)).toBe(true);
    await repo.updateAppointment(late.id, {
      questions: late.questions.map((q, i) => (i === 0 ? { ...q, answered: true } : q))
    });
    const list = await repo.listAppointments();
    expect(list.map((a) => a.scheduled_at)).toEqual([1000, 2000]);
    expect(list[1]!.questions.map((q) => q.answered)).toEqual([true, false]);
  });

  it('concurrent starts get distinct hlcs', async () => {
    const { repo, db } = await setup();
    await repo.onboard(input);
    const [a, b] = await Promise.all([repo.startEvent('contraction', {}), repo.startEvent('contraction', {})]);
    expect(await hlcOf(db, a.id)).not.toBe(await hlcOf(db, b.id));
  });
});

describe('repo review fixes', () => {
  it('onboard twice throws and writes nothing more', async () => {
    const { repo, db } = await setup();
    await repo.onboard(input);
    await expect(repo.onboard(input)).rejects.toThrow('already onboarded');
    expect((await db.query('SELECT id FROM households')).length).toBe(1);
  });

  it('a throwing listener does not fail the write or block others', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    let called = false;
    repo.subscribe(() => { throw new Error('boom'); });
    repo.subscribe(() => (called = true));
    await repo.startEvent('contraction', {});
    expect(called).toBe(true);
  });

  it('rejects invalid limit', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    await repo.startEvent('contraction', {});
    await repo.startEvent('contraction', {});
    for (const limit of [0, -1, 1.5, NaN]) await expect(repo.listEvents({ type: 'contraction', limit })).rejects.toThrow();
    expect(await repo.listEvents({ type: 'contraction', limit: 1 })).toHaveLength(1);
  });

  it('patches cannot override protected fields', async () => {
    const { repo, db } = await setup();
    await repo.onboard(input);
    const e = await repo.startEvent('contraction', {});
    const evil = { id: 'x', household_id: 'x', deleted: true, member_id: 'x', baby_id: 'x', type: 'fetal_movement_session', device_id: 'x', note: 'ok' };
    await repo.updateEvent(e.id, evil as never);
    const [row] = await db.query('SELECT * FROM events');
    expect(row).toMatchObject({ id: e.id, household_id: e.household_id, deleted: 0, member_id: e.member_id, baby_id: e.baby_id, type: 'contraction', note: 'ok' });
    expect(row!.device_id).toBe(repo.deviceId);
    await repo.updateBaby({ id: 'x', deleted: true, name: 'N' } as never);
    expect((await repo.getSession())?.baby.name).toBe('N');
  });

  it('listener calling getSession during onboard notification sees the session', async () => {
    const { repo } = await setup();
    let seen: unknown = 'unset';
    repo.subscribe(() => { void repo.getSession().then((s) => (seen = s)); });
    await repo.onboard(input);
    await new Promise((r) => setTimeout(r, 20));
    expect(seen).not.toBeNull();
    expect(seen).not.toBe('unset');
  });
});
