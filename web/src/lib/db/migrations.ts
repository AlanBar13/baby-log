import type { SqlValue } from './types';

const sync = `
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  hlc TEXT NOT NULL,
  device_id TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  server_seq INTEGER`;

// Index = version - 1. Never edit a shipped migration; append a new one.
export const migrations: string[] = [
  `
CREATE TABLE households (${sync},
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE members (${sync},
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('parent', 'caregiver')),
  color TEXT NOT NULL
);
CREATE TABLE babies (${sync},
  name TEXT NOT NULL,
  sex TEXT CHECK (sex IN ('F', 'M')),
  birth_at INTEGER,
  due_date TEXT,
  birth_weight_g INTEGER,
  birth_length_cm REAL,
  birth_head_cm REAL,
  gestational_weeks INTEGER,
  apgar_1 INTEGER,
  apgar_5 INTEGER,
  blood_type TEXT,
  notes TEXT
);
CREATE TABLE events (${sync},
  baby_id TEXT,
  member_id TEXT NOT NULL,
  type TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  data TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),
  note TEXT
);
CREATE INDEX events_household_type_started ON events (household_id, type, started_at);
CREATE TABLE appointments (${sync},
  baby_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('prenatal', 'pediatra', 'otro')),
  scheduled_at INTEGER NOT NULL,
  doctor TEXT,
  location TEXT,
  questions TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(questions)),
  summary TEXT
);
CREATE TABLE outbox (
  table_name TEXT NOT NULL,
  row_id TEXT NOT NULL,
  PRIMARY KEY (table_name, row_id)
) WITHOUT ROWID;
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`,
  // Local-only photos: never synced, outboxed or exported.
  `CREATE TABLE photos (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL);`,
  // Phase 4: synced reminders (PLAN.md §8.1).
  `
CREATE TABLE reminders (${sync},
  kind TEXT NOT NULL CHECK (kind IN ('feeding', 'medication', 'appointment')),
  rule TEXT NOT NULL CHECK (json_valid(rule)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
);
`,
  // Phase 5: medical follow-up tables + reminders.kind gains 'vaccine' (SQLite cannot alter a CHECK: rebuild).
  `
CREATE TABLE measurements (${sync},
  baby_id TEXT NOT NULL,
  measured_at INTEGER NOT NULL,
  weight_g REAL,
  length_cm REAL,
  head_cm REAL,
  source TEXT NOT NULL CHECK (source IN ('home', 'doctor'))
);
CREATE INDEX measurements_baby_measured ON measurements (baby_id, measured_at);
CREATE TABLE vaccine_catalog (${sync},
  name TEXT NOT NULL,
  dose_label TEXT NOT NULL,
  recommended_age_days INTEGER CHECK (recommended_age_days IS NULL OR recommended_age_days >= 0),
  source TEXT NOT NULL CHECK (source IN ('cartilla_mx', 'custom'))
);
CREATE TABLE vaccine_doses (${sync},
  baby_id TEXT NOT NULL,
  catalog_id TEXT NOT NULL,
  applied_at INTEGER NOT NULL,
  lot TEXT,
  place TEXT,
  reaction_note TEXT
);
CREATE INDEX vaccine_doses_baby_catalog ON vaccine_doses (baby_id, catalog_id);
CREATE TABLE screenings (${sync},
  baby_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('metabolico', 'auditivo', 'cardiaco', 'visual', 'cadera')),
  done_at INTEGER,
  result TEXT NOT NULL CHECK (result IN ('normal', 'repetir', 'referido', 'pendiente')),
  note TEXT
);
CREATE INDEX screenings_baby_kind ON screenings (baby_id, kind);
CREATE TABLE reminders_new (${sync},
  kind TEXT NOT NULL CHECK (kind IN ('feeding', 'medication', 'appointment', 'vaccine')),
  rule TEXT NOT NULL CHECK (json_valid(rule)),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
);
INSERT INTO reminders_new SELECT id, household_id, hlc, device_id, deleted, server_seq, kind, rule, enabled FROM reminders;
DROP TABLE reminders;
ALTER TABLE reminders_new RENAME TO reminders;
`
];

type Exec = (sql: string, params?: SqlValue[]) => unknown;

/** Applies pending migrations, each in its own transaction. Idempotent. */
export async function migrate(exec: Exec, query: (sql: string) => unknown, upTo = migrations.length): Promise<void> {
  const rows = (await query('PRAGMA user_version')) as { user_version: number }[];
  for (let v = rows[0].user_version; v < upTo; v++) {
    await exec('BEGIN IMMEDIATE');
    try {
      // multi-statement SQL: exec without params runs them all
      await exec(migrations[v]);
      await exec(`PRAGMA user_version = ${v + 1}`);
      await exec('COMMIT');
    } catch (e) {
      await exec('ROLLBACK');
      throw e;
    }
  }
}
