<script lang="ts">
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { fmtDateTime, fmtDuration } from '../../lib/pregnancy/format';
  import { live, ticker } from '../../lib/ui/live.svelte';

  const open = live((r) => r.getOpenEvent('fetal_movement_session'), null);
  const all = live((r) => r.listEvents({ type: 'fetal_movement_session' }), []);
  const clock = ticker();
  const past = $derived(all.value.filter((e) => e.ended_at !== null));
  const count = $derived(open.value && open.value.type === 'fetal_movement_session' ? open.value.data.count : 0);

  const start = async () => void (await (await getRepo()).startEvent('fetal_movement_session', { count: 0 }));
  const plus = async () => {
    if (open.value) await (await getRepo()).updateEvent(open.value.id, { data: { count: count + 1 } });
  };
  const finish = async () => {
    if (open.value) await (await getRepo()).endEvent(open.value.id);
  };
  async function del(id: string) {
    if (confirm(t('common.confirm_delete'))) await (await getRepo()).deleteEvent(id);
  }
</script>

<h1>{t('mov.title')}</h1>

{#if open.value}
  <p class="clock" aria-live="polite" role="timer">{fmtDuration(clock.now - open.value.started_at)}</p>
  <p class="count" aria-live="polite">{t('mov.count', { n: count })}</p>
  <button class="huge glass" onclick={plus}>{t('mov.plus')}</button>
  <button class="finish" onclick={finish}>{t('mov.finish')}</button>
{:else}
  <button class="huge glass" onclick={start}>{t('mov.start')}</button>
{/if}

<h2>{t('mov.past')}</h2>
{#if past.length === 0}
  <p>{t('mov.empty')}</p>
{:else}
  <ul class="glass card">
    {#each past as e (e.id)}
      <li>
        <span>{fmtDateTime(e.started_at)}<br />{e.type === 'fetal_movement_session' ? t('mov.row', { n: e.data.count, d: fmtDuration((e.ended_at ?? e.started_at) - e.started_at) }) : ''}</span>
        <button onclick={() => del(e.id)}>{t('common.delete')}</button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .huge { width: 100%; min-height: 10rem; font-size: var(--text-xl); font-weight: var(--weight-bold); border-radius: var(--radius-lg);
    background: var(--color-accent-soft); color: var(--color-on-accent-soft); box-shadow: inset 0 0 0 2px var(--color-accent), var(--glass-shadow); }
  .finish { width: 100%; margin-top: var(--space-3); }
  .clock, .count { font-family: var(--font-num); font-size: var(--text-xl); text-align: center; margin: var(--space-1); font-variant-numeric: tabular-nums; }
  ul { list-style: none; margin: 0; }
  li { display: flex; justify-content: space-between; align-items: center; gap: var(--space-4); padding: var(--space-2) 0; border-bottom: 1px solid var(--glass-border); font-variant-numeric: tabular-nums; }
  li:last-child { border-bottom: 0; }
</style>
