import type { Repo } from '../repo/repo';
import { ApiError, type Transport } from './transport';

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'error' | 'unauthorized' | 'clock_skew';
  lastSyncedAt: number | null;
  error?: string;
}

export interface Sync {
  start(): void;
  stop(): void;
  syncNow(): Promise<void>;
  status: { get(): SyncStatus; subscribe(fn: (s: SyncStatus) => void): () => void };
}

const BATCH = 500;
const DEBOUNCE_MS = 1000;

export function createSync(opts: { repo: Repo; transport: Transport; now?: () => number; intervalMs?: number }): Sync {
  const { repo, transport } = opts;
  const now = opts.now ?? Date.now;
  const intervalMs = opts.intervalMs ?? 30000;

  let status: SyncStatus = { state: 'idle', lastSyncedAt: null };
  const listeners = new Set<(s: SyncStatus) => void>();
  const setStatus = (s: Partial<SyncStatus> & Pick<SyncStatus, 'state'>) => {
    status = { lastSyncedAt: status.lastSyncedAt, ...s };
    for (const l of [...listeners]) l(status);
  };

  let running: Promise<void> | null = null;
  let again = false;
  let ctrl: AbortController | null = null; // non-null while started
  let timers: { debounce?: ReturnType<typeof setTimeout>; interval?: ReturnType<typeof setInterval> } = {};
  let cleanup: (() => void)[] = [];

  async function push(): Promise<boolean> {
    let skew = false;
    for (;;) {
      const batch = await repo.pendingChanges(BATCH);
      if (!batch.length) break;
      const res = await transport.push(batch);
      const rejected = new Set(res.rejected.map((r) => `${r.table}/${r.id}`));
      if (res.rejected.some((r) => r.reason === 'clock_skew')) skew = true;
      const ok = batch.filter((r) => !rejected.has(`${r.table}/${r.id}`));
      if (!ok.length) break; // nothing acked: avoid looping on rejected rows
      await repo.ackPushed(ok.map(({ table, id, hlc }) => ({ table, id, hlc })));
      if (batch.length < BATCH) break;
    }
    return skew;
  }

  async function pull(): Promise<void> {
    let { lastSeq } = await repo.getSyncState();
    for (;;) {
      const page = await transport.pull(lastSeq, BATCH);
      await repo.applyRemote(page.rows);
      const progressed = page.next > lastSeq;
      lastSeq = Math.max(lastSeq, page.next);
      await repo.setSyncState({ lastSeq });
      if (!page.hasMore || !progressed) break;
    }
  }

  async function cycle(): Promise<void> {
    if (!(await repo.getSyncState()).token) return; // no server configured
    setStatus({ state: 'syncing' });
    try {
      let skew: boolean;
      try {
        skew = await push();
        await pull();
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 409 && e.code === 'cursor_ahead')) throw e;
        // server restored from an older backup: re-upload everything, then full pull (once)
        await repo.requeueAll();
        await repo.setSyncState({ lastSeq: 0 });
        skew = await push();
        await pull();
      }
      setStatus({ state: skew ? 'clock_skew' : 'idle', lastSyncedAt: now() });
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.code === 'unauthorized') {
          again = false;
          stop();
          setStatus({ state: 'unauthorized', error: e.code });
        } else setStatus({ state: 'error', error: e.code });
      } else setStatus({ state: 'offline', error: e instanceof Error ? e.message : String(e) });
    }
  }

  function syncNow(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await cycle();
      } while (again);
      running = null; // no await between the check and this line
    })();
    return running;
  }

  const sleep = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, ms);
      signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
    });

  async function streamLoop(signal: AbortSignal): Promise<void> {
    let backoff = 1000;
    while (!signal.aborted) {
      try {
        if ((await repo.getSyncState()).token) {
          await transport.stream(() => { backoff = 1000; void syncNow(); }, signal);
        }
      } catch (e) {
        if (e instanceof ApiError && e.code === 'unauthorized') {
          stop();
          setStatus({ state: 'unauthorized', error: e.code });
          return;
        }
      }
      await sleep(backoff, signal);
      backoff = Math.min(backoff * 2, 30000);
    }
  }

  function stop(): void {
    ctrl?.abort();
    ctrl = null;
    clearTimeout(timers.debounce);
    clearInterval(timers.interval);
    timers = {};
    for (const c of cleanup) c();
    cleanup = [];
  }

  function start(): void {
    if (ctrl) return;
    ctrl = new AbortController();
    if (status.state === 'unauthorized') setStatus({ state: 'idle' });
    cleanup.push(
      repo.subscribe((_t, source) => {
        if (source !== 'local') return;
        clearTimeout(timers.debounce);
        timers.debounce = setTimeout(() => void syncNow(), DEBOUNCE_MS);
      })
    );
    if (typeof window !== 'undefined') {
      const onOnline = () => void syncNow();
      window.addEventListener('online', onOnline);
      cleanup.push(() => window.removeEventListener('online', onOnline));
    }
    timers.interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') void syncNow();
    }, intervalMs);
    void syncNow();
    void streamLoop(ctrl.signal);
  }

  return {
    start, stop, syncNow,
    status: {
      get: () => status,
      subscribe(fn) {
        listeners.add(fn);
        return () => void listeners.delete(fn);
      }
    }
  };
}
