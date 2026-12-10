-- +goose Up
CREATE TABLE push_subscriptions (
  endpoint     TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  device_id    TEXT NOT NULL REFERENCES devices(id),
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_device ON push_subscriptions(device_id);
CREATE INDEX push_subscriptions_household ON push_subscriptions(household_id);

-- Last fired instance per reminder (PLAN.md 8.1); not synced.
CREATE TABLE reminder_fired (
  reminder_id  TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  fired_at     INTEGER NOT NULL
);

-- Server key/value (VAPID private key).
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- +goose Down
DROP TABLE settings;
DROP TABLE reminder_fired;
DROP TABLE push_subscriptions;
