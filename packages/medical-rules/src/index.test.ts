import { describe, expect, it } from "vitest";
import { ageInDays, isFeverAlert, isPaleStool } from "./index";

const DAY = 86_400_000;
const birthAt = 1_000_000_000_000;
const fever = (celsius: number, takenAt = birthAt + DAY, b: number | null = birthAt) => isFeverAlert({ celsius, takenAt, birthAt: b });

describe("isFeverAlert", () => {
  it("threshold boundaries", () => {
    expect(fever(37.9)).toBe(false);
    expect(fever(38.0)).toBe(true);
    expect(fever(38.05)).toBe(true);
  });
  it("age boundaries", () => {
    expect(ageInDays(birthAt, birthAt + 90 * DAY - 3_600_000)).toBe(89);
    expect(fever(39, birthAt + 90 * DAY - 3_600_000)).toBe(true);
    expect(fever(39, birthAt + 90 * DAY)).toBe(false);
  });
  it("null birth and pre-birth", () => {
    expect(fever(39, birthAt, null)).toBe(false);
    expect(fever(39, birthAt - DAY)).toBe(false);
  });
});

describe("isPaleStool", () => {
  it("pale colors", () => {
    for (const c of ["blanco", "gris", "amarillo_claro"] as const) expect(isPaleStool(c)).toBe(true);
    expect(isPaleStool("amarillo")).toBe(false);
    expect(isPaleStool(undefined)).toBe(false);
  });
});
