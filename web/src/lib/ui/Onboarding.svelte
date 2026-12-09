<script lang="ts">
  import { t } from '../i18n/es-MX';
  import { getRepo } from '../repo';
  import { goto } from '$app/navigation';

  let { done }: { done: () => void } = $props();

  const COLORS = ['#e57373', '#f2c94c', '#4ade80', '#4fc3f7', '#9575cd', '#f06292'];
  let household = $state(t('onb.household_default'));
  let member = $state('');
  let role = $state<'parent' | 'caregiver'>('parent');
  let color = $state(COLORS[0]);
  let baby = $state('');
  let due = $state('');
  let sex = $state<'F' | 'M' | null>(null);
  let busy = $state(false);

  let restoreError = $state(false);

  async function restore(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    restoreError = false;
    try {
      const repo = await getRepo();
      await repo.importFile(JSON.parse(await file.text()));
      if (await repo.getPendingJoin()) await goto('/unirme');
      else done();
    } catch {
      restoreError = true;
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    const repo = await getRepo();
    await repo.onboard({
      householdName: household.trim() || t('onb.household_default'),
      memberName: member.trim(),
      role,
      color,
      baby: { name: baby.trim() || t('onb.baby_default'), due_date: due || null, sex, birth_at: null }
    });
    done();
  }
</script>

<main>
  <h1>{t('onb.title')}</h1>
  <form onsubmit={submit}>
    <label>{t('onb.household')} <input bind:value={household} /></label>
    <label>{t('onb.member')} <input bind:value={member} required /></label>
    <fieldset>
      <legend>{t('onb.role')}</legend>
      <label class="opt"><input type="radio" bind:group={role} value="parent" /> {t('onb.role_parent')}</label>
      <label class="opt"><input type="radio" bind:group={role} value="caregiver" /> {t('onb.role_caregiver')}</label>
    </fieldset>
    <fieldset>
      <legend>{t('onb.color')}</legend>
      <div class="colors">
        {#each COLORS as c (c)}
          <button type="button" class="sw" class:sel={color === c} style:background={c} aria-label={c} aria-pressed={color === c} onclick={() => (color = c)}></button>
        {/each}
      </div>
    </fieldset>
    <label>{t('onb.baby')} <input bind:value={baby} placeholder={t('onb.baby_default')} /></label>
    <label>{t('onb.due')} <input type="date" bind:value={due} /></label>
    <fieldset>
      <legend>{t('onb.sex')}</legend>
      <label class="opt"><input type="radio" bind:group={sex} value="F" /> {t('onb.sex_f')}</label>
      <label class="opt"><input type="radio" bind:group={sex} value="M" /> {t('onb.sex_m')}</label>
      <label class="opt"><input type="radio" bind:group={sex} value={null} /> {t('onb.sex_unknown')}</label>
    </fieldset>
    <p class="disclaimer">{t('disclaimer')}</p>
    <button class="primary" disabled={busy}>{t('onb.submit')}</button>
  </form>
  <div class="secondary">
    <a class="btn" href="/unirme">{t('onb.join')}</a>
    <label class="btn">{t('onb.restore')}<input type="file" accept=".json,application/json" hidden onchange={restore} /></label>
    {#if restoreError}<p role="alert">{t('onb.restore_error')}</p>{/if}
  </div>
</main>

<style>
  main { max-width: 40rem; margin: 0 auto; padding: 1rem; }
  form { display: flex; flex-direction: column; gap: 1rem; }
  label { display: flex; flex-direction: column; gap: 0.25rem; }
  .opt { flex-direction: row; align-items: center; min-height: var(--tap); gap: 0.5rem; }
  input:not([type='radio']) { min-height: var(--tap); font-size: 1rem; padding: 0 0.5rem; }
  input[type='radio'] { width: 1.5rem; height: 1.5rem; }
  fieldset { border: 1px solid var(--muted); border-radius: 0.5rem; }
  .colors { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .sw { width: var(--tap); height: var(--tap); border-radius: 50%; border: 3px solid transparent; }
  .sw.sel { border-color: var(--text); }
  .primary { background: var(--accent); color: #111; border: 0; border-radius: 0.75rem; font-size: 1.2rem; font-weight: 600; }
  .secondary { display: flex; flex-direction: column; gap: 0.5rem; margin-top: 1.5rem; }
  .btn { display: flex; align-items: center; justify-content: center; min-height: var(--tap); border: 1px solid var(--muted);
    border-radius: 0.75rem; color: var(--text); text-decoration: none; cursor: pointer; }
  .disclaimer { color: var(--muted); }
</style>
