<script lang="ts">
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { t } from '../../../lib/i18n/es-MX';
  import { getRepo } from '../../../lib/repo';
  import { fmtDateTime } from '../../../lib/pregnancy/format';
  import { live } from '../../../lib/ui/live.svelte';
  import { uuidv7 } from '@babylog/schema';

  const id = $derived(page.params.id ?? '');
  const apts = live((r) => r.listAppointments(), []);
  const apt = $derived(apts.value.find((a) => a.id === id));

  let q = $state('');
  let summary = $state<string | null>(null); // null = untouched, show stored value

  async function addQ(e: SubmitEvent) {
    e.preventDefault();
    if (!apt || !q.trim()) return;
    const repo = await getRepo();
    await repo.updateAppointment(apt.id, { questions: [...apt.questions, { id: uuidv7(), text: q.trim(), answered: false }] });
    q = '';
  }
  async function toggle(qid: string) {
    if (!apt) return;
    await (await getRepo()).updateAppointment(apt.id, {
      questions: apt.questions.map((x) => (x.id === qid ? { ...x, answered: !x.answered } : x))
    });
  }
  async function saveSummary() {
    if (!apt || summary === null) return;
    await (await getRepo()).updateAppointment(apt.id, { summary: summary.trim() || null });
    summary = null;
  }
  async function del() {
    if (!apt || !confirm(t('common.confirm_delete'))) return;
    await (await getRepo()).deleteAppointment(apt.id);
    await goto('/citas');
  }
</script>

<a href="/citas">{t('apt.back')}</a>
{#if !apts.ready}
  <p role="status">{t('common.loading')}</p>
{:else if !apt}
  <p>{t('apt.not_found')}</p>
{:else}
  <h1>{fmtDateTime(apt.scheduled_at)}</h1>
  <p>{apt.doctor ?? ''} {apt.location ? `· ${apt.location}` : ''}</p>

  <h2>{t('apt.questions')}</h2>
  <ul>
    {#each apt.questions as x (x.id)}
      <li><label class="chk"><input type="checkbox" checked={x.answered} onchange={() => toggle(x.id)} /> <span class:done={x.answered}>{x.text}</span></label></li>
    {/each}
  </ul>
  <form onsubmit={addQ}>
    <label>{t('apt.question_new')} <input bind:value={q} /></label>
    <button>{t('common.add')}</button>
  </form>

  <h2>{t('apt.summary')}</h2>
  <label>{t('apt.summary')} <textarea rows="5" value={summary ?? apt.summary ?? ''} oninput={(e) => (summary = e.currentTarget.value)}></textarea></label>
  <button onclick={saveSummary} disabled={summary === null}>{t('common.save')}</button>

  <hr />
  <button class="danger" onclick={del}>{t('common.delete')}</button>
{/if}

<style>
  ul { list-style: none; padding: 0; }
  .chk { display: flex; align-items: center; gap: 0.5rem; min-height: var(--tap); }
  .chk input { width: 1.5rem; height: 1.5rem; }
  .done { text-decoration: line-through; color: var(--muted); }
  label { display: flex; flex-direction: column; gap: 0.25rem; }
  .chk { flex-direction: row; }
  input:not([type='checkbox']), textarea { min-height: var(--tap); font-size: 1rem; padding: 0.5rem; }
  .danger { background: var(--warn); color: #111; border: 0; border-radius: 0.5rem; }
</style>
