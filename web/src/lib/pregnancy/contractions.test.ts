import { expect, test } from 'vitest';
import { HOUR_MS, lastHourSummary, withIntervals } from './contractions';

const now = 10 * HOUR_MS;
const c = (min: number, dur: number | null) => ({
  started_at: now - min * 60_000,
  ended_at: dur === null ? null : now - min * 60_000 + dur * 1000
});

test('0 and 1 contractions', () => {
  expect(lastHourSummary([], now)).toEqual({ count: 0, avgDurationMs: null, avgIntervalMs: null });
  expect(lastHourSummary([c(5, 60)], now)).toEqual({ count: 1, avgDurationMs: 60_000, avgIntervalMs: null });
  expect(withIntervals([c(5, 60)])[0].intervalMs).toBeNull();
});

test('intervals are start to start, newest first', () => {
  const r = withIntervals([c(20, 30), c(10, null), c(30, 40)]);
  expect(r.map((x) => x.intervalMs)).toEqual([600_000, 600_000, null]);
  expect(r[0].durationMs).toBeNull();
});

test('in-progress excluded from averages', () => {
  const s = lastHourSummary([c(30, 60), c(20, 120), c(1, null)], now);
  expect(s).toEqual({ count: 2, avgDurationMs: 90_000, avgIntervalMs: 600_000 });
});

test('exact 60 min boundary is included, older is not', () => {
  expect(lastHourSummary([c(60, 30)], now).count).toBe(1);
  expect(lastHourSummary([{ started_at: now - HOUR_MS - 1, ended_at: now - HOUR_MS + 5 }], now).count).toBe(0);
});
