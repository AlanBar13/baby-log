// WHO Child Growth Standards (0-5 years), LMS method.
// Source: https://www.who.int/tools/child-growth-standards/standards (expanded tables by day; see who/*.json `source`).
// Method: WHO Child Growth Standards: Methods and development (2006), ch. 4 (LMS) and the restricted
// |z| > 3 adjustment for weight-for-age. Data and formulas reviewed: 2026-12-11.
import hcfaBoys from "../who/hcfa-boys.json";
import hcfaGirls from "../who/hcfa-girls.json";
import lhfaBoys from "../who/lhfa-boys.json";
import lhfaGirls from "../who/lhfa-girls.json";
import wfaBoys from "../who/wfa-boys.json";
import wfaGirls from "../who/wfa-girls.json";

export type GrowthIndicator = "weight" | "length" | "head";
export type GrowthSex = "F" | "M";
/** weight: kg; length/head: cm. */
interface LmsTable { L: number[]; M: number[]; S: number[] }

export const MAX_AGE_DAYS = 1856;

/** z-scores of the percentiles we draw: P3, P15, P50, P85, P97. */
export const PERCENTILE_Z = { 3: -1.8807936, 15: -1.0364334, 50: 0, 85: 1.0364334, 97: 1.8807936 } as const;

const TABLES: Record<GrowthIndicator, Record<GrowthSex, LmsTable>> = {
  weight: { M: wfaBoys, F: wfaGirls },
  length: { M: lhfaBoys, F: lhfaGirls },
  head: { M: hcfaBoys, F: hcfaGirls },
};

function lms(indicator: GrowthIndicator, sex: GrowthSex, ageDays: number): { L: number; M: number; S: number } | null {
  if (!Number.isInteger(ageDays) || ageDays < 0 || ageDays > MAX_AGE_DAYS) return null;
  const t = TABLES[indicator][sex];
  return { L: t.L[ageDays]!, M: t.M[ageDays]!, S: t.S[ageDays]! };
}

/** Value (kg or cm) at a given z for the LMS parameters. */
function valueAt({ L, M, S }: { L: number; M: number; S: number }, z: number): number {
  return L === 0 ? M * Math.exp(S * z) : M * Math.pow(1 + L * S * z, 1 / L);
}

/** Standard normal CDF via erf, Abramowitz & Stegun 7.1.26 (|error| < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/** z-score of `value` (kg for weight, cm otherwise); null if age is outside 0..1856 days or value <= 0. */
export function zScore(indicator: GrowthIndicator, sex: GrowthSex, ageDays: number, value: number): number | null {
  const p = lms(indicator, sex, ageDays);
  if (!p || !(value > 0)) return null;
  const z = p.L !== 0 ? (Math.pow(value / p.M, p.L) - 1) / (p.L * p.S) : Math.log(value / p.M) / p.S;
  // WHO restricted adjustment (weight-for-age only): beyond |z| = 3 use a linear extension from the SD2/SD3 values.
  if (indicator === "weight" && Math.abs(z) > 3) {
    const sd3 = valueAt(p, Math.sign(z) * 3);
    const sd2 = valueAt(p, Math.sign(z) * 2);
    return Math.sign(z) * 3 + (value - sd3) / (Math.abs(sd3 - sd2));
  }
  return z;
}

/** Percentile 0..100 of `value` (kg for weight, cm otherwise); null outside the tables. */
export function percentile(indicator: GrowthIndicator, sex: GrowthSex, ageDays: number, value: number): number | null {
  const z = zScore(indicator, sex, ageDays, value);
  return z === null ? null : normalCdf(z) * 100;
}

/** Value (kg or cm) of the curve at z for an age; for drawing percentile curves. Null outside the tables. */
export function valueAtZ(indicator: GrowthIndicator, sex: GrowthSex, ageDays: number, z: number): number | null {
  const p = lms(indicator, sex, ageDays);
  return p ? valueAt(p, z) : null;
}
