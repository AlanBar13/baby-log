import type { Database } from '@sqlite.org/sqlite-wasm';
import { migrate } from './migrations';
import type { Row, SqlValue, Stmt } from './types';

// Synchronous core shared by the worker and the Node/Vitest in-memory DB.
export const run = (db: Database, sql: string, params?: SqlValue[]): void => {
  db.exec({ sql, bind: params?.length ? params : undefined });
};

export const select = (db: Database, sql: string, params?: SqlValue[]): Row[] =>
  db.exec({ sql, bind: params?.length ? params : undefined, rowMode: 'object', returnValue: 'resultRows' }) as Row[];

export function tx(db: Database, stmts: Stmt[]): void {
  run(db, 'BEGIN IMMEDIATE');
  try {
    for (const s of stmts) run(db, s.sql, s.params);
    run(db, 'COMMIT');
  } catch (e) {
    try { run(db, 'ROLLBACK'); } catch { /* tx already gone */ }
    throw e;
  }
}

export const migrateDb = (db: Database) =>
  migrate((sql) => run(db, sql), (sql) => select(db, sql));
