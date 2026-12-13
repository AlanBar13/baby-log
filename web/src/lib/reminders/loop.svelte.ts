import type { Reminder } from '@babylog/schema';
import { t, type MessageKey } from '../i18n/es-MX';
import type { Repo } from '../repo';
import { latestDue, type ScheduleInput } from './schedule';

export const notifyText = (kind: Reminder['kind'] | 'test') => t(`rem.notify.${kind}` as MessageKey);

/** Reminders plus the inputs the schedule needs. */
export async function loadSchedule(repo: Repo): Promise<{ reminders: Reminder[]; input: ScheduleInput }> {
  const [reminders, feedings, apts, session, catalog, doses] = await Promise.all([
    repo.listReminders(), repo.listEvents({ type: 'feeding', limit: 1 }), repo.listAppointments(),
    repo.getSession(), repo.listCatalog(), repo.listDoses()
  ]);
  const birth = session?.baby.birth_at ?? null;
  const applied = new Set(doses.map((d) => d.catalog_id));
  const vaccines = birth === null ? [] : catalog.flatMap((c) => (c.recommended_age_days === null || applied.has(c.id) ? [] : [birth + c.recommended_age_days * 86_400_000]));
  return { reminders, input: { lastFeeding: feedings[0]?.started_at ?? null, appointments: apts.map((a) => a.scheduled_at), vaccines } };
}

/** PLAN.md §8.1: fires each enabled reminder whose latestDue > last_fired, then records it. */
const MAX_LATE = 15 * 60_000;

export async function checkReminders(repo: Repo, now: number, fire: (r: Reminder) => void): Promise<void> {
  const [{ reminders, input }, fired] = await Promise.all([loadSchedule(repo), repo.getLastFired()]);
  for (const r of reminders) {
    if (!r.enabled) continue;
    const due = latestDue(r, now, input);
    if (due === null || due <= (fired[r.id] ?? 0) || now - due > MAX_LATE) continue;
    await repo.setLastFired(r.id, due);
    fire(r);
  }
}

export const alerts = $state<{ id: string; text: string }[]>([]);

async function show(r: Reminder) {
  const text = notifyText(r.kind);
  if ('Notification' in globalThis && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(t('app.title'), { body: text, tag: r.id });
      return;
    } catch { /* fall back to the in-app banner */ }
  }
  alerts.push({ id: r.id, text });
  if (alerts.length > 3) alerts.splice(0, alerts.length - 3);
}

/** In-app loop (no server): every 30 s while the app is open. Returns a stop function. */
export function startReminderLoop(repo: Repo): () => void {
  const run = () => checkReminders(repo, Date.now(), (r) => void show(r));
  // One tab at a time, so two open tabs never fire the same instance twice.
  const tick = () => void (navigator.locks ? navigator.locks.request('babylog-reminders', run) : run()).catch((e) => console.error('reminders', e));
  tick();
  const id = setInterval(tick, 30_000);
  return () => clearInterval(id);
}
