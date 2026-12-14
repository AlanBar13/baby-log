import type { ReminderRule } from '@babylog/schema';

const MIN = 60_000;

export interface ScheduleInput {
  /** started_at of the newest non-deleted feeding. */
  lastFeeding: number | null;
  /** scheduled_at of non-deleted appointments. */
  appointments: number[];
  /** due times (birth_at + recommended_age_days) of catalog vaccines not yet applied to the baby. */
  vaccines: number[];
}

type Rule = ReminderRule;

/** PLAN.md §8.1: most recent instance <= now, or null. */
export function latestDue(r: Rule, now: number, i: ScheduleInput): number | null {
  switch (r.kind) {
    case 'feeding': {
      if (i.lastFeeding === null) return null;
      const at = i.lastFeeding + r.rule.after_min * MIN;
      return at <= now ? at : null;
    }
    case 'medication': {
      const { start_at, every_min, until } = r.rule;
      if (now < start_at) return null;
      const step = every_min * MIN;
      let at = start_at + Math.floor((now - start_at) / step) * step;
      if (until !== null && at > until) at = start_at + Math.floor((until - start_at) / step) * step;
      return at < start_at ? null : at;
    }
    case 'appointment':
    case 'vaccine': {
      // Only targets still in the future count (target > now).
      const due = (r.kind === 'appointment' ? i.appointments : i.vaccines).filter((a) => a > now).map((a) => a - r.rule.before_min * MIN).filter((d) => d <= now);
      return due.length ? Math.max(...due) : null;
    }
  }
}

/** First instance strictly after `now`, or null. */
export function nextDue(r: Rule, now: number, i: ScheduleInput): number | null {
  switch (r.kind) {
    case 'feeding': {
      if (i.lastFeeding === null) return null;
      const at = i.lastFeeding + r.rule.after_min * MIN;
      return at > now ? at : null;
    }
    case 'medication': {
      const { start_at, every_min, until } = r.rule;
      const step = every_min * MIN;
      const at = now < start_at ? start_at : start_at + (Math.floor((now - start_at) / step) + 1) * step;
      return until !== null && at > until ? null : at;
    }
    case 'appointment':
    case 'vaccine': {
      const due = (r.kind === 'appointment' ? i.appointments : i.vaccines).map((a) => a - r.rule.before_min * MIN).filter((d) => d > now);
      return due.length ? Math.min(...due) : null;
    }
  }
}
