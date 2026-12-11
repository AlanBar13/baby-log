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
  <p class="muted">{apt.doctor ?? ''} {apt.location ? `· ${apt.location}` : ''}</p>

  <section class="glass card">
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
  </section>

  <section class="glass card">
  <h2>{t('apt.summary')}</h2>
  <label>{t('apt.summary')} <textarea rows="5" value={summary ?? apt.summary ?? ''} oninput={(e) => (summary = e.currentTarget.value)}></textarea></label>
  <button onclick={saveSummary} disabled={summary === null}>{t('common.save')}</button>
  </section>

  <button class="danger" onclick={del}>{t('common.delete')}</button>
{/if}

<style>
  section { margin-top: var(--space-4); display: flex; flex-direction: column; gap: var(--space-3); }
  section h2 { margin: 0; }
  ul { list-style: none; padding: 0; margin: 0; }
  .done { text-decoration: line-through; color: var(--color-text-muted); }
  label { display: flex; flex-direction: column; gap: var(--space-1); }
  .chk { flex-direction: row; align-items: center; gap: var(--space-2); min-height: var(--tap-min); }
  .danger { margin-top: var(--space-5); }
</style>
