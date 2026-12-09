<script lang="ts">
  import { t } from '../../lib/i18n/es-MX';
  import { live } from '../../lib/ui/live.svelte';

  const session = live((r) => r.getSession(), null);
  const persistent = live((r) => Promise.resolve(r.persistent), true);
</script>

<h1>{t('set.title')}</h1>
<p class="disclaimer">{t('disclaimer')}</p>
{#if session.value}
  <dl>
    <dt>{t('set.household')}</dt><dd>{session.value.household.name}</dd>
    <dt>{t('set.member')}</dt><dd>{session.value.member.display_name}</dd>
    <dt>{t('set.storage')}</dt><dd>{persistent.value ? t('set.persistent') : t('set.not_persistent')}</dd>
  </dl>
{/if}

<style>
  .disclaimer { color: var(--muted); }
  dt { color: var(--muted); margin-top: 0.75rem; }
  dd { margin: 0; font-size: 1.1rem; }
</style>
