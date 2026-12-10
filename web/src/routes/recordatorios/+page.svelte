<script lang="ts">
  import type { Reminder } from '@babylog/schema';
  import { t } from '../../lib/i18n/es-MX';
  import { fmtDateTime } from '../../lib/pregnancy/format';
  import { loadSchedule } from '../../lib/reminders/loop.svelte';
  import { disablePush, enablePush, getPushState, type PushState } from '../../lib/reminders/push';
  import { nextDue } from '../../lib/reminders/schedule';
  import { getRepo } from '../../lib/repo';
  import { createHttpTransport } from '../../lib/sync';
  import IosInstallGuide from '../../lib/ui/IosInstallGuide.svelte';
  import { live, ticker } from '../../lib/ui/live.svelte';
  import { syncUi } from '../../lib/ui/sync.svelte';

  const data = live(loadSchedule, { reminders: [], input: { lastFeeding: null, appointments: [] } });
  const clock = ticker();
  const transport = createHttpTransport(location.origin, async () => (await (await getRepo()).getSyncState()).token);

  const localNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  let kind = $state<Reminder['kind']>('feeding');
  let hours = $state(3);
  let medName = $state('');
  let medEvery = $state(8);
  let medStart = $state(localNow());
  let medUntil = $state('');
  let before = $state(60);

  const desc = (r: Reminder) =>
    r.kind === 'feeding' ? t('rem.desc_feeding', { h: r.rule.after_min / 60 })
    : r.kind === 'medication' ? t('rem.desc_medication', { name: r.rule.name, h: r.rule.every_min / 60 })
    : t('rem.desc_appointment', { min: r.rule.before_min });
  const next = (r: Reminder) => {
    const n = nextDue(r, clock.now, data.value.input);
    return n === null ? t('rem.next_none') : t('rem.next', { when: fmtDateTime(n) });
  };

  let formErr = $state('');
  async function create(e: SubmitEvent) {
    e.preventDefault();
    formErr = '';
    if (kind === 'medication') {
      if (!medName.trim()) { formErr = t('rem.err_name'); return; }
      if (medUntil && new Date(medUntil).getTime() < new Date(medStart).getTime()) { formErr = t('rem.err_until'); return; }
    }
    const repo = await getRepo();
    if (kind === 'feeding') await repo.createReminder({ kind, rule: { after_min: Math.round(hours * 60) } });
    else if (kind === 'medication') {
      await repo.createReminder({
        kind,
        rule: {
          name: medName.trim(), every_min: Math.round(medEvery * 60), start_at: new Date(medStart).getTime(),
          until: medUntil ? new Date(medUntil).getTime() : null
        }
      });
      medName = medUntil = '';
      medStart = localNow();
    } else await repo.createReminder({ kind, rule: { before_min: Math.round(before) } });
  }
  const toggle = async (r: Reminder) => (await getRepo()).updateReminder(r.id, { enabled: !r.enabled });
  async function remove(r: Reminder) {
    if (confirm(t('rem.delete_confirm'))) await (await getRepo()).deleteReminder(r.id);
  }

  let push = $state<PushState>('inactive');
  let pushMsg = $state('');
  let pushBusy = $state(false);
  $effect(() => {
    if (syncUi.token) void getPushState().then((s) => (push = s), () => (push = 'unsupported'));
  });
  async function pushRun(f: () => Promise<void>) {
    pushBusy = true;
    pushMsg = '';
    try { await f(); if (push !== 'blocked') push = await getPushState(); } catch { pushMsg = t('rem.push.error'); }
    pushBusy = false;
  }
</script>

<h1>{t('rem.title')}</h1>
{#if !syncUi.token}<p class="hint">{t('rem.no_server')}</p>{/if}

<h2>{t('rem.list')}</h2>
{#if data.value.reminders.length === 0}
  <p>{t('rem.empty')}</p>
{:else}
  <ul class="list">
    {#each data.value.reminders as r (r.id)}
      <li>
        <div>
          <strong>{t(`rem.kind_${r.kind}`)}</strong><br />
          {desc(r)}<br />
          <small>{r.enabled ? next(r) : ''}</small>
        </div>
        <label class="check"><input type="checkbox" checked={r.enabled} onchange={() => toggle(r)} />{t('rem.enabled')}</label>
        <button type="button" aria-label={`${t('common.delete')}: ${t(`rem.kind_${r.kind}`)}`} onclick={() => remove(r)}>{t('common.delete')}</button>
      </li>
    {/each}
  </ul>
{/if}

<form onsubmit={create}>
  <h2>{t('rem.new')}</h2>
  <label>{t('rem.kind')}
    <select bind:value={kind}>
      <option value="feeding">{t('rem.kind_feeding')}</option>
      <option value="medication">{t('rem.kind_medication')}</option>
      <option value="appointment">{t('rem.kind_appointment')}</option>
    </select>
  </label>
  {#if kind === 'feeding'}
    <label>{t('rem.feeding_hours')} <input type="number" bind:value={hours} min="0.25" max="24" step="0.25" required /></label>
  {:else if kind === 'medication'}
    <label>{t('rem.med_name')} <input bind:value={medName} required /></label>
    <label>{t('rem.med_every')} <input type="number" bind:value={medEvery} min="0.25" step="0.25" required /></label>
    <label>{t('rem.med_start')} <input type="datetime-local" bind:value={medStart} required /></label>
    <label>{t('rem.med_until')} <input type="datetime-local" bind:value={medUntil} /></label>
  {:else}
    <label>{t('rem.apt_before')} <input type="number" bind:value={before} min="0" max="10080" step="1" required /></label>
  {/if}
  <p role="alert" class="msg">{formErr}</p>
  <button class="primary">{t('common.add')}</button>
</form>

{#if syncUi.token}
  <section>
    <h2>{t('rem.push.title')}</h2>
    <p role="status" aria-live="polite">{t(`rem.push.${push}`)}</p>
    {#if push === 'inactive'}
      <button class="primary" disabled={pushBusy} onclick={() => pushRun(async () => { if (!(await enablePush(transport))) push = 'blocked'; })}>{t('rem.push.enable')}</button>
    {:else if push === 'active'}
      <button disabled={pushBusy} onclick={() => pushRun(() => transport.pushTest())}>{t('rem.push.test')}</button>
      <button disabled={pushBusy} onclick={() => pushRun(() => disablePush(transport))}>{t('rem.push.disable')}</button>
    {/if}
    <p role="alert" class="msg">{pushMsg}</p>
  </section>
{/if}

<IosInstallGuide />

<style>
  .hint { color: var(--muted); }
  form, section { display: flex; flex-direction: column; gap: 0.75rem; margin-top: 2rem; }
  section :is(h2, p) { margin: 0; }
  label { display: flex; flex-direction: column; gap: 0.25rem; }
  input:not([type='checkbox']), select { min-height: var(--tap); font-size: 1rem; padding: 0 0.5rem; }
  button { min-height: var(--tap); border-radius: 0.75rem; border: 1px solid var(--muted); background: var(--surface);
    color: var(--text); font-size: 1rem; cursor: pointer; }
  .primary { background: var(--accent); color: #111; border: 0; font-weight: 600; }
  .list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }
  li { display: flex; align-items: center; gap: 0.75rem; padding: 0.5rem 1rem; background: var(--surface); border-radius: 0.75rem; }
  li > div { flex: 1; }
  .check { flex-direction: row; align-items: center; min-height: var(--tap); }
  .check input { width: 1.5rem; height: 1.5rem; }
  li button { padding: 0 1rem; }
  .msg { color: var(--warn); font-weight: 600; }
</style>
