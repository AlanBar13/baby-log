<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { t, type MessageKey } from '../lib/i18n/es-MX';
  import { getRepo } from '../lib/repo';
  import { live } from '../lib/ui/live.svelte';
  import { alerts, startReminderLoop } from '../lib/reminders/loop.svelte';
  import TabBar from '../lib/ui/TabBar.svelte';
  import type { IconName } from '../lib/ui/Icon.svelte';
  import Onboarding from '../lib/ui/Onboarding.svelte';
  import { initSync, syncUi } from '../lib/ui/sync.svelte';

  let { children } = $props();

  const session = live((r) => r.getSession(), null);
  let persistent = $state(true);
  let failed = $state(false);

  onMount(async () => {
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
    ['/', 'nav.home'], ['/hoy', 'nav.today'], ['/salud', 'nav.health'], ['/recordatorios', 'nav.reminders'], ['/ajustes', 'nav.settings']
  ];
  const pregLinks: [string, MessageKey][] = [
    ['/', 'nav.home'], ['/contracciones', 'nav.contractions'], ['/movimientos', 'nav.movements'],
    ['/citas', 'nav.appointments'], ['/ajustes', 'nav.settings']
  ];
  const links = $derived(session.value?.baby.birth_at != null ? babyLinks : pregLinks);
  const ICONS: Record<string, IconName> = {
    '/': 'home', '/hoy': 'list', '/recordatorios': 'bell', '/salud': 'heart-pulse', '/ajustes': 'gear',
    '/contracciones': 'timer', '/movimientos': 'footprints', '/citas': 'calendar'
  };
</script>

{#if !persistent}
  <div class="banner" role="alert">{t('banner.not_persistent')}</div>
{/if}

{#if import.meta.env.DEV && page.url.pathname.startsWith('/dev/')}
  {@render children()}
{:else if failed}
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
  <div class="tabs"><TabBar label={t('nav.label')} items={links.map(([href, key]) => ({ href, label: t(key), icon: ICONS[href], also: href === '/salud' ? ['/crecimiento', '/vacunas', '/tamizajes', '/citas'] : undefined }))} /></div>
{/if}

<style>
  main, .page { max-width: 40rem; margin: 0 auto; padding: var(--space-4) var(--space-4) calc(var(--tabbar-h) + env(safe-area-inset-bottom) + var(--space-6)); }
  .banner { position: sticky; top: var(--space-2); z-index: 10; margin: var(--space-2); padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-md); background: var(--color-danger-soft); color: var(--color-danger); font-weight: var(--weight-bold); }
  .banner button { display: flex; margin-top: var(--space-2); }
  .tabs { position: fixed; left: 0; right: 0; bottom: 0; z-index: 30; }
</style>
