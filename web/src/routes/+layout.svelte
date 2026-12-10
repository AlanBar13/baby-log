<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { t, type MessageKey } from '../lib/i18n/es-MX';
  import { getRepo } from '../lib/repo';
  import { live } from '../lib/ui/live.svelte';
  import { alerts, startReminderLoop } from '../lib/reminders/loop.svelte';
  import Onboarding from '../lib/ui/Onboarding.svelte';
  import { initSync, syncUi } from '../lib/ui/sync.svelte';

  let { children } = $props();

  const session = live((r) => r.getSession(), null);
  let persistent = $state(true);
  let failed = $state(false);
  let released = $state(false);

  onMount(async () => {
    window.addEventListener('babylog-db-released', () => (released = true));
    getRepo().then((r) => (persistent = r.persistent), () => (failed = true));
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({ immediate: true });
  });

  const hasSession = $derived(!!session.value);
  let syncReady = $state(false);
  $effect(() => {
    if (hasSession) void initSync().then(() => (syncReady = true));
  });
  // Without a server the app itself fires reminders (only while open); with a token the server pushes them.
  $effect(() => {
    if (!hasSession || !syncReady || syncUi.token) return;
    let stop = () => {};
    let dead = false;
    void getRepo().then((r) => { if (!dead) stop = startReminderLoop(r); });
    return () => { dead = true; stop(); };
  });
  async function forget() {
    await (await getRepo()).setSyncState({ token: null });
    await initSync();
  }

  const babyLinks: [string, MessageKey][] = [
    ['/', 'nav.home'], ['/hoy', 'nav.today'], ['/recordatorios', 'nav.reminders'], ['/ajustes', 'nav.settings']
  ];
  const pregLinks: [string, MessageKey][] = [
    ['/', 'nav.home'], ['/contracciones', 'nav.contractions'], ['/movimientos', 'nav.movements'],
    ['/citas', 'nav.appointments'], ['/ajustes', 'nav.settings']
  ];
  const links = $derived(session.value?.baby.birth_at != null ? babyLinks : pregLinks);
  const active = (href: string) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));
</script>

{#if released}
  <main>
    <p role="status">{t('db.released')}</p>
    <button onclick={() => location.reload()}>{t('db.use_here')}</button>
  </main>
{:else}
{#if !persistent}
  <div class="banner" role="alert">{t('banner.not_persistent')}</div>
{/if}

{#if failed}
  <main><p role="alert">{t('banner.not_persistent')}</p></main>
{:else if !session.ready}
  <main><p role="status">{t('common.loading')}</p></main>
{:else if !session.value && page.url.pathname === '/unirme'}
  {@render children()}
{:else if !session.value}
  <Onboarding done={session.refresh} />
{:else}
  {#if syncUi.token && syncUi.status.state === 'unauthorized'}
    <div class="banner" role="alert">
      {t('sync.banner.unauthorized')}
      <button onclick={forget}>{t('sync.banner.forget')}</button>
    </div>
  {:else if syncUi.token && syncUi.status.state === 'clock_skew'}
    <div class="banner" role="alert">{t('sync.banner.clock_skew')}</div>
  {/if}
  {#each alerts as a, i (a.id + i)}
    <div class="banner" role="alert">
      {a.text}
      <button onclick={() => alerts.splice(i, 1)}>{t('common.close')}</button>
    </div>
  {/each}
  <div class="page">{@render children()}</div>
  <nav aria-label={t('nav.label')}>
    {#each links as [href, key] (href)}
      <a {href} aria-current={active(href) ? 'page' : undefined}>{t(key)}</a>
    {/each}
  </nav>
{/if}
{/if}

<style>
  main, .page { max-width: 40rem; margin: 0 auto; padding: 1rem 1rem 6rem; }
  .banner button { display: block; margin-top: 0.5rem; font-size: 1rem; }
  .banner { position: sticky; top: 0; z-index: 10; background: var(--warn); color: #111; padding: 0.75rem 1rem; font-weight: 600; }
  nav { position: fixed; bottom: 0; left: 0; right: 0; display: flex; background: var(--surface); border-top: 1px solid var(--muted); }
  nav a { flex: 1; display: flex; align-items: center; justify-content: center; text-align: center; font-size: 0.75rem;
    color: var(--muted); text-decoration: none; min-height: 3.5rem; }
  nav a[aria-current='page'] { color: var(--accent); font-weight: 700; }
</style>
