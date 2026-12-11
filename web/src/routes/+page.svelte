<script lang="ts">
  import { t } from '../lib/i18n/es-MX';
  import { daysUntil } from '../lib/pregnancy/format';
  import { live, ticker } from '../lib/ui/live.svelte';
  import { goto } from '$app/navigation';
  import BabyHome from '../lib/ui/BabyHome.svelte';
  import ContractionButton from '../lib/ui/ContractionButton.svelte';
  import Icon from '../lib/ui/Icon.svelte';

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
  <h1 class="heading">{heading}</h1>
  <ContractionButton />
  <ul class="links">
    <li><a class="glass card" href="/contracciones"><Icon name="list" />{t('nav.contractions')}</a></li>
    <li><a class="glass card" href="/movimientos"><Icon name="footprints" />{t('nav.movements')}</a></li>
    <li><a class="glass card" href="/citas"><Icon name="calendar" />{t('nav.appointments')}</a></li>
  </ul>
  <button class="born" onclick={() => goto('/nacimiento')}>{t('birth.cta')}</button>
{/if}

<style>
  .heading { font-size: var(--text-display); font-weight: var(--weight-bold); line-height: 1.15; text-align: center; margin: var(--space-4) 0; }
  .born { display: flex; margin: var(--space-5) auto 0; padding: 0 var(--space-5); border: 0; background: var(--color-celebrate); color: var(--color-text); font-size: var(--text-lg); font-weight: var(--weight-bold); }
  .links { list-style: none; padding: 0; display: grid; gap: var(--space-3); margin: var(--space-4) 0 0; }
  .links a { display: flex; align-items: center; gap: var(--space-3); min-height: var(--tap-min); color: var(--color-text); text-decoration: none; font-weight: var(--weight-medium); }
</style>
