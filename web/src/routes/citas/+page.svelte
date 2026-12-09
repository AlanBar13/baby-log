<script lang="ts">
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { fmtDateTime } from '../../lib/pregnancy/format';
  import { live, ticker } from '../../lib/ui/live.svelte';

  const apts = live((r) => r.listAppointments(), []);
  const clock = ticker();
  const prenatal = $derived(apts.value.filter((a) => a.kind === 'prenatal'));
  const upcoming = $derived(prenatal.filter((a) => a.scheduled_at >= clock.now));
  const past = $derived(prenatal.filter((a) => a.scheduled_at < clock.now).reverse());

  let when = $state('');
  let doctor = $state('');
  let location = $state('');
  let qs = $state<string[]>([]);
  let q = $state('');

  const addQ = () => {
    if (q.trim()) qs.push(q.trim());
    q = '';
  };
  async function create(e: SubmitEvent) {
    e.preventDefault();
    addQ();
    await (await getRepo()).createAppointment({
      kind: 'prenatal', scheduled_at: new Date(when).getTime(),
      doctor: doctor.trim() || null, location: location.trim() || null, questions: [...qs]
    });
    when = doctor = location = q = '';
    qs = [];
  }
</script>

<h1>{t('apt.title')}</h1>

<form onsubmit={create}>
  <h2>{t('apt.new')}</h2>
  <label>{t('apt.when')} <input type="datetime-local" bind:value={when} required /></label>
  <label>{t('apt.doctor')} <input bind:value={doctor} /></label>
  <label>{t('apt.location')} <input bind:value={location} /></label>
  <ul>{#each qs as text, i (i)}<li>{text}</li>{/each}</ul>
  <label>{t('apt.questions')}
    <span class="row">
      <input bind:value={q} placeholder={t('apt.question_new')} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addQ(); } }} />
      <button type="button" onclick={addQ}>{t('common.add')}</button>
    </span>
  </label>
  <button class="primary">{t('common.save')}</button>
</form>

{#each [[t('apt.upcoming'), upcoming], [t('apt.past'), past]] as const as [title, list] (title)}
  <h2>{title}</h2>
  {#if list.length === 0}
    <p>{t('apt.empty')}</p>
  {:else}
    <ul class="list">
      {#each list as a (a.id)}
        <li><a href={`/citas/${a.id}`}>{fmtDateTime(a.scheduled_at)}{a.doctor ? ` · ${a.doctor}` : ''}</a></li>
      {/each}
    </ul>
  {/if}
{/each}

<style>
  form { display: flex; flex-direction: column; gap: 0.75rem; }
  label { display: flex; flex-direction: column; gap: 0.25rem; }
  input { min-height: var(--tap); font-size: 1rem; padding: 0 0.5rem; }
  .row { display: flex; gap: 0.5rem; } .row input { flex: 1; }
  .primary { background: var(--accent); color: #111; border: 0; border-radius: 0.75rem; font-weight: 600; }
  .list { list-style: none; padding: 0; }
  .list a { display: flex; align-items: center; padding: 0 1rem; background: var(--surface); color: var(--text); border-radius: 0.75rem; margin-bottom: 0.5rem; text-decoration: none; }
</style>
