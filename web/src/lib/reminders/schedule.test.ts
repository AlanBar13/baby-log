import { Reminder, type ReminderRule } from '@babylog/schema';
import { describe, expect, it } from 'vitest';
import vectors from '../../../../packages/schema/reminder-vectors.json';
import { latestDue, nextDue } from './schedule';

const base = { id: '0198a2c4-0000-7000-8000-000000000000', household_id: 'h', hlc: 'x', device_id: 'd', deleted: false, server_seq: null, enabled: true };

describe('reminder vectors (PLAN.md §8.1)', () => {
  for (const c of vectors.cases) {
    it(c.name, () => {
      const r = { kind: c.kind, rule: c.rule } as ReminderRule;
      const input = { lastFeeding: c.last_feeding, appointments: c.appointments, vaccines: c.vaccines ?? [] };
      // A rule that fails the schema is invalid: it never fires (the vectors expect null).
      const valid = Reminder.safeParse({ ...base, ...r }).success;
      expect(valid ? latestDue(r, c.now, input) : null).toBe(c.latest);
      expect(valid ? nextDue(r, c.now, input) : null).toBe(c.next);
    });
  }
});
