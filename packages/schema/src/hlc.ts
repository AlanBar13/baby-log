// Hybrid Logical Clock. Format: <ms 13 digits>-<counter 4 hex>-<device_id>; string-comparable.
export type Hlc = string;
export interface HlcState { ms: number; counter: number }
export const HLC_ZERO: HlcState = { ms: 0, counter: 0 };

const MAX_COUNTER = 0xffff;
const RE = /^(\d{13})-([0-9a-f]{4})-(.+)$/;

export function formatHlc(ms: number, counter: number, deviceId: string): Hlc {
  return `${String(ms).padStart(13, "0")}-${counter.toString(16).padStart(4, "0")}-${deviceId}`;
}

export function parseHlc(h: Hlc): { ms: number; counter: number; deviceId: string } {
  const m = RE.exec(h);
  if (!m) throw new Error(`invalid HLC: ${h}`);
  return { ms: Number(m[1]), counter: parseInt(m[2]!, 16), deviceId: m[3]! };
}

export function compareHlc(a: Hlc, b: Hlc): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function norm(ms: number, counter: number): HlcState {
  return counter > MAX_COUNTER ? { ms: ms + 1, counter: 0 } : { ms, counter };
}

export function hlcNow(state: HlcState, nowMs: number, deviceId: string): { hlc: Hlc; state: HlcState } {
  const ms = Math.max(state.ms, nowMs);
  const next = norm(ms, ms === state.ms ? state.counter + 1 : 0);
  return { hlc: formatHlc(next.ms, next.counter, deviceId), state: next };
}

export function hlcReceive(state: HlcState, remote: Hlc, nowMs: number): HlcState {
  const r = parseHlc(remote);
  const ms = Math.max(state.ms, r.ms, nowMs);
  let counter = 0;
  const l = ms === state.ms;
  const rm = ms === r.ms;
  if (l && rm) counter = Math.max(state.counter, r.counter) + 1;
  else if (l) counter = state.counter + 1;
  else if (rm) counter = r.counter + 1;
  return norm(ms, counter);
}
