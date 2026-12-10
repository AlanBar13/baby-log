// Medical rules. Source: PLAN.md §7.
// Do not add values here that are not in PLAN.md §7.
// Revisado: 2026-12-09
import type { StoolColor } from "@babylog/schema";

export const FEVER_THRESHOLD_C = 38.0;
export const FEVER_MAX_AGE_DAYS = 90;

export function ageInDays(birthAt: number, at: number): number {
  return Math.floor((at - birthAt) / 86_400_000);
}

export function isFeverAlert({ celsius, takenAt, birthAt }: { celsius: number; takenAt: number; birthAt: number | null }): boolean {
  if (birthAt === null || celsius < FEVER_THRESHOLD_C) return false;
  const age = ageInDays(birthAt, takenAt);
  return age >= 0 && age < FEVER_MAX_AGE_DAYS;
}

export const PALE_STOOL_COLORS: readonly StoolColor[] = ["blanco", "gris", "amarillo_claro"];

export function isPaleStool(color?: StoolColor): boolean {
  return color !== undefined && PALE_STOOL_COLORS.includes(color);
}
