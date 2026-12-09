<script lang="ts">
  import { t } from '../lib/i18n/es-MX';

  let online = $state(navigator.onLine);
</script>

<svelte:window ononline={() => (online = true)} onoffline={() => (online = false)} />

<main>
  <h1>{t('app.title')}</h1>
  <p>{t('home.offline_info')}</p>
  <p class="status" class:off={!online} role="status">{online ? t('conn.online') : t('conn.offline')}</p>
  <p class="disclaimer">{t('disclaimer')}</p>
</main>

<style>
  main { max-width: 40rem; margin: 0 auto; padding: 1.5rem 1rem; }
  .status { color: var(--ok); }
  .status.off { color: var(--warn); }
  .disclaimer { color: var(--muted); font-size: 0.9rem; }
</style>
