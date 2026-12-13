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
    await repo.endEvent(a.id);
    clock -= 3_600_000;
    const b = await repo.startEvent('contraction', {});
    await repo.endEvent(b.id, clock + 1);
    expect((await hlcOf(db, b.id)) > (await hlcOf(db, a.id))).toBe(true);
    const again = await createRepo(db, { now });
    expect(again.deviceId).toBe(repo.deviceId);
    expect(await again.getSession()).not.toBeNull();
    const c = await again.startEvent('contraction', {});
    expect((await hlcOf(db, c.id)) > (await hlcOf(db, b.id))).toBe(true);
    clock += 3_600_000;
  });

  it('startEvent returns the open event of the same type; endOpenEvents closes all', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    const a = await repo.startEvent('sleep', {});
    expect((await repo.startEvent('sleep', {})).id).toBe(a.id);
    expect(await repo.listEvents({ type: 'sleep' })).toHaveLength(1);
    await repo.endOpenEvents('sleep');
    expect(await repo.getOpenEvent('sleep')).toBeNull();
  });

  it('rejects ended_at before started_at', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    const e = await repo.startEvent('sleep', {}, clock);
    await expect(repo.endEvent(e.id, clock - 1)).rejects.toThrow();
    await expect(repo.updateEvent(e.id, { ended_at: clock - 1 })).rejects.toThrow();
    await expect(repo.updateEvent(e.id, { started_at: clock + 5, ended_at: clock })).rejects.toThrow();
    await repo.endEvent(e.id, clock);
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
    const [a, b] = await Promise.all([repo.startEvent('contraction', {}), repo.startEvent('fetal_movement_session', { count: 1 })]);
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

  it('addEvent validates, stores end/note; listEvents types/since/until; undo stop', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    await expect(repo.addEvent('fetal_movement_session', { count: 'x' } as never)).rejects.toThrow();
    const a = await repo.addEvent('fetal_movement_session', { count: 1 }, { startedAt: 1000, endedAt: 2000, note: 'n' });
    expect(a).toMatchObject({ started_at: 1000, ended_at: 2000, note: 'n' });
    const b = await repo.addEvent('contraction', {}, { startedAt: 3000 });
    await repo.addEvent('contraction', {}, { startedAt: 5000 });
    const both = ['contraction', 'fetal_movement_session'] as const;
    expect((await repo.listEvents({ types: [...both] })).map((e) => e.started_at)).toEqual([5000, 3000, 1000]);
    expect((await repo.listEvents({ types: [...both], since: 1000, until: 5000 })).map((e) => e.started_at)).toEqual([3000, 1000]);
    expect(await repo.listEvents({ type: 'contraction', limit: 1 })).toHaveLength(1);
    await repo.endEvent(b.id, 4000);
    expect(await repo.getOpenEvent('contraction')).not.toBeNull(); // the 5000 one
    await repo.updateEvent(b.id, { ended_at: null, note: 'x' });
    expect((await repo.listEvents({ type: 'contraction', since: 3000, until: 3001 }))[0]).toMatchObject({ ended_at: null, note: 'x' });
  });

  it('recordBirth sets birth fields', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    await repo.recordBirth({ birth_at: 1234, birth_weight_g: 3200, apgar_1: 8, blood_type: 'O+' });
    expect((await repo.getSession())?.baby).toMatchObject({ birth_at: 1234, birth_weight_g: 3200, apgar_1: 8, blood_type: 'O+' });
  });

  it('photos round-trip and stay out of sync/export', async () => {
    const { repo, db } = await setup();
    await repo.onboard(input);
    const bytes = new Uint8Array([0, 1, 2, 255, 128]);
    const pid = await repo.savePhoto(new Blob([bytes], { type: 'image/jpeg' }));
    const got = await repo.getPhoto(pid);
    expect(got?.type).toBe('image/jpeg');
    expect(new Uint8Array(await got!.arrayBuffer())).toEqual(bytes);
    expect(await outbox(db)).toBe(3);
    expect(JSON.stringify(await repo.exportAll())).not.toContain(pid);
    await repo.deletePhoto(pid);
    expect(await repo.getPhoto(pid)).toBeNull();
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

  it('reminders keep boolean enabled and object rule through export/import and toWire/applyRemote', async () => {
    const a = await setup();
    await a.repo.onboard(input);
    const r = await a.repo.createReminder({ kind: 'medication', rule: { name: 'Vit D', every_min: 480, start_at: 1000, until: null }, enabled: false });
    const rule = { name: 'Vit D', every_min: 480, start_at: 1000, until: null };
    const b = await setup();
    await b.repo.importFile(await a.repo.exportAll());
    const imported = (await b.repo.listReminders()).find((x) => x.id === r.id);
    expect(imported?.enabled).toBe(false);
    expect(imported?.rule).toEqual(rule);

    clock += 1000;
    await a.repo.updateReminder(r.id, { enabled: true });
    const wire = (await a.repo.pendingChanges(100)).filter((w) => w.table === 'reminders');
    expect(await b.repo.applyRemote(wire)).toBe(1);
    const synced = (await b.repo.listReminders()).find((x) => x.id === r.id);
    expect(synced?.enabled).toBe(true);
    expect(synced?.rule).toEqual(rule);
  });
});

describe('phase 5 medical tables', () => {
  it('measurements: create, update, delete, ordered list, outbox', async () => {
    const { repo, db } = await setup();
    await repo.onboard(input);
    const base = await outbox(db);
    const b = await repo.createMeasurement({ measured_at: 2000, weight_g: 3500, source: 'home' });
    const a = await repo.createMeasurement({ measured_at: 1000, length_cm: 50, head_cm: 34, source: 'doctor' });
    await repo.updateMeasurement(b.id, { weight_g: 3600 });
    expect((await repo.listMeasurements()).map((m) => [m.id, m.weight_g])).toEqual([[a.id, null], [b.id, 3600]]);
    await repo.deleteMeasurement(a.id);
    expect(await repo.listMeasurements()).toHaveLength(1);
    expect(await outbox(db)).toBe(base + 2);
  });

  it('catalog + doses CRUD', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    const v = await repo.createCatalogEntry({ name: 'X', dose_label: '1a', recommended_age_days: 60 });
    expect(v.source).toBe('custom');
    await repo.updateCatalogEntry(v.id, { dose_label: '2a' });
    const d = await repo.createDose({ catalog_id: v.id, applied_at: 5000, lot: 'L1' });
    await repo.updateDose(d.id, { place: 'Clínica' });
    expect((await repo.listCatalog())[0]!.dose_label).toBe('2a');
    expect((await repo.listDoses())[0]).toMatchObject({ lot: 'L1', place: 'Clínica', reaction_note: null });
    await repo.deleteDose(d.id);
    await repo.deleteCatalogEntry(v.id);
    expect(await repo.listDoses()).toHaveLength(0);
    expect(await repo.listCatalog()).toHaveLength(0);
  });

  it('seedVaccineCatalog inserts only into an empty catalog', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    const entries = [{ name: 'A', dose_label: '1', recommended_age_days: 0 }, { name: 'B', dose_label: '1', recommended_age_days: null }];
    expect(await repo.seedVaccineCatalog([])).toBe(0);
    expect(await repo.seedVaccineCatalog(entries)).toBe(2);
    expect(await repo.seedVaccineCatalog(entries)).toBe(0);
    const list = await repo.listCatalog();
    expect(list.map((e) => e.name)).toEqual(['A', 'B']);
    expect(list.every((e) => e.source === 'cartilla_mx')).toBe(true);
  });

  it('screenings: one row per kind', async () => {
    const { repo, db } = await setup();
    await repo.onboard(input);
    await repo.saveScreening({ kind: 'auditivo', done_at: null, result: 'pendiente' });
    await repo.saveScreening({ kind: 'auditivo', done_at: 3000, result: 'normal', note: 'ok' });
    await repo.saveScreening({ kind: 'cadera', done_at: 4000, result: 'repetir' });
    const list = await repo.listScreenings();
    expect(list.map((s) => [s.kind, s.result])).toEqual([['auditivo', 'normal'], ['cadera', 'repetir']]);
    await repo.deleteScreening(list[0]!.id);
    expect(await repo.listScreenings()).toHaveLength(1);
    expect((await db.query('SELECT id FROM screenings')).length).toBe(2);
  });

  it('reminders table accepts kind vaccine after the v4 rebuild', async () => {
    const { repo } = await setup();
    await repo.onboard(input);
    const r = await repo.createReminder({ kind: 'vaccine', rule: { before_min: 60 } });
    expect((await repo.listReminders()).map((x) => x.id)).toEqual([r.id]);
  });
});
