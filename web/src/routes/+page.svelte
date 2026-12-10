<script lang="ts">
  import { t } from '../lib/i18n/es-MX';
  import { daysUntil } from '../lib/pregnancy/format';
  import { live, ticker } from '../lib/ui/live.svelte';
  import { goto } from '$app/navigation';
  import BabyHome from '../lib/ui/BabyHome.svelte';
  import ContractionButton from '../lib/ui/ContractionButton.svelte';

  const session = live((r) => r.getSession(), null);
  const clock = ticker();

  const heading = $derived.by(() => {
    const due = session.value?.baby.due_date;
    if (!due) return t('home.no_due');
    const n = daysUntil(due, clock.now);
    if (n > 1) return t('home.days_left', { n });
    if (n === 1) return t('home.day_left');
    return n === 0 ? t('home.due_today') : t('home.due_passed', { n: -n });
  });
</script>

{#if !session.ready}
  <p role="status">{t('common.loading')}</p>
{:else if session.value?.baby.birth_at != null}
  <BabyHome />
{:else}
  <h1>{heading}</h1>
  <ContractionButton />
  <ul class="links">
    <li><a href="/contracciones">{t('nav.contractions')}</a></li>
    <li><a href="/movimientos">{t('nav.movements')}</a></li>
    <li><a href="/citas">{t('nav.appointments')}</a></li>
  </ul>
  <button class="born" onclick={() => goto('/nacimiento')}>{t('birth.cta')}</button>
{/if}

<style>
  .born { width: 100%; min-height: 4rem; border: 0; border-radius: 1rem; background: var(--accent); color: #111; font-size: 1.3rem; font-weight: 700; }
  .links { list-style: none; padding: 0; display: grid; gap: 0.5rem; }
  .links a { display: flex; align-items: center; padding: 0 1rem; background: var(--surface); color: var(--text); border-radius: 0.75rem; text-decoration: none; }
</style>
