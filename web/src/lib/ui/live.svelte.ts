import { getRepo } from '../repo';
import type { Repo } from '../repo';

/** Re-runs `query` on mount and whenever the repo notifies a write. Call during component init. */
export function live<T>(query: (repo: Repo) => Promise<T>, initial: T) {
  const s = $state({ value: initial, ready: false, refresh: () => {} });
  $effect(() => {
    let dead = false;
    let off = () => {};
    let seq = 0;
    const run = (repo: Repo) => {
      const mine = ++seq;
      return query(repo).then((v) => {
        if (!dead && mine === seq) { s.value = v; s.ready = true; }
      });
    };
    void getRepo().then((repo) => {
      if (dead) return;
      s.refresh = () => void run(repo);
      void run(repo);
      off = repo.subscribe(() => void run(repo));
    });
    return () => { dead = true; off(); };
  });
  return s;
}

/** Wall clock in ms, ticking every second while the component is mounted. */
export function ticker() {
  const s = $state({ now: Date.now() });
  $effect(() => {
    const id = setInterval(() => (s.now = Date.now()), 1000);
    return () => clearInterval(id);
  });
  return s;
}
