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

<button class="big" class:on={!!open.value} onclick={toggle}>
  <span>{open.value ? t('ctr.stop') : t('ctr.start')}</span>
  <span class="clock" aria-live="polite" role="timer">{open.value ? fmtDuration(clock.now - open.value.started_at) : '00:00'}</span>
</button>

<style>
  .big { width: 100%; min-height: 9rem; border: 0; border-radius: 1rem; background: var(--surface); color: var(--text);
    font-size: 1.4rem; font-weight: 600; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.5rem;
    outline: 3px solid var(--accent); }
  .big.on { background: var(--accent); color: #111; }
  .clock { font-size: 2.5rem; font-variant-numeric: tabular-nums; }
</style>
