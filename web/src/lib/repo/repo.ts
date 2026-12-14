import {
  Appointment, HLC_ZERO, TABLES, hlcNow, hlcReceive, parseEventData, uuidv7,
  type Measurement, type Reminder, type ReminderRule, type Screening, type VaccineCatalog, type VaccineDose, type Baby, type Event, type EventData, type EventType, type Household, type HlcState, type Member, type TableName
} from '@babylog/schema';
import type { Db, Row, SqlValue, Stmt } from '../db/types';
import { fromWire, toWire, type ExportFile, type WireRow } from '../sync/wire';

type Fields = Record<string, unknown>;
type BabyPatch = Partial<Omit<Baby, 'id' | 'household_id' | 'hlc' | 'device_id' | 'deleted' | 'server_seq'>>;
type Question = Appointment['questions'][number];
export type BirthInput = Omit<BabyPatch, 'birth_at'> & { birth_at: number };
interface Session { household: Household; member: Member; baby: Baby }

export interface Repo {
  readonly deviceId: string;
  readonly persistent: boolean;
  /** `source` is 'remote' only for applyRemote notifications. */
  subscribe(fn: (tables: TableName[], source: 'local' | 'remote') => void): () => void;
  getSession(): Promise<Session | null>;
  onboard(input: {
    householdName: string; memberName: string; role: Member['role']; color: string;
    baby: { name: string; due_date: string | null; sex: Baby['sex']; birth_at: number | null };
  }): Promise<void>;
  updateBaby(patch: BabyPatch): Promise<void>;
  startEvent<T extends EventType>(type: T, data: EventData<T>, startedAt?: number): Promise<Event>;
  endEvent(id: string, endedAt?: number): Promise<void>;
  /** Ends every open event of `type` (cross-device duplicates included). */
  endOpenEvents(type: EventType, endedAt?: number): Promise<void>;
  updateEvent(id: string, patch: { started_at?: number; ended_at?: number | null; data?: unknown; note?: string | null }): Promise<void>;
  deleteEvent(id: string): Promise<void>;
  getOpenEvent(type: EventType): Promise<Event | null>;
  /** Point/completed events (diaper, feeding, temperature...). */
  addEvent<T extends EventType>(type: T, data: EventData<T>, opts?: { startedAt?: number; endedAt?: number | null; note?: string | null }): Promise<Event>;
  /** `type` or `types` (any of); `since` <= started_at < `until`; newest first. */
  listEvents(q: { type?: EventType; types?: EventType[]; since?: number; until?: number; limit?: number }): Promise<Event[]>;
  recordBirth(input: BirthInput): Promise<void>;
  /** Photos are local-only (not synced, not exported): no HLC/outbox. */
  savePhoto(blob: Blob): Promise<string>;
  getPhoto(id: string): Promise<Blob | null>;
  deletePhoto(id: string): Promise<void>;
  createAppointment(input: {
    kind: Appointment['kind']; scheduled_at: number; doctor?: string | null; location?: string | null; questions?: string[];
  }): Promise<Appointment>;
  updateAppointment(id: string, patch: Partial<Pick<Appointment, 'kind' | 'scheduled_at' | 'doctor' | 'location' | 'summary' | 'questions'>>): Promise<void>;
  deleteAppointment(id: string): Promise<void>;
  listAppointments(): Promise<Appointment[]>;
  createMeasurement(input: { measured_at: number; weight_g?: number | null; length_cm?: number | null; head_cm?: number | null; source: Measurement['source'] }): Promise<Measurement>;
  updateMeasurement(id: string, patch: Partial<Pick<Measurement, 'measured_at' | 'weight_g' | 'length_cm' | 'head_cm' | 'source'>>): Promise<void>;
  deleteMeasurement(id: string): Promise<void>;
  /** Oldest first. */
  listMeasurements(): Promise<Measurement[]>;
  createCatalogEntry(input: { name: string; dose_label: string; recommended_age_days: number | null; source?: VaccineCatalog['source'] }): Promise<VaccineCatalog>;
  updateCatalogEntry(id: string, patch: Partial<Pick<VaccineCatalog, 'name' | 'dose_label' | 'recommended_age_days'>>): Promise<void>;
  deleteCatalogEntry(id: string): Promise<void>;
  listCatalog(): Promise<VaccineCatalog[]>;
  /** Inserts `entries` as source 'cartilla_mx' only if the catalog is empty. Returns how many were inserted. */
  seedVaccineCatalog(entries: { name: string; dose_label: string; recommended_age_days: number | null }[]): Promise<number>;
  createDose(input: { catalog_id: string; applied_at: number; lot?: string | null; place?: string | null; reaction_note?: string | null }): Promise<VaccineDose>;
  updateDose(id: string, patch: Partial<Pick<VaccineDose, 'applied_at' | 'lot' | 'place' | 'reaction_note'>>): Promise<void>;
  deleteDose(id: string): Promise<void>;
  listDoses(): Promise<VaccineDose[]>;
  /** One row per kind per baby: updates the existing row or creates it. */
  saveScreening(input: { kind: Screening['kind']; done_at: number | null; result: Screening['result']; note?: string | null }): Promise<void>;
  deleteScreening(id: string): Promise<void>;
  listScreenings(): Promise<Screening[]>;
  createReminder(input: ReminderRule & { enabled?: boolean }): Promise<Reminder>;
  updateReminder(id: string, patch: { rule?: Reminder['rule']; enabled?: boolean }): Promise<void>;
  deleteReminder(id: string): Promise<void>;
  listReminders(): Promise<Reminder[]>;
  /** Local-only (meta, not synced/exported): last instance fired per reminder id. */
  getLastFired(): Promise<Record<string, number>>;
  setLastFired(id: string, at: number): Promise<void>;

  // --- sync ---
  pendingChanges(limit: number): Promise<WireRow[]>;
  ackPushed(sent: { table: string; id: string; hlc: string }[]): Promise<void>;
  /** LWW apply of server rows (no outbox). Returns how many rows won. */
  applyRemote(rows: WireRow[]): Promise<number>;
  exportAll(): Promise<ExportFile>;
  /** LWW import; winners go to the outbox. Without a household it becomes the pending join (restore flow). */
  importFile(file: unknown): Promise<{ applied: number }>;
  /** Puts every local row of the household (tombstones included) in the outbox. */
  requeueAll(): Promise<number>;
  getSyncState(): Promise<SyncState>;
  setSyncState(patch: Partial<SyncState>): Promise<void>;
  beginJoin(householdId: string): Promise<void>;
  getPendingJoin(): Promise<string | null>;
  listMembers(): Promise<Member[]>;
  completeJoin(choice: { memberId: string } | { newMember: { display_name: string; role: Member['role']; color: string } }): Promise<void>;
}

export interface SyncState { token: string | null; lastSeq: number; householdId: string | null }

const JSON_COLS = ['data', 'questions', 'rule'];
const ser = (v: unknown): SqlValue =>
  typeof v === 'boolean' ? (v ? 1 : 0) : v !== null && typeof v === 'object' ? JSON.stringify(v) : (v as SqlValue);

function fromRow<T>(table: TableName, r: Row): T {
  const o: Fields = { ...r, deleted: r.deleted === 1 };
  if (table === 'reminders') o.enabled = r.enabled === 1;
  for (const c of JSON_COLS) if (typeof o[c] === 'string') o[c] = JSON.parse(o[c]);
  return TABLES[table].parse(o) as T;
}

export async function createRepo(db: Db, opts: { now?: () => number } = {}): Promise<Repo> {
  const now = opts.now ?? Date.now;
  const listeners = new Set<(t: TableName[], source: 'local' | 'remote') => void>();

  const getMeta = async (k: string) =>
    ((await db.query<{ value: string }>('SELECT value FROM meta WHERE key = ?', [k]))[0]?.value) ?? null;
  const setMeta = (k: string, v: string): Stmt => ({
    sql: 'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    params: [k, v]
  });

  let deviceId = await getMeta('device_id');
  if (!deviceId) {
    deviceId = uuidv7(now());
    await db.tx([setMeta('device_id', deviceId)]);
  }
  const id = deviceId;
  const hlcRaw = await getMeta('hlc');
  let hlc: HlcState = hlcRaw ? (JSON.parse(hlcRaw) as HlcState) : HLC_ZERO;
  const delMeta = (k: string): Stmt => ({ sql: 'DELETE FROM meta WHERE key = ?', params: [k] });
  const sessRaw = await getMeta('session');
  let ids: { household_id: string; member_id: string; baby_id: string } | null = sessRaw ? JSON.parse(sessRaw) : null;

  // Serializes writes so concurrent calls never reuse the same HLC state.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = queue.then(fn);
    queue = p.catch(() => undefined);
    return p;
  };

  const needIds = () => {
    if (!ids) throw new Error('no session: onboard first');
    return ids;
  };
  let pendingJoin: string | null = await getMeta('pending_join');
  /** Household of the session, or the one being joined/restored. */
  const hid = () => {
    const h = ids?.household_id ?? pendingJoin;
    if (!h) throw new Error('no household: onboard or join first');
    return h;
  };

  const notify = (tables: TableName[], source: 'local' | 'remote' = 'local') => {
    for (const l of [...listeners]) {
      try { l(tables, source); } catch (e) { console.error('repo listener failed', e); }
    }
  };
  const upsertStmt = (table: TableName, full: Fields): Stmt => {
    const cols = Object.keys(full);
    return {
      sql: `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${cols
        .filter((c) => c !== 'id')
        .map((c) => `${c} = excluded.${c}`)
        .join(',')}`,
      params: cols.map((c) => ser(full[c]))
    };
  };

  /** Stamps, validates and writes rows + outbox + HLC state in one tx, then notifies. Call inside serial(). */
  async function write(items: { table: TableName; row: Fields }[], extra: Stmt[] = [], afterCommit?: () => void): Promise<Fields[]> {
    let st = hlc;
    const stmts: Stmt[] = [];
    const rows = items.map(({ table, row }) => {
      const n = hlcNow(st, now(), id);
      st = n.state;
      const full = TABLES[table].parse({ ...row, hlc: n.hlc, device_id: id, server_seq: null }) as Fields;
      stmts.push(upsertStmt(table, full));
      stmts.push({ sql: 'INSERT OR IGNORE INTO outbox (table_name, row_id) VALUES (?, ?)', params: [table, full.id as string] });
      return full;
    });
    await db.tx([...stmts, ...extra, setMeta('hlc', JSON.stringify(st))]);
    hlc = st;
    afterCommit?.();
    notify([...new Set(items.map((i) => i.table))]);
    return rows;
  }

  async function select<T>(table: TableName, where: string, params: SqlValue[] = [], tail = ''): Promise<T[]> {
    const rows = await db.query(
      `SELECT * FROM ${table} WHERE deleted = 0 AND household_id = ? ${where ? 'AND ' + where : ''} ${tail}`,
      [hid(), ...params]
    );
    return rows.map((r) => fromRow<T>(table, r));
  }
  const getOne = async <T>(table: TableName, rowId: string): Promise<T> => {
    const r = (await select<T>(table, 'id = ?', [rowId]))[0];
    if (!r) throw new Error(`${table} ${rowId} not found`);
    return r;
  };

  /** Read-modify-write on one row; `patch` may be changed fields or {deleted:true}. */
  const EDITABLE: Record<string, string[]> = {
    babies: ['name','sex','birth_at','due_date','birth_weight_g','birth_length_cm','birth_head_cm','gestational_weeks','apgar_1','apgar_5','blood_type','notes'],
    events: ['started_at','ended_at','data','note'],
    appointments: ['kind','scheduled_at','doctor','location','summary','questions'],
    reminders: ['rule', 'enabled'],
    measurements: ['measured_at', 'weight_g', 'length_cm', 'head_cm', 'source'],
    vaccine_catalog: ['name', 'dose_label', 'recommended_age_days'],
    vaccine_doses: ['applied_at', 'lot', 'place', 'reaction_note'],
    screenings: ['done_at', 'result', 'note']
  };
  const pick = (table: string, p: Fields): Fields =>
    Object.fromEntries(Object.entries(p).filter(([k]) => EDITABLE[table]!.includes(k)));
  const checkRange = (cur: Fields, p: Fields): Fields => {
    const start = (p.started_at ?? cur.started_at) as number;
    const end = ('ended_at' in p ? p.ended_at : cur.ended_at) as number | null | undefined;
    if (end != null && end < start) throw new Error('ended_at before started_at');
    return p;
  };
  const change = (table: TableName, rowId: string, patch: Fields | ((cur: Fields) => Fields), tombstone = false) =>
    serial(async () => {
      const cur = await getOne<Fields>(table, rowId);
      await write([{ table, row: { ...cur, ...(tombstone ? { deleted: true } : pick(table, typeof patch === 'function' ? patch(cur) : patch)) } }]);
    });

  /** LWW apply of wire rows in one tx with the HLC state. Call inside serial(). */
  async function applyRows(wires: unknown[], household: string, toOutbox: boolean): Promise<number> {
    let st = hlc;
    const stmts: Stmt[] = [];
    const seen = new Map<string, string>();
    const touched = new Set<TableName>();
    let won = 0;
    for (const w of wires) {
      const p = fromWire(w, household);
      if (!p) continue;
      const { table, row } = p;
      const rowHlc = row.hlc as string;
      const key = `${table}/${row.id}`;
      const local = seen.get(key) ?? (await db.query<{ hlc: string }>(`SELECT hlc FROM ${table} WHERE id = ?`, [row.id as string]))[0]?.hlc;
      st = hlcReceive(st, rowHlc, now());
      if (local !== undefined && rowHlc <= local) continue;
      seen.set(key, rowHlc);
      stmts.push(upsertStmt(table, row));
      if (toOutbox) stmts.push({ sql: 'INSERT OR IGNORE INTO outbox (table_name, row_id) VALUES (?, ?)', params: [table, row.id as string] });
      touched.add(table);
      won++;
    }
    await db.tx([...stmts, setMeta('hlc', JSON.stringify(st))]);
    hlc = st;
    if (won) notify([...touched], toOutbox ? 'local' : 'remote');
    return won;
  }

  const loadSession = async (): Promise<Session | null> => {
    if (!ids) return null;
    const [household, member, baby] = await Promise.all([
      getOne<Household>('households', ids.household_id),
      getOne<Member>('members', ids.member_id),
      getOne<Baby>('babies', ids.baby_id)
    ]);
    return { household, member, baby };
  };

  const newEventRow = (type: EventType, data: unknown, startedAt: number) => ({
    id: uuidv7(now()), household_id: needIds().household_id, baby_id: needIds().baby_id, member_id: needIds().member_id,
    type, started_at: startedAt, ended_at: null, data, note: null, deleted: false
  });

  return {
    deviceId: id,
    persistent: db.persistent,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    getSession: loadSession,

    onboard: (i) =>
      serial(async () => {
        if (ids) throw new Error('already onboarded');
        const t = now();
        const household_id = uuidv7(t), member_id = uuidv7(t), baby_id = uuidv7(t);
        const sync = { household_id, deleted: false };
        const next = { household_id, member_id, baby_id };
        await write(
          [
            { table: 'households', row: { id: household_id, ...sync, name: i.householdName, created_at: t } },
            { table: 'members', row: { id: member_id, ...sync, display_name: i.memberName, role: i.role, color: i.color } },
            {
              table: 'babies',
              row: {
                id: baby_id, ...sync, name: i.baby.name, sex: i.baby.sex, birth_at: i.baby.birth_at, due_date: i.baby.due_date,
                birth_weight_g: null, birth_length_cm: null, birth_head_cm: null, gestational_weeks: null,
                apgar_1: null, apgar_5: null, blood_type: null, notes: null
              }
            }
          ],
          [setMeta('session', JSON.stringify(next))],
          () => (ids = next)
        );
      }),

    updateBaby: (patch) => change('babies', needIds().baby_id, patch),

    startEvent: <T extends EventType>(type: T, data: EventData<T>, startedAt?: number) =>
      serial(async () => {
        const parsed = parseEventData(type, data);
        // A double tap must not create a second open timer: return the existing one.
        const open = (await select<Event>('events', 'type = ? AND ended_at IS NULL', [type], 'ORDER BY started_at DESC LIMIT 1'))[0];
        if (open) return open as Event;
        const row = newEventRow(type, parsed, startedAt ?? now());
        return (await write([{ table: 'events', row }]))[0] as Event;
      }),
    endEvent: (rowId, endedAt) => change('events', rowId, (cur) => checkRange(cur, { ended_at: endedAt ?? now() })),
    endOpenEvents: (type, endedAt) =>
      serial(async () => {
        const open = await select<Fields & { started_at: number }>('events', 'type = ? AND ended_at IS NULL', [type]);
        const end = endedAt ?? now();
        if (open.length) await write(open.map((row) => ({ table: 'events' as const, row: { ...row, ended_at: Math.max(end, row.started_at) } })));
      }),
    updateEvent: (rowId, patch) =>
      change('events', rowId, (cur) => {
        const p: Fields = { ...patch };
        if ('data' in p) p.data = parseEventData(cur.type as EventType, p.data);
        return checkRange(cur, p);
      }),
    deleteEvent: (rowId) => change('events', rowId, {}, true),
    async getOpenEvent(type) {
      return (await select<Event>('events', 'type = ? AND ended_at IS NULL', [type], 'ORDER BY started_at DESC LIMIT 1'))[0] ?? null;
    },
    addEvent: (type, data, o = {}) =>
      serial(async () => {
        const row = { ...newEventRow(type, parseEventData(type, data), o.startedAt ?? now()), ended_at: o.endedAt ?? null, note: o.note ?? null };
        return (await write([{ table: 'events', row }]))[0] as Event;
      }),
    listEvents: ({ type, types, since, until, limit }) => {
      if (limit !== undefined && !(Number.isSafeInteger(limit) && limit > 0)) return Promise.reject(new Error('invalid limit'));
      const ts = types ?? (type ? [type] : []);
      const where: string[] = [];
      const params: SqlValue[] = [];
      if (ts.length) { where.push(`type IN (${ts.map(() => '?').join(',')})`); params.push(...ts); }
      if (since !== undefined) { where.push('started_at >= ?'); params.push(since); }
      if (until !== undefined) { where.push('started_at < ?'); params.push(until); }
      if (limit !== undefined) params.push(limit);
      return select<Event>('events', where.join(' AND '), params, 'ORDER BY started_at DESC' + (limit === undefined ? '' : ' LIMIT ?'));
    },
    recordBirth: (i) => change('babies', needIds().baby_id, i),

    // Photos stay on this device (not synced/exported), so no HLC or outbox.
    savePhoto: async (blob) => {
      const pid = uuidv7(now());
      await db.exec('INSERT INTO photos (id, created_at, mime, data) VALUES (?, ?, ?, ?)', [pid, now(), blob.type, new Uint8Array(await blob.arrayBuffer())]);
      return pid;
    },
    async getPhoto(pid) {
      const r = (await db.query<{ mime: string; data: Uint8Array }>('SELECT mime, data FROM photos WHERE id = ?', [pid]))[0];
      return r ? new Blob([r.data as BlobPart], { type: r.mime }) : null;
    },
    deletePhoto: (pid) => db.exec('DELETE FROM photos WHERE id = ?', [pid]),

    createAppointment: (i) =>
      serial(async () => {
        const questions: Question[] = (i.questions ?? []).map((text) => ({ id: uuidv7(now()), text, answered: false }));
        const row = {
          id: uuidv7(now()), household_id: needIds().household_id, baby_id: needIds().baby_id, deleted: false,
          kind: i.kind, scheduled_at: i.scheduled_at, doctor: i.doctor ?? null, location: i.location ?? null, summary: null, questions
        };
        return (await write([{ table: 'appointments', row }]))[0] as Appointment;
      }),
    updateAppointment: (rowId, patch) => change('appointments', rowId, patch),
    deleteAppointment: (rowId) => change('appointments', rowId, {}, true),
    listAppointments: () => select<Appointment>('appointments', '', [], 'ORDER BY scheduled_at ASC'),

    createMeasurement: (i) =>
      serial(async () => {
        const row = {
          id: uuidv7(now()), household_id: needIds().household_id, baby_id: needIds().baby_id, deleted: false,
          measured_at: i.measured_at, weight_g: i.weight_g ?? null, length_cm: i.length_cm ?? null, head_cm: i.head_cm ?? null, source: i.source
        };
        return (await write([{ table: 'measurements', row }]))[0] as Measurement;
      }),
    updateMeasurement: (rowId, patch) => change('measurements', rowId, patch),
    deleteMeasurement: (rowId) => change('measurements', rowId, {}, true),
    listMeasurements: () => select<Measurement>('measurements', 'baby_id = ?', [needIds().baby_id], 'ORDER BY measured_at ASC'),

    createCatalogEntry: (i) =>
      serial(async () => {
        const row = {
          id: uuidv7(now()), household_id: needIds().household_id, deleted: false,
          name: i.name, dose_label: i.dose_label, recommended_age_days: i.recommended_age_days, source: i.source ?? 'custom'
        };
        return (await write([{ table: 'vaccine_catalog', row }]))[0] as VaccineCatalog;
      }),
    updateCatalogEntry: (rowId, patch) => change('vaccine_catalog', rowId, patch),
    deleteCatalogEntry: (rowId) => change('vaccine_catalog', rowId, {}, true),
    listCatalog: () => select<VaccineCatalog>('vaccine_catalog', '', [], 'ORDER BY recommended_age_days IS NULL, recommended_age_days, name, id'),
    seedVaccineCatalog: (entries) =>
      serial(async () => {
        if (!entries.length || (await select<VaccineCatalog>('vaccine_catalog', '', [], 'LIMIT 1')).length) return 0;
        const household_id = needIds().household_id;
        const rows = await write(
          entries.map((e) => ({
            table: 'vaccine_catalog' as const,
            row: { id: uuidv7(now()), household_id, deleted: false, name: e.name, dose_label: e.dose_label, recommended_age_days: e.recommended_age_days, source: 'cartilla_mx' }
          }))
        );
        return rows.length;
      }),

    createDose: (i) =>
      serial(async () => {
        const row = {
          id: uuidv7(now()), household_id: needIds().household_id, baby_id: needIds().baby_id, deleted: false,
          catalog_id: i.catalog_id, applied_at: i.applied_at, lot: i.lot ?? null, place: i.place ?? null, reaction_note: i.reaction_note ?? null
        };
        return (await write([{ table: 'vaccine_doses', row }]))[0] as VaccineDose;
      }),
    updateDose: (rowId, patch) => change('vaccine_doses', rowId, patch),
    deleteDose: (rowId) => change('vaccine_doses', rowId, {}, true),
    listDoses: () => select<VaccineDose>('vaccine_doses', 'baby_id = ?', [needIds().baby_id], 'ORDER BY applied_at ASC'),

    saveScreening: (i) =>
      serial(async () => {
        const baby_id = needIds().baby_id;
        const cur = (await select<Screening>('screenings', 'baby_id = ? AND kind = ?', [baby_id, i.kind], 'ORDER BY id LIMIT 1'))[0];
        const row = {
          ...(cur ?? { id: uuidv7(now()), household_id: needIds().household_id, baby_id, kind: i.kind, deleted: false }),
          done_at: i.done_at, result: i.result, note: i.note ?? null
        };
        await write([{ table: 'screenings', row }]);
      }),
    deleteScreening: (rowId) => change('screenings', rowId, {}, true),
    listScreenings: () => select<Screening>('screenings', 'baby_id = ?', [needIds().baby_id], 'ORDER BY kind'),

    createReminder: (i) =>
      serial(async () => {
        const row = { id: uuidv7(now()), household_id: needIds().household_id, deleted: false, enabled: i.enabled ?? true, kind: i.kind, rule: i.rule };
        return (await write([{ table: 'reminders', row }]))[0] as Reminder;
      }),
    updateReminder: (rowId, patch) => change('reminders', rowId, patch),
    deleteReminder: (rowId) => change('reminders', rowId, {}, true),
    listReminders: () => select<Reminder>('reminders', '', [], 'ORDER BY id'),
    async getLastFired() {
      const rows = await db.query<{ key: string; value: string }>("SELECT key, value FROM meta WHERE key LIKE 'last_fired:%'");
      return Object.fromEntries(rows.map((r) => [r.key.slice('last_fired:'.length), Number(r.value)]));
    },
    setLastFired: (rid, at) => db.tx([setMeta(`last_fired:${rid}`, String(at))]),

    async pendingChanges(limit) {
      const entries = await db.query<{ table_name: string; row_id: string }>(
        'SELECT table_name, row_id FROM outbox ORDER BY table_name, row_id LIMIT ?', [limit]
      );
      const out: WireRow[] = [];
      for (const table of Object.keys(TABLES) as TableName[]) {
        const idsOf = entries.filter((e) => e.table_name === table).map((e) => e.row_id);
        if (!idsOf.length) continue;
        const rows = await db.query(`SELECT * FROM ${table} WHERE id IN (${idsOf.map(() => '?').join(',')})`, idsOf);
        for (const r of rows) out.push(toWire(table, fromRow<Fields>(table, r)));
      }
      return out;
    },
    ackPushed: (sent) =>
      serial(async () => {
        const stmts = sent
          .filter((s) => Object.hasOwn(TABLES, s.table))
          .map((s): Stmt => ({
            sql: `DELETE FROM outbox WHERE table_name = ? AND row_id = ? AND EXISTS (SELECT 1 FROM ${s.table} WHERE id = ? AND hlc = ?)`,
            params: [s.table, s.id, s.id, s.hlc]
          }));
        if (stmts.length) await db.tx(stmts);
      }),
    applyRemote: (rows) => serial(() => applyRows(rows, hid(), false)),

    exportAll: () =>
      serial(async () => {
        const household_id = hid();
        const rows: WireRow[] = [];
        for (const table of Object.keys(TABLES) as TableName[]) {
          const rs = await db.query(`SELECT * FROM ${table} WHERE household_id = ? ORDER BY id`, [household_id]);
          for (const r of rs) rows.push(toWire(table, fromRow<Fields>(table, r), true));
        }
        return { format: 'babylog-export', version: 1, exported_at: now(), household_id, rows } satisfies ExportFile;
      }),
    importFile: (file) =>
      serial(async () => {
        const f = file as Partial<ExportFile> | null;
        if (!f || f.format !== 'babylog-export' || f.version !== 1 || typeof f.household_id !== 'string' || !Array.isArray(f.rows)) {
          throw new Error('invalid export file');
        }
        const current = ids?.household_id ?? pendingJoin;
        if (current && current !== f.household_id) throw new Error('export belongs to another household');
        if (!current) {
          await db.tx([setMeta('pending_join', f.household_id)]);
          pendingJoin = f.household_id;
        }
        return { applied: await applyRows(f.rows, f.household_id, true) };
      }),

    requeueAll: () =>
      serial(async () => {
        const household = hid();
        const stmts: Stmt[] = (Object.keys(TABLES) as TableName[]).map((t) => ({
          sql: `INSERT OR IGNORE INTO outbox (table_name, row_id) SELECT '${t}', id FROM ${t} WHERE household_id = ?`,
          params: [household]
        }));
        await db.tx(stmts);
        return (await db.query<{ n: number }>('SELECT count(*) AS n FROM outbox'))[0]!.n;
      }),

    async getSyncState() {
      return {
        token: await getMeta('sync_token'),
        lastSeq: Number((await getMeta('sync_last_seq')) ?? 0),
        householdId: await getMeta('sync_household_id')
      };
    },
    setSyncState: (patch) =>
      serial(async () => {
        const one = (k: string, v: string | number | null | undefined): Stmt[] =>
          v === undefined ? [] : [v === null ? delMeta(k) : setMeta(k, String(v))];
        await db.tx([...one('sync_token', patch.token), ...one('sync_last_seq', patch.lastSeq), ...one('sync_household_id', patch.householdId)]);
      }),

    beginJoin: (householdId) =>
      serial(async () => {
        if (ids) throw new Error('already has a session');
        await db.tx([setMeta('pending_join', householdId)]);
        pendingJoin = householdId;
      }),
    getPendingJoin: async () => pendingJoin,
    listMembers: () => select<Member>('members', '', [], 'ORDER BY id'),
    completeJoin: (choice) =>
      serial(async () => {
        const household_id = pendingJoin;
        if (ids || !household_id) throw new Error('no pending join');
        const baby = (await select<Baby>('babies', '', [], 'ORDER BY id LIMIT 1'))[0];
        if (!baby) throw new Error('household has no baby yet: sync first');
        await getOne<Household>('households', household_id);
        const session = (member_id: string) => {
          const next = { household_id, member_id, baby_id: baby.id };
          return { next, extra: [setMeta('session', JSON.stringify(next)), delMeta('pending_join')] };
        };
        if ('memberId' in choice) {
          await getOne<Member>('members', choice.memberId);
          const { next, extra } = session(choice.memberId);
          await db.tx(extra);
          ids = next;
        } else {
          const member_id = uuidv7(now());
          const { next, extra } = session(member_id);
          await write([{ table: 'members', row: { id: member_id, household_id, deleted: false, ...choice.newMember } }], extra, () => (ids = next));
        }
        pendingJoin = null;
      })
  };
}
