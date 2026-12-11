<script lang="ts">
  import { goto } from '$app/navigation';
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { toLocalInput } from '../../lib/pregnancy/format';
  import { live } from '../../lib/ui/live.svelte';

  const session = live((r) => r.getSession(), null);
  let birthAt = $state(toLocalInput(Date.now()));
  let nameEdit = $state<string | null>(null);
  let sexEdit = $state<string | null>(null);
  let weight = $state<number | null>(null);
  let length = $state<number | null>(null);
  let head = $state<number | null>(null);
  let weeks = $state<number | null>(null);
  let apgar1 = $state<number | null>(null);
  let apgar5 = $state<number | null>(null);
  let blood = $state('');
  let notes = $state('');
  let err = $state('');

  const num = (v: string | number | null | undefined) => {
    if (v === null || v === undefined || v === '') return null;
    const x = Number(v);
    return Number.isFinite(x) ? x : null;
  };

  async function save(e: SubmitEvent) {
    e.preventDefault();
    err = '';
    const sex = sexEdit ?? session.value?.baby.sex ?? '';
    const at = new Date(birthAt).getTime();
    // A future birth makes the age negative and silently disables the age-based alerts.
    if (!(at <= Date.now())) { err = t('birth.err_future'); return; }
    try {
      await (await getRepo()).recordBirth({
        birth_at: at,
        name: (nameEdit ?? session.value?.baby.name ?? '').trim() || t('onb.baby_default'),
        sex: sex === 'F' || sex === 'M' ? sex : null,
        birth_weight_g: num(weight), birth_length_cm: num(length), birth_head_cm: num(head),
        gestational_weeks: num(weeks), apgar_1: num(apgar1), apgar_5: num(apgar5),
        blood_type: blood || null, notes: notes.trim() || null
      });
      await goto('/');
    } catch {
      err = t('common.error');
    }
  }
</script>

<h1>{t('birth.title')}</h1>
<form class="glass card" onsubmit={save}>
  <label>{t('birth.at')} <input type="datetime-local" bind:value={birthAt} max={toLocalInput(Date.now())} required /></label>
  <label>{t('birth.name')}
    <input value={nameEdit ?? session.value?.baby.name ?? ''} oninput={(e) => (nameEdit = e.currentTarget.value)} />
  </label>
  <label>{t('birth.sex')}
    <select value={sexEdit ?? session.value?.baby.sex ?? ''} onchange={(e) => (sexEdit = e.currentTarget.value)}>
      <option value="">{t('onb.sex_unknown')}</option>
      <option value="F">{t('onb.sex_f')}</option>
      <option value="M">{t('onb.sex_m')}</option>
    </select>
  </label>
  <label>{t('birth.weight')} <input type="number" inputmode="numeric" min="0" step="1" bind:value={weight} /></label>
  <label>{t('birth.length')} <input type="number" inputmode="decimal" min="0" step="0.1" bind:value={length} /></label>
  <label>{t('birth.head')} <input type="number" inputmode="decimal" min="0" step="0.1" bind:value={head} /></label>
  <label>{t('birth.weeks')} <input type="number" inputmode="numeric" min="0" step="1" bind:value={weeks} /></label>
  <label>{t('birth.apgar1')} <input type="number" inputmode="numeric" min="0" step="1" bind:value={apgar1} /></label>
  <label>{t('birth.apgar5')} <input type="number" inputmode="numeric" min="0" step="1" bind:value={apgar5} /></label>
  <label>{t('birth.blood')}
    <select bind:value={blood}>
      <option value="">{t('common.none')}</option>
      {#each ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'] as b (b)}<option value={b}>{b}</option>{/each}
    </select>
  </label>
  <label>{t('birth.notes')} <textarea bind:value={notes}></textarea></label>
  {#if err}<p role="alert" class="msg">{err}</p>{/if}
  <button class="primary">{t('birth.submit')}</button>
</form>

<style>
  label { display: grid; gap: var(--space-1); margin-block: var(--space-3); }
  .msg { color: var(--color-danger); font-weight: var(--weight-bold); }
  .primary { width: 100%; font-size: var(--text-lg); }
</style>
