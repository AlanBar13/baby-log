<script lang="ts">
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { lastHourSummary, withIntervals } from '../../lib/pregnancy/contractions';
  import { fmtDuration, fmtTime } from '../../lib/pregnancy/format';
  import { live, ticker } from '../../lib/ui/live.svelte';
  import ContractionButton from '../../lib/ui/ContractionButton.svelte';

  const list = live((r) => r.listEvents({ type: 'contraction' }), []);
  const clock = ticker();
  const rows = $derived(withIntervals(list.value));
  const sum = $derived(lastHourSummary(list.value, clock.now));
  const dash = t('common.none');
  const dur = (ms: number | null) => (ms === null ? dash : fmtDuration(ms));

  async function del(id: string) {
    if (confirm(t('common.confirm_delete'))) await (await getRepo()).deleteEvent(id);
  }
</script>

<h1>{t('ctr.title')}</h1>
<ContractionButton />

<section aria-label={t('ctr.summary')}>
  <h2>{t('ctr.summary')}</h2>
  <p>{t('ctr.count', { n: sum.count })}</p>
  <p>{t('ctr.avg_duration', { v: sum.avgDurationMs === null ? dash : fmtDuration(sum.avgDurationMs) })}</p>
  <p>{t('ctr.avg_interval', { v: sum.avgIntervalMs === null ? dash : fmtDuration(sum.avgIntervalMs) })}</p>
</section>

{#if rows.length === 0}
  <p>{t('ctr.empty')}</p>
{:else}
  <table>
    <thead><tr><th>{t('ctr.at')}</th><th>{t('ctr.duration')}</th><th>{t('ctr.interval')}</th><th></th></tr></thead>
    <tbody>
      {#each rows as r (r.event.id)}
        <tr>
          <td>{fmtTime(r.event.started_at)}</td>
          <td>{r.durationMs === null ? t('ctr.in_progress') : fmtDuration(r.durationMs)}</td>
          <td>{dur(r.intervalMs)}</td>
          <td><button onclick={() => del(r.event.id)}>{t('common.delete')}</button></td>
        </tr>
      {/each}
    </tbody>
  </table>
{/if}

<style>
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 0.25rem; border-bottom: 1px solid var(--surface); }
</style>
