const time = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateTime = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });

export const fmtTime = (ms: number) => time.format(ms);
export const fmtDateTime = (ms: number) => dateTime.format(ms);

/** mm:ss (minutes may exceed 59). */
export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Calendar days from today to a 'YYYY-MM-DD' date (negative = past). Pure date arithmetic. */
export function daysUntil(date: string, now: number): number {
  const [y, m, d] = date.split('-').map(Number);
  const n = new Date(now);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / 86_400_000);
}

/** Value for <input type="datetime-local"> (local time). */
export function toLocalInput(ms: number): string {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}
