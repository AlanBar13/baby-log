import { TABLES, parseHlc } from '@babylog/schema';
import { ApiError, type Device, type Transport } from './transport';
import type { WireRow } from './wire';

interface Stored { row: WireRow; seq: number }
interface DeviceRec { id: string; household: string; name: string; revoked: boolean }

const DAY = 24 * 3600 * 1000;

/** In-memory implementation of the PLAN.md §5.1 API, for tests. */
export function createFakeServer(opts: { now?: () => number } = {}) {
  const now = opts.now ?? Date.now;
  let seq = 0;
  let codes = 0;
  const rows = new Map<string, Stored>(); // `${household}/${table}/${id}`
  const devices = new Map<string, DeviceRec>(); // by token
  const invites = new Map<string, string>(); // code -> household
  const streams = new Set<(seq: number) => void>();

  const newDevice = (household: string, id: string, name: string) => {
    if ([...devices.values()].some((d) => d.id === id)) throw new ApiError(409, 'conflict');
    const token = `tok-${id}`;
    devices.set(token, { id, household, name, revoked: false });
    return token;
  };

  function transport(getToken: () => Promise<string | null> = async () => null): Transport {
    const auth = async (): Promise<DeviceRec> => {
      const d = devices.get((await getToken()) ?? '');
      if (!d || d.revoked) throw new ApiError(401, 'unauthorized');
      return d;
    };
    return {
      async createHousehold({ household_id, device_id, device_name }) {
        if ([...devices.values()].some((d) => d.household === household_id)) throw new ApiError(409, 'conflict');
        return { token: newDevice(household_id, device_id, device_name) };
      },
      async invite() {
        const d = await auth();
        const code = `CODE${String(++codes).padStart(4, '0')}`;
        invites.set(code, d.household);
        return { code, expires_at: now() + 600_000 };
      },
      async redeem({ code, device_id, device_name }) {
        const household = invites.get(code);
        if (!household) throw new ApiError(400, 'invalid_code');
        invites.delete(code);
        return { token: newDevice(household, device_id, device_name), household_id: household };
      },
      async listDevices() {
        const me = await auth();
        const list: Device[] = [...devices.values()]
          .filter((d) => d.household === me.household)
          .map((d) => ({ device_id: d.id, name: d.name, created_at: 0, last_seen_at: null, revoked: d.revoked, current: d.id === me.id }));
        return { devices: list };
      },
      async revoke(id) {
        const me = await auth();
        for (const d of devices.values()) if (d.id === id && d.household === me.household) d.revoked = true;
      },
      async push(changes) {
        const me = await auth();
        const rejected: { table: string; id: string; reason: string }[] = [];
        let changed = false;
        for (const c of changes) {
          const reject = (reason: string) => rejected.push({ table: String(c?.table), id: String(c?.id), reason });
          if (!c || !Object.hasOwn(TABLES, c.table)) { reject('unknown_table'); continue; }
          let ms: number;
          try { ms = parseHlc(c.hlc).ms; } catch { reject('bad_hlc'); continue; }
          if (ms > now() + DAY) { reject('clock_skew'); continue; }
          if (c.table === 'households' && c.id !== me.household) { reject('wrong_household'); continue; }
          const key = `${me.household}/${c.table}/${c.id}`;
          const stored = rows.get(key);
          if (stored && c.hlc <= stored.row.hlc) continue; // idempotent
          const { server_seq: _ignored, ...row } = c;
          rows.set(key, { row: structuredClone(row), seq: ++seq });
          changed = true;
        }
        if (changed) for (const s of [...streams]) s(seq);
        return { accepted: changes.length - rejected.length, rejected };
      },
      async pull(since, limit) {
        const me = await auth();
        if (since > seq) throw new ApiError(409, 'cursor_ahead');
        const all = [...rows.entries()]
          .filter(([k, v]) => k.startsWith(`${me.household}/`) && v.seq > since)
          .map(([, v]) => v)
          .sort((a, b) => a.seq - b.seq);
        const page = all.slice(0, limit);
        return {
          rows: page.map((v) => ({ ...structuredClone(v.row), server_seq: v.seq })),
          next: page.length ? page[page.length - 1]!.seq : since,
          hasMore: all.length > page.length
        };
      },
      // Web Push is not simulated: stubs only.
      async pushKey() { return { key: '' }; },
      async pushSubscribe() { await auth(); },
      async pushUnsubscribe() { await auth(); },
      async pushTest() { await auth(); },
      async stream(onSeq, signal) {
        await auth();
        await new Promise<void>((resolve) => {
          streams.add(onSeq);
          signal.addEventListener('abort', () => { streams.delete(onSeq); resolve(); }, { once: true });
        });
      }
    };
  }

  /** Simulates restoring a backup: state goes back to the snapshot, seq included. */
  const snapshot = () => ({ rows: structuredClone([...rows]), seq });
  const restore = (s: ReturnType<typeof snapshot>) => {
    rows.clear();
    for (const [k, v] of structuredClone(s.rows)) rows.set(k, v);
    seq = s.seq;
  };

  return { transport, rowCount: () => rows.size, snapshot, restore };
}
