import type { WireRow } from './wire';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`api ${status}: ${code}`);
    this.name = 'ApiError';
  }
}

export interface Device { device_id: string; name: string; created_at: number; last_seen_at: number | null; revoked: boolean; current: boolean }
export interface PushResult { accepted: number; rejected: { table: string; id: string; reason: string }[] }
export interface PullResult { rows: WireRow[]; next: number; hasMore: boolean }

/** PLAN.md §5.1 endpoints. Implemented by the HTTP client and by the in-memory fake server (tests). */
export interface Transport {
  createHousehold(i: { household_id: string; device_id: string; device_name: string; setupToken?: string }): Promise<{ token: string }>;
  invite(): Promise<{ code: string; expires_at: number }>;
  redeem(i: { code: string; device_id: string; device_name: string }): Promise<{ token: string; household_id: string }>;
  listDevices(): Promise<{ devices: Device[] }>;
  revoke(deviceId: string): Promise<void>;
  push(changes: WireRow[]): Promise<PushResult>;
  pull(since: number, limit: number): Promise<PullResult>;
  /** Resolves when the stream ends or is aborted; rejects on errors. */
  stream(onSeq: (seq: number) => void, signal: AbortSignal): Promise<void>;
  /** PLAN.md §8.1 Web Push endpoints. */
  pushKey(): Promise<{ key: string }>;
  pushSubscribe(sub: PushSubscriptionJSON): Promise<void>;
  pushUnsubscribe(endpoint: string): Promise<void>;
  pushTest(): Promise<void>;
}

export function createHttpTransport(baseUrl: string, getToken: () => Promise<string | null>): Transport {
  async function call(method: string, path: string, opts: { body?: unknown; auth?: boolean; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<Response> {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.auth !== false) {
      const token = await getToken();
      if (!token) throw new ApiError(401, 'unauthorized');
      headers.Authorization = `Bearer ${token}`;
    }
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(baseUrl + path, {
      method, headers, signal: opts.signal, body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
    });
    if (!res.ok) {
      const code = res.status === 401 ? 'unauthorized' : ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'unknown';
      throw new ApiError(res.status, code);
    }
    return res;
  }
  const json = async <T>(res: Response) => (await res.json()) as T;

  return {
    async createHousehold({ setupToken, ...body }) {
      const headers = setupToken ? { 'X-Setup-Token': setupToken } : undefined;
      return json(await call('POST', '/api/pair/household', { body, auth: false, headers }));
    },
    async invite() { return json(await call('POST', '/api/pair/invite')); },
    async redeem(body) { return json(await call('POST', '/api/pair/redeem', { body, auth: false })); },
    async listDevices() { return json(await call('GET', '/api/pair/devices')); },
    async revoke(id) { await call('POST', `/api/pair/devices/${encodeURIComponent(id)}/revoke`); },
    async push(changes) { return json(await call('POST', '/api/sync/push', { body: { changes } })); },
    async pull(since, limit) { return json(await call('GET', `/api/sync/pull?since=${since}&limit=${limit}`)); },
    async pushKey() { return json(await call('GET', '/api/push/key', { auth: false })); },
    async pushSubscribe(sub) { await call('POST', '/api/push/subscribe', { body: sub }); },
    async pushUnsubscribe(endpoint) { await call('POST', '/api/push/unsubscribe', { body: { endpoint } }); },
    async pushTest() { await call('POST', '/api/push/test'); },
    async stream(onSeq, signal) {
      const res = await call('GET', '/api/sync/stream', { signal, headers: { Accept: 'text/event-stream' } }).catch((e) => {
        if (signal.aborted) return null;
        throw e;
      });
      if (!res?.body) return;
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          buf += dec.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).replace(/\r$/, '');
            buf = buf.slice(nl + 1);
            if (!line.startsWith('data:')) continue;
            try {
              const seq = (JSON.parse(line.slice(5)) as { seq?: unknown }).seq;
              if (typeof seq === 'number') onSeq(seq);
            } catch { /* ignore malformed frame */ }
          }
        }
      } catch (e) {
        if (signal.aborted) return;
        throw e;
      }
    }
  };
}
