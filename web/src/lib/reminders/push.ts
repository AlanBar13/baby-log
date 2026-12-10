import type { Transport } from '../sync/transport';

export type PushState = 'unsupported' | 'blocked' | 'active' | 'inactive';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const b64urlToBytes = (s: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export async function getPushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'active' : 'inactive';
}

/** Resolves false when the user did not grant permission. */
export async function enablePush(tr: Transport): Promise<boolean> {
  if ((await Notification.requestPermission()) !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready;
  const { key } = await tr.pushKey();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(key) });
  await tr.pushSubscribe(sub.toJSON());
  return true;
}

export async function disablePush(tr: Transport): Promise<void> {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!sub) return;
  await tr.pushUnsubscribe(sub.endpoint);
  await sub.unsubscribe();
}
