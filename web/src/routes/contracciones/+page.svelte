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

<section class="glass card" aria-label={t('ctr.summary')}>
  <h2>{t('ctr.summary')}</h2>
  <p>{t('ctr.count', { n: sum.count })}</p>
  <p>{t('ctr.avg_duration', { v: sum.avgDurationMs === null ? dash : fmtDuration(sum.avgDurationMs) })}</p>
  <p>{t('ctr.avg_interval', { v: sum.avgIntervalMs === null ? dash : fmtDuration(sum.avgIntervalMs) })}</p>
</section>

{#if rows.length === 0}
  <p class="muted">{t('ctr.empty')}</p>
{:else}
  <div class="glass card tbl"><table>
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
  </table></div>
{/if}

<style>
  .card { margin-top: var(--space-4); }
  .tbl { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: var(--space-2) var(--space-1); border-bottom: 1px solid var(--glass-border); }
  tr:last-child td { border-bottom: 0; }
  section h2 { margin-top: 0; }
  section p { margin: var(--space-1) 0; }
</style>
