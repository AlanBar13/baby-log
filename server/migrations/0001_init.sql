-- +goose Up
CREATE TABLE households (
  id         TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

CREATE TABLE devices (
  id           TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id),
  name         TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL DEFAULT 0,
  revoked      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE invites (
  code_hash    TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id),
  expires_at   INTEGER NOT NULL,
  used_at      INTEGER
);

-- Generic synced rows (PLAN.md 5.1): cols is opaque JSON.
CREATE TABLE rows (
  table_name   TEXT NOT NULL,
  id           TEXT NOT NULL,
  household_id TEXT NOT NULL,
  hlc          TEXT NOT NULL,
  device_id    TEXT NOT NULL,
  deleted      INTEGER NOT NULL DEFAULT 0,
  server_seq   INTEGER NOT NULL UNIQUE,
  cols         TEXT NOT NULL,
  PRIMARY KEY (table_name, id)
);
CREATE INDEX rows_household_seq ON rows(household_id, server_seq);

-- Global monotonic server_seq counter (single row).
CREATE TABLE seq_counter (
  id    INTEGER PRIMARY KEY CHECK (id = 1),
  value INTEGER NOT NULL
);
INSERT INTO seq_counter (id, value) VALUES (1, 0);

-- +goose Down
DROP TABLE seq_counter;
DROP TABLE rows;
DROP TABLE invites;
DROP TABLE devices;
DROP TABLE households;
