<script lang="ts">
  import { t } from '../i18n/es-MX';

  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
</script>

{#if ios && !standalone}
  <section>
    <h2>{t('ios.title')}</h2>
    <p>{t('ios.intro')}</p>
    <ol>
      <li>{t('ios.step1')}</li>
      <li>{t('ios.step2')}</li>
      <li>{t('ios.step3')}</li>
      <li>{t('ios.step4')}</li>
    </ol>
  </section>
{/if}

<style>
  section { margin-top: 2rem; padding: 1rem; border-radius: 0.75rem; background: var(--surface); }
  h2, p { margin: 0 0 0.5rem; }
  li { margin-bottom: 0.25rem; }
</style>
