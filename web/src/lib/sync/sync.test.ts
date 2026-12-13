import { TABLES, type TableName } from '@babylog/schema';
import { describe, expect, it, vi } from 'vitest';
import { openMemoryDb } from '../db/memory';
import { createRepo, type Repo } from '../repo/repo';
import { createSync } from './engine';
import { createFakeServer } from './fake-server';
import { fromWire, toWire, type WireRow } from './wire';

const BASE = 1_700_000_000_000;
const HOUR = 3_600_000;
const input = {
  householdName: 'Casa', memberName: 'Ana', role: 'parent' as const, color: '#aabbcc',
  baby: { name: 'Bebe', due_date: '2026-12-01', sex: null, birth_at: null }
};

async function mkRepo(clock: { t: number }, offset = 0) {
  const db = await openMemoryDb();
  return { db, repo: await createRepo(db, { now: () => clock.t + offset }) };
}
const outboxN = async (repo: Repo) => (await repo.pendingChanges(10_000)).length;
const outboxRaw = async (db: Awaited<ReturnType<typeof openMemoryDb>>) =>
  (await db.query<{ n: number }>('SELECT count(*) AS n FROM outbox'))[0]!.n;
const strip = async (repo: Repo) => (await repo.exportAll()).rows.map(({ server_seq: _s, ...r }) => r);

describe('wire', () => {
  it('round-trips every table', async () => {
    const clock = { t: BASE };
    const { repo } = await mkRepo(clock);
    await repo.onboard(input);
    await repo.startEvent('fetal_movement_session', { count: 3 });
    await repo.createAppointment({ kind: 'prenatal', scheduled_at: BASE, questions: ['q1'] });
    await repo.createReminder({ kind: 'medication', rule: { name: 'x', every_min: 480, start_at: BASE, until: null }, enabled: false });
    await repo.createMeasurement({ measured_at: BASE, weight_g: 3400, source: 'home' });
    const v = await repo.createCatalogEntry({ name: 'X', dose_label: '1', recommended_age_days: 30 });
    await repo.createDose({ catalog_id: v.id, applied_at: BASE });
    await repo.saveScreening({ kind: 'visual', done_at: null, result: 'pendiente' });
    const rows = (await repo.exportAll()).rows;
    expect(new Set(rows.map((r) => r.table))).toEqual(new Set(Object.keys(TABLES)));
    for (const w of rows) {
      const p = fromWire(JSON.parse(JSON.stringify(w)), (await repo.exportAll()).household_id)!;
      expect(p).not.toBeNull();
      expect(toWire(p.table, p.row, true)).toEqual(w);
    }
    expect(rows.find((r) => r.table === 'events')!.cols.data).toEqual({ count: 3 });
    expect(rows.find((r) => r.table === 'appointments')!.cols.questions).toHaveLength(1);
  });

  it('drops invalid rows and unknown tables with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bad = { table: 'nope', id: 'x', hlc: 'x', device_id: 'd', deleted: false, cols: {} };
    expect(fromWire(bad, 'h')).toBeNull();
    expect(fromWire({ ...bad, table: 'members', id: crypto.randomUUID(), cols: { display_name: 1 } }, 'h')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe('repo sync', () => {
  it('ackPushed keeps rows edited during the push', async () => {
    const clock = { t: BASE };
    const { repo, db } = await mkRepo(clock);
    await repo.onboard(input);
    const ev = await repo.startEvent('contraction', {});
    const sent = (await repo.pendingChanges(100)).map(({ table, id, hlc }) => ({ table, id, hlc }));
    clock.t += 1000;
    await repo.endEvent(ev.id);
    await repo.ackPushed(sent);
    const left = await db.query<{ row_id: string }>('SELECT row_id FROM outbox');
    expect(left.map((r) => r.row_id)).toEqual([ev.id]);
  });

  async function twoWay() {
    const clock = { t: BASE };
    const a = await mkRepo(clock);
    await a.repo.onboard(input);
    const ev = await a.repo.startEvent('contraction', {});
    const w = (await a.repo.exportAll()).rows.find((r) => r.id === ev.id)!;
    const b = await mkRepo(clock);
    await b.repo.importFile(await a.repo.exportAll());
    return { clock, a, b, w, ev };
  }

  it('applyRemote LWW: higher wins, tie is a no-op, never overwrites newer local', async () => {
    const { clock, b, w, ev } = await twoWay();
    const noteOf = async () => (await b.db.query<{ note: string | null }>('SELECT note FROM events WHERE id = ?', [ev.id]))[0]!.note;
    const hlcAt = (ms: number) => `${String(ms).padStart(13, '0')}-0000-zzzz`;
    const mk = (hlc: string, note: string): WireRow => ({ ...w, hlc, cols: { ...w.cols, note }, server_seq: 5 });
    const base = Number(w.hlc.slice(0, 13));
    expect(await b.repo.applyRemote([mk(hlcAt(base + 10), 'newer')])).toBe(1);
    expect(await noteOf()).toBe('newer');
    expect(await b.repo.applyRemote([mk(hlcAt(base + 10), 'tie')])).toBe(0);
    expect(await noteOf()).toBe('newer');
    expect(await b.repo.applyRemote([mk(hlcAt(base + 5), 'older')])).toBe(0);
    expect(await noteOf()).toBe('newer');
    // local edit after remote must stay and be strictly greater than the remote HLC
    clock.t = base + 20;
    await b.repo.updateEvent(ev.id, { note: 'local' });
    expect(await b.repo.applyRemote([mk(hlcAt(base + 15), 'remote')])).toBe(0);
    expect(await noteOf()).toBe('local');
  });

  it('local HLC after applyRemote is greater than the remote one', async () => {
    const { b, w, ev } = await twoWay();
    const far = `${String(BASE + 5 * HOUR).padStart(13, '0')}-0003-zzzz`;
    await b.repo.applyRemote([{ ...w, hlc: far, server_seq: 9 }]);
    await b.repo.updateEvent(ev.id, { note: 'x' });
    const hlc = (await b.db.query<{ hlc: string }>('SELECT hlc FROM events WHERE id = ?', [ev.id]))[0]!.hlc;
    expect(hlc > far).toBe(true);
    // applyRemote must not touch the outbox
    const before = await outboxRaw(b.db);
    await b.repo.applyRemote([{ ...w, hlc: `${String(BASE + 9 * HOUR).padStart(13, '0')}-0000-zzzz` }]);
    expect(await outboxRaw(b.db)).toBe(before);
  });

  it('export -> import reproduces data and queues the outbox', async () => {
    const clock = { t: BASE };
    const a = await mkRepo(clock);
    await a.repo.onboard(input);
    const ev = await a.repo.startEvent('fetal_movement_session', { count: 2 });
    await a.repo.deleteEvent(ev.id);
    await a.repo.createAppointment({ kind: 'otro', scheduled_at: BASE });
    const file = JSON.parse(JSON.stringify(await a.repo.exportAll()));
    const b = await mkRepo(clock);
    expect(await b.repo.getPendingJoin()).toBeNull();
    const { applied } = await b.repo.importFile(file);
    expect(applied).toBe(file.rows.length);
    expect(await strip(b.repo)).toEqual(await strip(a.repo));
    expect(await outboxN(b.repo)).toBe(file.rows.length);
    expect((await b.repo.importFile(file)).applied).toBe(0);
    await expect(b.repo.importFile({ ...file, version: 2 })).rejects.toThrow();
    await expect(b.repo.importFile({ ...file, format: 'x' })).rejects.toThrow();
  });
});

describe('engine', () => {
  async function paired() {
    const clock = { t: BASE };
    const server = createFakeServer({ now: () => clock.t });
    const a = await mkRepo(clock);
    await a.repo.onboard(input);
    const hid = (await a.repo.getSession())!.household.id;
    const t = server.transport(async () => (await a.repo.getSyncState()).token);
    const { token } = await t.createHousehold({ household_id: hid, device_id: a.repo.deviceId, device_name: 'A' });
    await a.repo.setSyncState({ token, householdId: hid });
    return { clock, server, a, t, hid, syncA: createSync({ repo: a.repo, transport: t, now: () => clock.t }) };
  }

  it('does nothing without a token', async () => {
    const clock = { t: BASE };
    const { repo } = await mkRepo(clock);
    await repo.onboard(input);
    const s = createSync({ repo, transport: createFakeServer().transport() });
    await s.syncNow();
    expect(s.status.get().state).toBe('idle');
    expect(await outboxN(repo)).toBe(3);
  });

  it('second device joins via invite and gets the baby', async () => {
    const { clock, server, a, t, hid, syncA } = await paired();
    await syncA.syncNow();
    expect(await outboxN(a.repo)).toBe(0);
    const { code } = await t.invite();
    const b = await mkRepo(clock, HOUR);
    const tb = server.transport(async () => (await b.repo.getSyncState()).token);
    const r = await tb.redeem({ code, device_id: b.repo.deviceId, device_name: 'B' });
    expect(r.household_id).toBe(hid);
    await b.repo.setSyncState({ token: r.token, householdId: r.household_id });
    await b.repo.beginJoin(r.household_id);
    expect(await b.repo.getSession()).toBeNull();
    await createSync({ repo: b.repo, transport: tb, now: () => clock.t }).syncNow();
    expect(await b.repo.getSession()).toBeNull();
    const members = await b.repo.listMembers();
    expect(members.map((m) => m.display_name)).toEqual(['Ana']);
    await b.repo.completeJoin({ memberId: members[0]!.id });
    expect((await b.repo.getSession())!.baby.name).toBe('Bebe');
    expect(await b.repo.getPendingJoin()).toBeNull();

    // new-member variant enters the outbox
    const c = await mkRepo(clock);
    const tc = server.transport(async () => (await c.repo.getSyncState()).token);
    const r2 = await tc.redeem({ code: (await t.invite()).code, device_id: c.repo.deviceId, device_name: 'C' });
    await c.repo.setSyncState({ token: r2.token });
    await c.repo.beginJoin(r2.household_id);
    await createSync({ repo: c.repo, transport: tc, now: () => clock.t }).syncNow();
    await c.repo.completeJoin({ newMember: { display_name: 'Mama', role: 'parent', color: '#112233' } });
    expect((await c.repo.getSession())!.member.display_name).toBe('Mama');
    expect(await outboxN(c.repo)).toBe(1);
  });

  it('clock_skew rejection sets status and keeps the row in the outbox', async () => {
    const { clock, a } = await paired();
    clock.t = BASE + 30 * HOUR; // device far ahead of the server
    // the paired() server tracks clock.t; use a server whose clock lags instead
    const lag = createFakeServer({ now: () => BASE });
    const hid = (await a.repo.getSession())!.household.id;
    const t = lag.transport(async () => (await a.repo.getSyncState()).token);
    await a.repo.setSyncState({ token: (await t.createHousehold({ household_id: hid, device_id: a.repo.deviceId, device_name: 'A' })).token });
    const s = createSync({ repo: a.repo, transport: t, now: () => clock.t });
    await a.repo.updateBaby({ name: 'Nuevo' });
    await s.syncNow();
    expect(s.status.get().state).toBe('clock_skew');
    expect(await outboxN(a.repo)).toBeGreaterThan(0);
  });

  it('cursor_ahead after a server restore re-uploads everything', async () => {
    const { clock, server, a, t, syncA } = await paired();
    await syncA.syncNow();
    const b = await mkRepo(clock);
    const tb = server.transport(async () => (await b.repo.getSyncState()).token);
    const rd = await tb.redeem({ code: (await t.invite()).code, device_id: b.repo.deviceId, device_name: 'B' });
    await b.repo.setSyncState({ token: rd.token });
    await b.repo.beginJoin(rd.household_id);
    const syncB = createSync({ repo: b.repo, transport: tb, now: () => clock.t });
    await syncB.syncNow();
    await b.repo.completeJoin({ newMember: { display_name: 'B', role: 'parent', color: '#112233' } });
    const snap = server.snapshot();
    for (let i = 0; i < 3; i++) await a.repo.addEvent('contraction', {});
    await syncA.syncNow();
    server.restore(snap);
    await syncA.syncNow();
    expect(syncA.status.get().state).toBe('idle');
    await syncB.syncNow();
    const keys = async (r: Repo) => (await strip(r)).filter((x) => x.table === 'events').map((x) => x.id).sort();
    expect((await keys(b.repo)).length).toBe(3);
    expect(await keys(b.repo)).toEqual(await keys(a.repo));
  });

  it('401 sets unauthorized', async () => {
    const { a, syncA } = await paired();
    await a.repo.setSyncState({ token: 'bad' });
    await syncA.syncNow();
    expect(syncA.status.get().state).toBe('unauthorized');
  });
});

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('convergence (property)', () => {
  const SEEDS = 100;
  it.each(Array.from({ length: SEEDS }, (_, i) => i + 1))('3 skewed devices converge, seed %i', async (seed) => {
    const r = rng(seed);
    const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length)]!;
    const clock = { t: BASE };
    const server = createFakeServer({ now: () => clock.t });
    const offsets = [0, HOUR, -HOUR];
    const devs: { repo: Repo; sync: ReturnType<typeof createSync> }[] = [];
    for (const [i, off] of offsets.entries()) {
      const { repo } = await mkRepo(clock, off);
      const t = server.transport(async () => (await repo.getSyncState()).token);
      if (i === 0) {
        await repo.onboard(input);
        const hid = (await repo.getSession())!.household.id;
        await repo.setSyncState({ token: (await t.createHousehold({ household_id: hid, device_id: repo.deviceId, device_name: 'A' })).token });
      } else {
        const { code } = await server.transport(async () => (await devs[0]!.repo.getSyncState()).token).invite();
        const rd = await t.redeem({ code, device_id: repo.deviceId, device_name: `D${i}` });
        await repo.setSyncState({ token: rd.token });
        await repo.beginJoin(rd.household_id);
      }
      const sync = createSync({ repo, transport: t, now: () => clock.t });
      await sync.syncNow();
      if (i > 0) await repo.completeJoin({ newMember: { display_name: `M${i}`, role: 'caregiver', color: '#00000' + i } });
      devs.push({ repo, sync });
    }

    const live = async (repo: Repo) => [
      ...(await repo.listEvents({ type: 'contraction' })),
      ...(await repo.listEvents({ type: 'fetal_movement_session' }))
    ];
    for (let step = 0; step < 40; step++) {
      clock.t += 1 + Math.floor(r() * 5000);
      const d = pick(devs);
      const x = r();
      if (x < 0.25) {
        await d.repo.startEvent('contraction', {});
      } else if (x < 0.35) {
        await d.repo.startEvent('fetal_movement_session', { count: Math.floor(r() * 10) });
      } else if (x < 0.5) {
        const e = await live(d.repo);
        if (e.length) await d.repo.updateEvent(pick(e).id, { note: `n${Math.floor(r() * 1000)}` });
      } else if (x < 0.58) {
        const e = await live(d.repo);
        if (e.length) await d.repo.deleteEvent(pick(e).id);
      } else if (x < 0.68) {
        await d.repo.createAppointment({ kind: pick(['prenatal', 'pediatra', 'otro'] as const), scheduled_at: clock.t, questions: ['q'] });
      } else if (x < 0.76) {
        const ap = await d.repo.listAppointments();
        if (ap.length) await d.repo.updateAppointment(pick(ap).id, { doctor: `dr${Math.floor(r() * 100)}` });
      } else if (x < 0.8) {
        const ap = await d.repo.listAppointments();
        if (ap.length) await d.repo.deleteAppointment(pick(ap).id);
      } else {
        await pick(devs).sync.syncNow();
      }
    }
    for (let round = 0; round < 3; round++) {
      for (const d of [...devs].sort(() => r() - 0.5)) await d.sync.syncNow();
    }
    for (const d of devs) expect(await outboxN(d.repo)).toBe(0);
    const [s0, s1, s2] = await Promise.all(devs.map((d) => strip(d.repo)));
    expect(s1).toEqual(s0);
    expect(s2).toEqual(s0);
  }, 60_000);
});
