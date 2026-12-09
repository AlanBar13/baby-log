<script lang="ts">
  import { t } from '../lib/i18n/es-MX';
  import { daysUntil } from '../lib/pregnancy/format';
  import { live, ticker } from '../lib/ui/live.svelte';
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

<h1>{heading}</h1>
<ContractionButton />
<ul class="links">
  <li><a href="/contracciones">{t('nav.contractions')}</a></li>
  <li><a href="/movimientos">{t('nav.movements')}</a></li>
  <li><a href="/citas">{t('nav.appointments')}</a></li>
</ul>

<style>
  .links { list-style: none; padding: 0; display: grid; gap: 0.5rem; }
  .links a { display: flex; align-items: center; padding: 0 1rem; background: var(--surface); color: var(--text); border-radius: 0.75rem; text-decoration: none; }
</style>
