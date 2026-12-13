<script lang="ts">
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { fmtDateTime } from '../../lib/pregnancy/format';
  import { live, ticker } from '../../lib/ui/live.svelte';

  const apts = live((r) => r.listAppointments(), []);
  const session = live((r) => r.getSession(), null);
  const clock = ticker();
  // Baby mode (born) uses pediatra appointments; pregnancy mode keeps prenatal.
  const kind = $derived(session.value?.baby.birth_at != null ? 'pediatra' : 'prenatal');
  const mine = $derived(apts.value.filter((a) => a.kind === kind));
  const upcoming = $derived(mine.filter((a) => a.scheduled_at >= clock.now));
  const past = $derived(mine.filter((a) => a.scheduled_at < clock.now).reverse());

  // Unanswered questions of past pediatra appointments, deduped by text (newest first).
  const pending = $derived.by(() => {
    if (kind !== 'pediatra') return [];
    const seen = new Set<string>();
    return past.flatMap((a) =>
      a.questions.filter((x) => !x.answered && !seen.has(x.text) && seen.add(x.text)).map((x) => ({ text: x.text, at: a.scheduled_at }))
    );
  });
  async function resolve(text: string) {
    const repo = await getRepo();
    for (const a of past) {
      if (a.questions.some((x) => !x.answered && x.text === text)) {
        await repo.updateAppointment(a.id, { questions: a.questions.map((x) => (x.text === text ? { ...x, answered: true } : x)) });
      }
    }
  }

  let when = $state('');
  let doctor = $state('');
  let location = $state('');
  // null = untouched: the form shows the pending questions (copied with new ids on create).
  let edited = $state<string[] | null>(null);
  const qs = $derived(edited ?? pending.map((p) => p.text));
  let q = $state('');

  const addQ = () => {
    if (q.trim()) edited = [...qs, q.trim()];
    q = '';
  };
  async function create(e: SubmitEvent) {
    e.preventDefault();
    addQ();
    await (await getRepo()).createAppointment({
      kind, scheduled_at: new Date(when).getTime(),
      doctor: doctor.trim() || null, location: location.trim() || null, questions: [...qs]
    });
    when = doctor = location = q = '';
    edited = null;
  }
</script>

<h1>{t('apt.title')}</h1>

<form class="glass card" onsubmit={create}>
  <h2>{t('apt.new')}</h2>
  <label>{t('apt.when')} <input type="datetime-local" bind:value={when} required /></label>
  <label>{t('apt.doctor')} <input bind:value={doctor} /></label>
  <label>{t('apt.location')} <input bind:value={location} /></label>
  {#if kind === 'pediatra' && edited === null && pending.length}<p class="muted">{t('apt.prefilled')}</p>{/if}
  <ul>{#each qs as text, i (i)}<li>{text} <button type="button" aria-label={`${t('common.delete')}: ${text}`} onclick={() => (edited = qs.filter((_, j) => j !== i))}>{t('common.delete')}</button></li>{/each}</ul>
  <label>{t('apt.questions')}
    <span class="row">
      <input bind:value={q} placeholder={t('apt.question_new')} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addQ(); } }} />
      <button type="button" onclick={addQ}>{t('common.add')}</button>
    </span>
  </label>
  <button class="primary">{t('common.save')}</button>
</form>

{#if pending.length}
  <h2>{t('apt.pending')}</h2>
  <ul class="list">
    {#each pending as p (p.text)}
      <li class="glass card row">
        <span>{p.text}<br /><small class="muted">{t('apt.pending_from', { date: fmtDateTime(p.at) })}</small></span>
        <button onclick={() => resolve(p.text)}>{t('apt.mark_answered')}</button>
      </li>
    {/each}
  </ul>
{/if}

{#each [[t('apt.upcoming'), upcoming], [t('apt.past'), past]] as const as [title, list] (title)}
  <h2>{title}</h2>
  {#if list.length === 0}
    <p>{t('apt.empty')}</p>
  {:else}
    <ul class="list">
      {#each list as a (a.id)}
        <li><a class="glass card" href={`/citas/${a.id}`}>{fmtDateTime(a.scheduled_at)}{a.doctor ? ` · ${a.doctor}` : ''}</a></li>
      {/each}
    </ul>
  {/if}
{/each}

<style>
  form { display: flex; flex-direction: column; gap: var(--space-3); }
  form h2 { margin: 0; }
  label { display: flex; flex-direction: column; gap: var(--space-1); }
  .row { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); }
  .row input { flex: 1; }
  .list { list-style: none; padding: 0; display: grid; gap: var(--space-2); }
  .list a { display: flex; align-items: center; min-height: var(--tap-min); color: var(--color-text); text-decoration: none; }
</style>
