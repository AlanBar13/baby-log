import { expect, test } from 'vitest';
import { ago, nextSide } from './format';

test('ago', () => {
  expect(ago(10_000)).toBe('hace un momento');
  expect(ago(5 * 60_000)).toBe('hace 5 min');
  expect(ago(125 * 60_000)).toBe('hace 2 h 5 min');
  expect(ago(3 * 3_600_000)).toBe('hace 3 h');
  expect(ago(50 * 3_600_000)).toBe('hace 2 d');
});

test('nextSide alternates', () => {
  expect([nextSide('L'), nextSide('R'), nextSide('both'), nextSide()]).toEqual(['R', 'L', 'L', 'L']);
});
