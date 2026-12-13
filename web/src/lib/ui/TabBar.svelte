<script lang="ts">
  import { page } from '$app/state';
  import Icon, { type IconName } from './Icon.svelte';

  let { items, label }: { items: { href: string; label: string; icon: IconName; also?: string[] }[]; label: string } = $props();
  const isActive = (href: string, also: string[] = []) =>
    href === '/' ? page.url.pathname === '/' : [href, ...also].some((h) => page.url.pathname.startsWith(h));
</script>

<nav class="glass bar" aria-label={label}>
  {#each items as it (it.href)}
    <a href={it.href} class:active={isActive(it.href, it.also)} aria-current={isActive(it.href, it.also) ? 'page' : undefined}>
      <Icon name={it.icon} />
      <span>{it.label}</span>
    </a>
  {/each}
</nav>

<style>
  .bar { display: flex; border-radius: 0; padding-bottom: env(safe-area-inset-bottom); }
  a {
    position: relative; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-start;
    gap: 2px; padding-top: var(--space-2); text-align: center; line-height: 1.2; min-height: var(--tabbar-h); color: var(--color-text-muted); text-decoration: none; font-size: var(--text-xs);
  }
  /* 5 tabs on 360px: long labels truncate visually; the full text stays the accessible name */
  a { min-width: 0; padding-inline: 2px; }
  span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  a.active { color: var(--color-accent); font-weight: var(--weight-bold); }
  a.active::before {
    content: ''; position: absolute; top: 0; left: 25%; right: 25%; height: 3px;
    border-radius: 0 0 3px 3px; background: var(--color-accent);
  }
  a:focus-visible { outline: 3px solid var(--color-focus); outline-offset: -3px; }
</style>
