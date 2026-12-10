-- name: InsertHousehold :exec
INSERT INTO households (id, created_at) VALUES (?, ?);

-- name: CountHouseholds :one
SELECT COUNT(*) FROM households WHERE id = ?;

-- name: CountDevices :one
SELECT COUNT(*) FROM devices WHERE id = ?;

-- name: InsertDevice :exec
INSERT INTO devices (id, household_id, name, token_hash, created_at, last_seen_at)
VALUES (?, ?, ?, ?, ?, ?);

-- name: DeviceByTokenHash :one
SELECT id, household_id, revoked, last_seen_at FROM devices WHERE token_hash = ?;

-- name: TouchDevice :exec
UPDATE devices SET last_seen_at = ? WHERE id = ?;

-- name: ListDevices :many
SELECT id, name, created_at, last_seen_at, revoked FROM devices
WHERE household_id = ? ORDER BY created_at, id;

-- name: RevokeDevice :execrows
UPDATE devices SET revoked = 1 WHERE id = ? AND household_id = ?;

-- name: InsertInvite :exec
INSERT INTO invites (code_hash, household_id, expires_at) VALUES (?, ?, ?);

-- name: InviteByHash :one
SELECT household_id, expires_at, used_at FROM invites WHERE code_hash = ?;

-- name: UseInvite :execrows
UPDATE invites SET used_at = ? WHERE code_hash = ? AND used_at IS NULL;

-- name: RowMeta :one
SELECT household_id, hlc FROM rows WHERE table_name = ? AND id = ?;

-- name: UpsertRow :execrows
INSERT INTO rows (table_name, id, household_id, hlc, device_id, deleted, server_seq, cols)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (table_name, id) DO UPDATE SET
  hlc = excluded.hlc, device_id = excluded.device_id, deleted = excluded.deleted,
  server_seq = excluded.server_seq, cols = excluded.cols
WHERE rows.household_id = excluded.household_id;

-- name: NextSeq :one
UPDATE seq_counter SET value = value + 1 WHERE id = 1 RETURNING value;

-- name: PullRows :many
SELECT table_name, id, hlc, device_id, deleted, server_seq, cols FROM rows
WHERE household_id = ? AND server_seq > ? ORDER BY server_seq LIMIT ?;

-- name: CountLiveInvites :one
SELECT COUNT(*) FROM invites WHERE household_id = ? AND used_at IS NULL AND expires_at > ?;

-- name: MaxSeq :one
SELECT value FROM seq_counter WHERE id = 1;

-- name: HouseholdMaxSeq :one
SELECT CAST(COALESCE(MAX(server_seq), 0) AS INTEGER) FROM rows WHERE household_id = ?;

-- name: GetSetting :one
SELECT value FROM settings WHERE key = ?;

-- name: SetSetting :exec
INSERT INTO settings (key, value) VALUES (?, ?)
ON CONFLICT (key) DO UPDATE SET value = excluded.value;

-- name: UpsertSubscription :execrows
INSERT INTO push_subscriptions (endpoint, household_id, device_id, p256dh, auth, created_at)
VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT (endpoint) DO UPDATE SET
  household_id = excluded.household_id, device_id = excluded.device_id,
  p256dh = excluded.p256dh, auth = excluded.auth
WHERE push_subscriptions.household_id = excluded.household_id;

-- name: DeleteSubscription :exec
DELETE FROM push_subscriptions WHERE endpoint = ?;

-- name: DeleteHouseholdSubscription :exec
DELETE FROM push_subscriptions WHERE endpoint = ? AND household_id = ?;

-- name: DeleteDeviceSubscriptions :exec
DELETE FROM push_subscriptions WHERE device_id = ?;

-- name: SubscriptionHouseholds :many
SELECT DISTINCT s.household_id FROM push_subscriptions s
JOIN devices d ON d.id = s.device_id WHERE d.revoked = 0;

-- name: HouseholdSubscriptions :many
SELECT s.endpoint, s.p256dh, s.auth FROM push_subscriptions s
JOIN devices d ON d.id = s.device_id WHERE d.revoked = 0 AND s.household_id = ?;

-- name: DeviceSubscriptions :many
SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE device_id = ?;

-- name: FiredAt :one
SELECT fired_at FROM reminder_fired WHERE reminder_id = ?;

-- name: SetFiredAt :exec
INSERT INTO reminder_fired (reminder_id, household_id, fired_at) VALUES (?, ?, ?)
ON CONFLICT (reminder_id) DO UPDATE SET fired_at = excluded.fired_at;

-- name: LastFeedingStart :one
SELECT CAST(json_extract(cols, '$.started_at') AS INTEGER) AS started_at FROM rows
WHERE table_name = 'events' AND household_id = ? AND deleted = 0
  AND json_valid(cols) AND json_extract(cols, '$.type') = 'feeding' AND json_extract(cols, '$.started_at') IS NOT NULL
ORDER BY 1 DESC LIMIT 1;

-- name: AppointmentTimes :many
SELECT CAST(json_extract(cols, '$.scheduled_at') AS INTEGER) AS scheduled_at FROM rows
WHERE table_name = 'appointments' AND household_id = ? AND deleted = 0
  AND json_valid(cols) AND json_extract(cols, '$.scheduled_at') IS NOT NULL;

-- name: HouseholdReminders :many
SELECT id, cols FROM rows WHERE table_name = 'reminders' AND household_id = ? AND deleted = 0 AND json_valid(cols);
