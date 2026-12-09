import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { migrateDb, run, select, tx } from './ops';
import type { Db, Row } from './types';

/** In-memory DB for Vitest (Node). */
export async function openMemoryDb(): Promise<Db> {
  const sqlite3 = await sqlite3InitModule();
  const db = new sqlite3.oo1.DB(':memory:', 'c');
  await migrateDb(db);
  return {
    persistent: false,
    query: async <T extends Row = Row>(sql: string, params?: Parameters<Db['exec']>[1]) =>
      select(db, sql, params) as T[],
    exec: async (sql, params) => run(db, sql, params),
    tx: async (stmts) => tx(db, stmts)
  };
}
