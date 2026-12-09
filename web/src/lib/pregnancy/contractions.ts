// TODO(medical): alerta de contracciones requiere valores aprobados (PLAN §7)
export interface Span { started_at: number; ended_at: number | null }
export interface ContractionRow<T extends Span> { event: T; durationMs: number | null; intervalMs: number | null }
export interface Summary { count: number; avgDurationMs: number | null; avgIntervalMs: number | null }

export const HOUR_MS = 3_600_000;

/** Newest first. Interval = start minus the previous (older) contraction's start. */
export function withIntervals<T extends Span>(events: T[]): ContractionRow<T>[] {
  const s = [...events].sort((a, b) => b.started_at - a.started_at);
  return s.map((event, i) => ({
    event,
    durationMs: event.ended_at === null ? null : event.ended_at - event.started_at,
    intervalMs: i + 1 < s.length ? event.started_at - s[i + 1].started_at : null
  }));
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Completed contractions that started within [now-60min, now]; in-progress ones are ignored. */
export function lastHourSummary(events: Span[], now: number): Summary {
  const done = events
    .filter((e) => e.ended_at !== null && e.started_at >= now - HOUR_MS && e.started_at <= now)
    .sort((a, b) => a.started_at - b.started_at);
  return {
    count: done.length,
    avgDurationMs: avg(done.map((e) => (e.ended_at as number) - e.started_at)),
    avgIntervalMs: avg(done.slice(1).map((e, i) => e.started_at - done[i].started_at))
  };
}
