import type { ReminderRule } from '@babylog/schema';
import { describe, expect, it } from 'vitest';
import vectors from '../../../../packages/schema/reminder-vectors.json';
import { latestDue, nextDue } from './schedule';

describe('reminder vectors (PLAN.md §8.1)', () => {
  for (const c of vectors.cases) {
    it(c.name, () => {
      const r = { kind: c.kind, rule: c.rule } as ReminderRule;
      const input = { lastFeeding: c.last_feeding, appointments: c.appointments };
      expect(latestDue(r, c.now, input)).toBe(c.latest);
      expect(nextDue(r, c.now, input)).toBe(c.next);
    });
  }
});
