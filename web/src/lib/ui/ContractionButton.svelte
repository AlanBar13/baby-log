<script lang="ts">
  import { t } from '../i18n/es-MX';
  import { getRepo } from '../repo';
  import { fmtDuration } from '../pregnancy/format';
  import { live, ticker } from './live.svelte';

  const open = live((r) => r.getOpenEvent('contraction'), null);
  const clock = ticker();

  async function toggle() {
    const repo = await getRepo();
    if (open.value) await repo.endEvent(open.value.id);
    else await repo.startEvent('contraction', {});
  }
</script>

<button class="big glass" class:on={!!open.value} onclick={toggle}>
  <span>{open.value ? t('ctr.stop') : t('ctr.start')}</span>
  <span class="clock" aria-live="polite" role="timer">{open.value ? fmtDuration(clock.now - open.value.started_at) : '00:00'}</span>
</button>

<style>
  .big { width: 100%; min-height: var(--big-button-h); padding: var(--space-4); border-radius: var(--radius-lg); color: var(--color-text);
    font-size: var(--text-xl); font-weight: var(--weight-bold); flex-direction: column; gap: var(--space-2); }
  .big.on { background: var(--color-accent-soft); color: var(--color-on-accent-soft);
    box-shadow: inset 0 0 0 2px var(--color-accent), var(--glass-shadow); }
  .clock { font-family: var(--font-num); font-size: var(--text-display); font-variant-numeric: tabular-nums; }
</style>
