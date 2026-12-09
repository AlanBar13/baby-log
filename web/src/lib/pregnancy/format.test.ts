import { expect, test } from 'vitest';
import { daysUntil, fmtDuration } from './format';

test('fmtDuration', () => {
  expect(fmtDuration(65_000)).toBe('01:05');
  expect(fmtDuration(3_700_000)).toBe('61:40');
});

test('daysUntil is calendar arithmetic', () => {
  const now = new Date(2026, 0, 10, 23, 59).getTime();
  expect(daysUntil('2026-01-10', now)).toBe(0);
  expect(daysUntil('2026-01-11', now)).toBe(1);
  expect(daysUntil('2026-01-08', now)).toBe(-2);
});
