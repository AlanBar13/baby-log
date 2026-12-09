import { describe, expect, it } from "vitest";
import vectors from "../hlc-vectors.json";
import { compareHlc, formatHlc, hlcNow, hlcReceive, parseHlc, HLC_ZERO } from "./hlc";

describe("hlc vectors", () => {
  it("format", () => {
    for (const v of vectors.format) {
      expect(formatHlc(v.ms, v.counter, v.deviceId)).toBe(v.expect);
      expect(parseHlc(v.expect)).toEqual({ ms: v.ms, counter: v.counter, deviceId: v.deviceId });
    }
  });
  it("now", () => {
    for (const v of vectors.now) expect(hlcNow(v.state, v.nowMs, v.deviceId)).toEqual(v.expect);
  });
  it("receive", () => {
    for (const v of vectors.receive) expect(hlcReceive(v.state, v.remote, v.nowMs)).toEqual(v.expect);
  });
  it("compare", () => {
    for (const v of vectors.compare) expect(compareHlc(v.a, v.b)).toBe(v.expect);
  });
  it("parse rejects garbage", () => {
    expect(() => parseHlc("nope")).toThrow();
    expect(() => parseHlc("1-0000-d")).toThrow();
  });
});

describe("hlc property", () => {
  it("1000 random now/receive with +-1h clocks are strictly increasing", () => {
    const H = 3_600_000;
    let state = HLC_ZERO;
    let wall = 1_700_000_000_000;
    let prev = "";
    for (let i = 0; i < 1000; i++) {
      wall += Math.floor(Math.random() * 50);
      const nowMs = wall + Math.floor((Math.random() * 2 - 1) * H);
      if (Math.random() < 0.5) {
        const r = hlcNow(state, nowMs, "d");
        state = r.state;
      } else {
        const remote = formatHlc(wall + Math.floor((Math.random() * 2 - 1) * H), Math.floor(Math.random() * 65536), "r");
        state = hlcReceive(state, remote, nowMs);
      }
      const cur = formatHlc(state.ms, state.counter, "d");
      if (prev) expect(compareHlc(prev, cur)).toBe(-1);
      prev = cur;
    }
  });
});
