<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { t, type MessageKey } from '../lib/i18n/es-MX';
  import { getRepo } from '../lib/repo';
  import { live } from '../lib/ui/live.svelte';
  import Onboarding from '../lib/ui/Onboarding.svelte';

  let { children } = $props();

  const session = live((r) => r.getSession(), null);
  let persistent = $state(true);
  let failed = $state(false);

  onMount(async () => {
    getRepo().then((r) => (persistent = r.persistent), () => (failed = true));
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({ immediate: true });
  });

  const links: [string, MessageKey][] = [
    ['/', 'nav.home'], ['/contracciones', 'nav.contractions'], ['/movimientos', 'nav.movements'],
    ['/citas', 'nav.appointments'], ['/ajustes', 'nav.settings']
  ];
  const active = (href: string) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));
</script>

{#if !persistent}
  <div class="banner" role="alert">{t('banner.not_persistent')}</div>
{/if}

{#if failed}
  <main><p role="alert">{t('banner.not_persistent')}</p></main>
{:else if !session.ready}
  <main><p role="status">{t('common.loading')}</p></main>
{:else if !session.value}
  <Onboarding done={session.refresh} />
{:else if session.value.baby.birth_at !== null}
  <main><p>{t('baby.placeholder')}</p></main>
{:else}
  <div class="page">{@render children()}</div>
  <nav aria-label={t('nav.label')}>
    {#each links as [href, key] (href)}
      <a {href} aria-current={active(href) ? 'page' : undefined}>{t(key)}</a>
    {/each}
  </nav>
{/if}

<style>
  main, .page { max-width: 40rem; margin: 0 auto; padding: 1rem 1rem 6rem; }
  .banner { position: sticky; top: 0; z-index: 10; background: var(--warn); color: #111; padding: 0.75rem 1rem; font-weight: 600; }
  nav { position: fixed; bottom: 0; left: 0; right: 0; display: flex; background: var(--surface); border-top: 1px solid var(--muted); }
  nav a { flex: 1; display: flex; align-items: center; justify-content: center; text-align: center; font-size: 0.75rem;
    color: var(--muted); text-decoration: none; min-height: 3.5rem; }
  nav a[aria-current='page'] { color: var(--accent); font-weight: 700; }
</style>
