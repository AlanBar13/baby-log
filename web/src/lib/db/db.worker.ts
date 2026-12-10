/// <reference lib="webworker" />
import sqlite3InitModule, { type Database } from '@sqlite.org/sqlite-wasm';
import { migrateDb, run, select, tx } from './ops';
import type { Row, SqlValue, Stmt } from './types';

export type Req =
  | { id: number; op: 'open' | 'close' }
  | { id: number; op: 'query' | 'exec'; sql: string; params?: SqlValue[] }
  | { id: number; op: 'tx'; stmts: Stmt[] };
export type Res =
  | { id: number; ok: true; rows?: Row[]; persistent?: boolean }
  | { id: number; ok: false; error: string };

async function open(): Promise<{ db: Database; persistent: boolean }> {
  const sqlite3 = await sqlite3InitModule();
  // On reload the previous page's worker may still hold the sync access handles for a moment:
  // retry instead of falling back. preserveOnInitFailure: a failed attempt must never delete the pool.
  const hasOpfs = typeof FileSystemFileHandle !== 'undefined' && 'createSyncAccessHandle' in FileSystemFileHandle.prototype;
  // forceReinitIfPreviouslyFailed exists at runtime (3.55) but is missing from the .d.ts.
  const opts = { preserveOnInitFailure: true, forceReinitIfPreviouslyFailed: true };
  for (let attempt = 0; ; attempt++) {
    try {
      const pool = await sqlite3.installOpfsSAHPoolVfs(opts);
      return { db: new pool.OpfsSAHPoolDb('/babylog.sqlite3'), persistent: true };
    } catch (e) {
      // ponytail: fixed 250 ms × 20 (~5 s); enough for a reload, a truly open second tab still falls back.
      if (hasOpfs && attempt < 20) { await new Promise((r) => setTimeout(r, 250)); continue; }
      // No OPFS / sahpool (or locked by another tab): in-memory, UI warns via persistent=false.
      console.warn('OPFS sahpool unavailable, using in-memory DB', e);
      return { db: new sqlite3.oo1.DB(':memory:', 'c'), persistent: false };
    }
  }
}

const ready = open().then(async (o) => {
  await migrateDb(o.db);
  return o;
});

self.onmessage = async (ev: MessageEvent<Req>) => {
  const m = ev.data;
  try {
    const { db, persistent } = await ready;
    let rows: Row[] | undefined;
    if (m.op === 'open') {
      (self as DedicatedWorkerGlobalScope).postMessage({ id: m.id, ok: true, persistent } satisfies Res);
      return;
    }
    if (m.op === 'close') db.close();
    else if (m.op === 'query') rows = select(db, m.sql, m.params);
    else if (m.op === 'exec') run(db, m.sql, m.params);
    else if (m.op === 'tx') tx(db, m.stmts);
    (self as DedicatedWorkerGlobalScope).postMessage({ id: m.id, ok: true, rows } satisfies Res);
  } catch (e) {
    (self as DedicatedWorkerGlobalScope).postMessage({ id: m.id, ok: false, error: String(e) } satisfies Res);
  }
};
