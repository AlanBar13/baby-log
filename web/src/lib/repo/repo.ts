import {
  Appointment, HLC_ZERO, TABLES, hlcNow, parseEventData, uuidv7,
  type Baby, type Event, type EventData, type EventType, type Household, type HlcState, type Member, type TableName
} from '@babylog/schema';
import type { Db, Row, SqlValue, Stmt } from '../db/types';

type Fields = Record<string, unknown>;
type BabyPatch = Partial<Omit<Baby, 'id' | 'household_id' | 'hlc' | 'device_id' | 'deleted' | 'server_seq'>>;
type Question = Appointment['questions'][number];
interface Session { household: Household; member: Member; baby: Baby }

export interface Repo {
  readonly deviceId: string;
  readonly persistent: boolean;
  subscribe(fn: (tables: TableName[]) => void): () => void;
  getSession(): Promise<Session | null>;
  onboard(input: {
    householdName: string; memberName: string; role: Member['role']; color: string;
    baby: { name: string; due_date: string | null; sex: Baby['sex']; birth_at: number | null };
  }): Promise<void>;
  updateBaby(patch: BabyPatch): Promise<void>;
  startEvent<T extends EventType>(type: T, data: EventData<T>, startedAt?: number): Promise<Event>;
  endEvent(id: string, endedAt?: number): Promise<void>;
  updateEvent(id: string, patch: { started_at?: number; ended_at?: number | null; data?: unknown; note?: string | null }): Promise<void>;
  deleteEvent(id: string): Promise<void>;
  getOpenEvent(type: EventType): Promise<Event | null>;
  listEvents(q: { type: EventType; since?: number; limit?: number }): Promise<Event[]>;
  createAppointment(input: {
    kind: Appointment['kind']; scheduled_at: number; doctor?: string | null; location?: string | null; questions?: string[];
  }): Promise<Appointment>;
  updateAppointment(id: string, patch: Partial<Pick<Appointment, 'kind' | 'scheduled_at' | 'doctor' | 'location' | 'summary' | 'questions'>>): Promise<void>;
  deleteAppointment(id: string): Promise<void>;
  listAppointments(): Promise<Appointment[]>;
}

const JSON_COLS = ['data', 'questions'];
const ser = (v: unknown): SqlValue =>
  typeof v === 'boolean' ? (v ? 1 : 0) : v !== null && typeof v === 'object' ? JSON.stringify(v) : (v as SqlValue);

function fromRow<T>(table: TableName, r: Row): T {
  const o: Fields = { ...r, deleted: r.deleted === 1 };
  for (const c of JSON_COLS) if (typeof o[c] === 'string') o[c] = JSON.parse(o[c]);
  return TABLES[table].parse(o) as T;
}

export async function createRepo(db: Db, opts: { now?: () => number } = {}): Promise<Repo> {
  const now = opts.now ?? Date.now;
  const listeners = new Set<(t: TableName[]) => void>();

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

  /** Stamps, validates and writes rows + outbox + HLC state in one tx, then notifies. Call inside serial(). */
  async function write(items: { table: TableName; row: Fields }[], extra: Stmt[] = [], afterCommit?: () => void): Promise<Fields[]> {
    let st = hlc;
    const stmts: Stmt[] = [];
    const rows = items.map(({ table, row }) => {
      const n = hlcNow(st, now(), id);
      st = n.state;
      const full = TABLES[table].parse({ ...row, hlc: n.hlc, device_id: id, server_seq: null }) as Fields;
      const cols = Object.keys(full);
      stmts.push({
        sql: `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${cols
          .filter((c) => c !== 'id')
          .map((c) => `${c} = excluded.${c}`)
          .join(',')}`,
        params: cols.map((c) => ser(full[c]))
      });
      stmts.push({ sql: 'INSERT OR IGNORE INTO outbox (table_name, row_id) VALUES (?, ?)', params: [table, full.id as string] });
      return full;
    });
    await db.tx([...stmts, ...extra, setMeta('hlc', JSON.stringify(st))]);
    hlc = st;
    afterCommit?.();
    const tables = [...new Set(items.map((i) => i.table))];
    for (const l of [...listeners]) {
      try { l(tables); } catch (e) { console.error('repo listener failed', e); }
    }
    return rows;
  }

  async function select<T>(table: TableName, where: string, params: SqlValue[] = [], tail = ''): Promise<T[]> {
    const rows = await db.query(
      `SELECT * FROM ${table} WHERE deleted = 0 AND household_id = ? ${where ? 'AND ' + where : ''} ${tail}`,
      [needIds().household_id, ...params]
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
    appointments: ['kind','scheduled_at','doctor','location','summary','questions']
  };
  const pick = (table: string, p: Fields): Fields =>
    Object.fromEntries(Object.entries(p).filter(([k]) => EDITABLE[table]!.includes(k)));
  const change = (table: TableName, rowId: string, patch: Fields | ((cur: Fields) => Fields), tombstone = false) =>
    serial(async () => {
      const cur = await getOne<Fields>(table, rowId);
      await write([{ table, row: { ...cur, ...(tombstone ? { deleted: true } : pick(table, typeof patch === 'function' ? patch(cur) : patch)) } }]);
    });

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
        const row = newEventRow(type, parseEventData(type, data), startedAt ?? now());
        return (await write([{ table: 'events', row }]))[0] as Event;
      }),
    endEvent: (rowId, endedAt) => change('events', rowId, { ended_at: endedAt ?? now() }),
    updateEvent: (rowId, patch) =>
      change('events', rowId, (cur) => {
        const p: Fields = { ...patch };
        if ('data' in p) p.data = parseEventData(cur.type as EventType, p.data);
        return p;
      }),
    deleteEvent: (rowId) => change('events', rowId, {}, true),
    async getOpenEvent(type) {
      return (await select<Event>('events', 'type = ? AND ended_at IS NULL', [type], 'ORDER BY started_at DESC LIMIT 1'))[0] ?? null;
    },
    listEvents: ({ type, since, limit }) => {
      if (limit !== undefined && !(Number.isSafeInteger(limit) && limit > 0)) return Promise.reject(new Error('invalid limit'));
      return select<Event>('events', ['type = ?', ...(since === undefined ? [] : ['started_at >= ?'])].join(' AND '), [type, ...(since === undefined ? [] : [since]), ...(limit === undefined ? [] : [limit])], 'ORDER BY started_at DESC' + (limit === undefined ? '' : ' LIMIT ?'));
    },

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
    listAppointments: () => select<Appointment>('appointments', '', [], 'ORDER BY scheduled_at ASC')
  };
}
