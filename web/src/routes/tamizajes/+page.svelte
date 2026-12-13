<script lang="ts">
  import { SCREENING_KINDS, type Screening } from '@babylog/schema';
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { fmtDateTime, toLocalInput } from '../../lib/pregnancy/format';
  import Sheet from '../../lib/ui/Sheet.svelte';
  import { live } from '../../lib/ui/live.svelte';

  const RESULTS = ['pendiente', 'normal', 'repetir', 'referido'] as const;
  const list = live((r) => r.listScreenings(), [] as Screening[]);
  const byKind = $derived(new Map(list.value.map((s) => [s.kind, s])));

  let kind = $state<Screening['kind'] | null>(null);
  let result = $state<Screening['result']>('pendiente');
  let doneAt = $state('');
  let note = $state('');
  function open(k: Screening['kind']) {
    const s = byKind.get(k);
    result = s?.result ?? 'pendiente';
    doneAt = s?.done_at != null ? toLocalInput(s.done_at) : '';
    note = s?.note ?? '';
    err = '';
    kind = k;
  }
  let err = $state('');
  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (!kind) return;
    try {
      await (await getRepo()).saveScreening({ kind, result, done_at: doneAt ? new Date(doneAt).getTime() : null, note: note.trim() || null });
      kind = null;
    } catch { err = t('common.error'); }
  }
</script>

<a href="/salud">{t('health.back')}</a>
<h1>{t('scr.title')}</h1>
<ul class="list">
  {#each SCREENING_KINDS as k (k)}
    {@const s = byKind.get(k)}
    <li><button class="glass card" onclick={() => open(k)}>
      <strong>{t(`scr.${k}`)}</strong><br />
      {#if s && s.result !== 'pendiente'}
        {t(`scr.result_${s.result}`)}{s.done_at !== null ? ` · ${fmtDateTime(s.done_at)}` : ''}
      {:else}
        {t('scr.pending')}
      {/if}
    </button></li>
  {/each}
</ul>

<Sheet bind:open={() => kind !== null, (v) => { if (!v) kind = null; }} title={kind ? `${t('scr.edit')}: ${t(`scr.${kind}`)}` : t('scr.edit')}>
  <form onsubmit={save}>
    {#if err}<p role="alert">{err}</p>{/if}
    <label>{t('scr.result')}
      <select bind:value={result}>{#each RESULTS as r (r)}<option value={r}>{t(`scr.result_${r}`)}</option>{/each}</select>
    </label>
    <label>{t('scr.done_at')} <input type="datetime-local" bind:value={doneAt} /></label>
    <label>{t('scr.note')} <textarea bind:value={note} maxlength="500"></textarea></label>
    <button class="primary">{t('common.save')}</button>
  </form>
</Sheet>

<style>
  .list { list-style: none; padding: 0; display: grid; gap: var(--space-2); }
  .list button { width: 100%; text-align: left; min-height: var(--tap-min); color: var(--color-text); font: inherit; }
</style>
