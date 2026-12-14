import { describe, expect, it } from 'vitest';
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { migrate, migrations } from './migrations';
import { run, select } from './ops';
import { openMemoryDb } from './memory';

const member = (id: string, role: string) => ({
  sql: `INSERT INTO members (id, household_id, hlc, device_id, display_name, role, color) VALUES (?, 'h', 'x', 'd', 'n', ?, 'c')`,
  params: [id, role]
});

describe('db', () => {
  it('migrates to user_version = migrations.length', async () => {
    const db = await openMemoryDb();
    const [r] = await db.query<{ user_version: number }>('PRAGMA user_version');
    expect(r.user_version).toBe(migrations.length);
    expect(r.user_version).toBe(4);
  });

  it('v4 rebuild of reminders preserves rows', async () => {
    const sqlite3 = await sqlite3InitModule();
    const raw = new sqlite3.oo1.DB(':memory:', 'c');
    const go = (upTo: number) => migrate((sql, p) => run(raw, sql, p), (sql) => select(raw, sql), upTo);
    await go(3);
    const ins = 'INSERT INTO reminders (id, household_id, hlc, device_id, deleted, server_seq, kind, rule, enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)';
    run(raw, ins, ['a', 'h', 'hlc-a', 'dev1', 0, 7, 'feeding', '{"after_min":180}', 1]);
    run(raw, ins, ['b', 'h', 'hlc-b', 'dev2', 1, null, 'appointment', '{"before_min":60}', 0]);
    const before = select(raw, 'SELECT * FROM reminders ORDER BY id');
    await go(4);
    expect(select(raw, 'SELECT * FROM reminders ORDER BY id')).toEqual(before);
    expect(before).toHaveLength(2);
    run(raw, ins, ['c', 'h', 'x', 'd', 0, null, 'vaccine', '{"before_min":1}', 1]);
  });

  it('re-running migrate is a no-op', async () => {
    const db = await openMemoryDb();
    await db.exec('INSERT INTO meta (key, value) VALUES (?, ?)', ['k', 'v']);
    await expect(migrateDbVia(db)).resolves.toBeUndefined();
    expect(await db.query('SELECT * FROM meta')).toHaveLength(1);
  });

  it('tx rolls back everything when a statement fails', async () => {
    const db = await openMemoryDb();
    await expect(db.tx([member('a', 'parent'), member('b', 'nope')])).rejects.toThrow();
    expect(await db.query('SELECT id FROM members')).toHaveLength(0);
    await db.tx([member('a', 'parent')]); // connection still usable
    expect(await db.query('SELECT id FROM members')).toHaveLength(1);
  });

  it('CHECKs reject bad role and bad JSON', async () => {
    const db = await openMemoryDb();
    await expect(db.exec(member('a', 'admin').sql, ['a', 'admin'])).rejects.toThrow();
    await expect(
      db.exec(
        `INSERT INTO events (id, household_id, hlc, device_id, member_id, type, started_at, data) VALUES ('e','h','x','d','m','t',0,?)`,
        ['{bad']
      )
    ).rejects.toThrow();
  });
});

// Db has no raw handle; reuse the migration through its public API.
const migrateDbVia = (db: Awaited<ReturnType<typeof openMemoryDb>>) =>
  migrate(
    (sql, p) => db.exec(sql, p),
    (sql) => db.query(sql)
  );
