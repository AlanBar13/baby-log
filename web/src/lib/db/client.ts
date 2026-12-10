import type { Res } from './db.worker';
import type { Db, Row } from './types';

let singleton: Promise<Db> | undefined;

export function openDb(): Promise<Db> {
  // Clear on failure so a retry/reload tries again (never cache a rejection).
  return (singleton ??= create().catch((e) => {
    singleton = undefined;
    throw e;
  }));
}

async function create(): Promise<Db> {
  const worker = new Worker(new URL('./db.worker.ts', import.meta.url), { type: 'module' });
  let next = 0;
  let broken: Error | undefined;
  const pending = new Map<number, { resolve: (r: Res & { ok: true }) => void; reject: (e: Error) => void }>();
  const crash = (msg: string) => {
    broken = new Error('database worker crashed; reload the app', { cause: msg });
    for (const p of pending.values()) p.reject(broken);
    pending.clear();
    worker.terminate();
    singleton = undefined;
  };
  worker.onmessage = (ev: MessageEvent<Res>) => {
    const p = pending.get(ev.data.id);
    if (!p) return;
    pending.delete(ev.data.id);
    if (ev.data.ok) p.resolve(ev.data);
    else p.reject(new Error(ev.data.error));
  };
  worker.onerror = (ev) => crash(ev.message);
  worker.onmessageerror = () => crash('messageerror');
  const call = (req: Record<string, unknown>) =>
    new Promise<Res & { ok: true }>((resolve, reject) => {
      if (broken) return reject(broken);
      const id = next++;
      pending.set(id, { resolve, reject });
      worker.postMessage({ ...req, id });
    });

  // The newest window owns the OPFS pool: announce ourselves, release when another window does.
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('babylog-db');
    channel.onmessage = async (ev) => {
      if (ev.data !== 'take') return;
      channel.close();
      await call({ op: 'close' }).catch(() => {}); // queued after in-flight writes
      broken = new Error('database released to another window');
      for (const p of pending.values()) p.reject(broken);
      pending.clear();
      worker.terminate();
      globalThis.dispatchEvent(new Event('babylog-db-released'));
    };
    channel.postMessage('take');
  }

  let persistent: boolean | undefined;
  try {
    persistent = (await call({ op: 'open' })).persistent;
  } catch (e) {
    worker.terminate(); // open/migration failed: let the error reach the caller
    throw e;
  }
  return {
    persistent: persistent === true,
    query: async <T extends Row = Row>(sql: string, params?: Parameters<Db['exec']>[1]) =>
      ((await call({ op: 'query', sql, params })).rows ?? []) as T[],
    exec: async (sql, params) => void (await call({ op: 'exec', sql, params })),
    tx: async (stmts) => void (await call({ op: 'tx', stmts }))
  };
}
