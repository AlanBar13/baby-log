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
