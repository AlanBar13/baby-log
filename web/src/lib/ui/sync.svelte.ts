import { getRepo } from '../repo';
import { getSync, type SyncStatus } from '../sync';
import { t } from '../i18n/es-MX';

/** App-wide reactive view of the sync engine and whether this device has a token. */
export const syncUi = $state<{ token: string | null; status: SyncStatus }>({ token: null, status: { state: 'idle', lastSyncedAt: null } });

let subscribed = false;

/** Re-reads the token and (re)starts the engine when connected. Call once a session exists. */
export async function initSync(): Promise<void> {
  const [repo, sync] = await Promise.all([getRepo(), getSync()]);
  if (!subscribed) {
    subscribed = true;
    syncUi.status = sync.status.get();
    sync.status.subscribe((s) => (syncUi.status = s));
  }
  syncUi.token = (await repo.getSyncState()).token;
  if (syncUi.token) sync.start();
  else sync.stop();
}

export function ago(ms: number | null, now: number): string {
  if (ms === null) return t('sync.never_seen');
  const m = Math.max(0, Math.floor((now - ms) / 60000));
  if (m < 1) return t('sync.ago_now');
  if (m < 60) return t('sync.ago_min', { n: m });
  if (m < 1440) return t('sync.ago_h', { n: Math.floor(m / 60) });
  return t('sync.ago_d', { n: Math.floor(m / 1440) });
}
