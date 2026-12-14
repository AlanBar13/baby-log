<script lang="ts">
  import { t, type MessageKey } from '../../lib/i18n/es-MX';

  const links: [string, MessageKey][] = [
    ['/crecimiento', 'health.growth'], ['/vacunas', 'health.vaccines'], ['/tamizajes', 'health.screenings'], ['/citas', 'health.appointments']
  ];
</script>

<h1>{t('health.title')}</h1>
<ul class="list">
  {#each links as [href, key] (href)}
    <li><a class="glass card" {href}>{t(key)}</a></li>
  {/each}
</ul>
<p class="muted">{t('disclaimer')}</p>

<style>
  .list { list-style: none; padding: 0; display: grid; gap: var(--space-2); }
  .list a { display: flex; align-items: center; min-height: var(--tap-min); color: var(--color-text); text-decoration: none; font-size: var(--text-lg); }
</style>
