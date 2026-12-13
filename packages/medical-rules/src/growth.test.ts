import { describe, expect, it } from "vitest";
import fixtures from "../who/who-percentile-fixtures.json";
import { normalCdf, percentile, valueAtZ, zScore, type GrowthIndicator, type GrowthSex } from "./growth";

const IND: Record<string, GrowthIndicator> = { wfa: "weight", lhfa: "length", hcfa: "head" };

describe("WHO percentiles", () => {
  it("has fixtures", () => expect(fixtures.length).toBeGreaterThanOrEqual(5));
  for (const f of fixtures) {
    it(`${f.table} day ${f.day} P${f.percentile}`, () => {
      const [ind, sex] = f.table.split("-");
      const p = percentile(IND[ind!]!, sex === "boys" ? "M" : "F", f.day, f.value);
      expect(Math.abs(p! - f.percentile)).toBeLessThanOrEqual(0.3);
    });
  }

  it("valueAtZ inverts zScore", () => {
    const v = valueAtZ("weight", "F", 100, 1.0364334)!;
    expect(zScore("weight", "F", 100, v)).toBeCloseTo(1.0364334, 6);
    expect(valueAtZ("head", "M", 100, 0)).toBeGreaterThan(38);
  });

  it("normalCdf basics", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 7);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 4);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 4);
  });

  it("returns null outside the tables", () => {
    expect(percentile("weight", "M", -1, 3)).toBeNull();
    expect(percentile("weight", "M", 1857, 3)).toBeNull();
    expect(percentile("weight", "M", 1.5, 3)).toBeNull();
  });

  it("weight restricted adjustment is continuous at |z| = 3", () => {
    const at = (z: number) => zScore("weight", "M", 200, valueAtZ("weight", "M", 200, z)!)!;
    expect(at(3)).toBeCloseTo(3, 6);
    expect(at(3.5)).toBeGreaterThan(3);
    expect(at(-3.5)).toBeLessThan(-3);
  });
});
