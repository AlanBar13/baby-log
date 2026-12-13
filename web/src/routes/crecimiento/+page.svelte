<script lang="ts">
  import type { Measurement } from '@babylog/schema';
  import { ageInDays } from '@babylog/medical-rules';
  import { percentile, type GrowthIndicator } from '@babylog/medical-rules/growth';
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { fmtDateTime, toLocalInput } from '../../lib/pregnancy/format';
  import GrowthChart from '../../lib/ui/GrowthChart.svelte';
  import Pill from '../../lib/ui/Pill.svelte';
  import Sheet from '../../lib/ui/Sheet.svelte';
  import { live } from '../../lib/ui/live.svelte';

  const session = live((r) => r.getSession(), null);
  const list = live((r) => r.listMeasurements(), [] as Measurement[]);
  const baby = $derived(session.value?.baby ?? null);

  const FIELD = { weight: 'weight_g', length: 'length_cm', head: 'head_cm' } as const;
  // Measurements store grams; WHO tables use kg.
  const toWho = (ind: GrowthIndicator, v: number) => (ind === 'weight' ? v / 1000 : v);
  const UNIT = { weight: 'kg', length: 'cm', head: 'cm' } as const;

  let tab = $state<GrowthIndicator>('weight');
  const points = $derived.by(() => {
    const birth = baby?.birth_at ?? null;
    if (birth === null) return [];
    return list.value.flatMap((m) => {
      const v = m[FIELD[tab]];
      const age = ageInDays(birth, m.measured_at);
      return v === null || age < 0 ? [] : [{ age, value: toWho(tab, v) }];
    });
  });
  const latestP = $derived.by(() => {
    const last = points[points.length - 1];
    if (!last || !baby?.sex) return null;
    const p = percentile(tab, baby.sex, last.age, last.value);
    return p === null ? null : p < 1 ? '<1' : p > 99 ? '>99' : String(Math.round(p));
  });

  async function setSex(e: Event) {
    const v = (e.currentTarget as HTMLSelectElement).value;
    if (v === 'F' || v === 'M') await (await getRepo()).updateBaby({ sex: v });
  }

  // --- add/edit sheet ---
  let editing = $state<Measurement | 'new' | null>(null);
  let when = $state('');
  let weight = $state<number | null>(null);
  let length = $state<number | null>(null);
  let head = $state<number | null>(null);
  let source = $state<Measurement['source']>('home');
  let err = $state('');

  function open(m: Measurement | 'new') {
    err = '';
    const cur = m === 'new' ? null : m;
    when = toLocalInput(cur?.measured_at ?? Date.now());
    weight = cur?.weight_g ?? null;
    length = cur?.length_cm ?? null;
    head = cur?.head_cm ?? null;
    source = cur?.source ?? 'home';
    editing = m;
  }
  async function save(e: SubmitEvent) {
    e.preventDefault();
    const num = (v: number | null) => (typeof v === 'number' && v > 0 ? v : null);
    const body = { measured_at: new Date(when).getTime(), weight_g: num(weight), length_cm: num(length), head_cm: num(head), source };
    if (body.weight_g === null && body.length_cm === null && body.head_cm === null) { err = t('growth.err_empty'); return; }
    const repo = await getRepo();
    try {
      if (editing === 'new') await repo.createMeasurement(body);
      else if (editing) await repo.updateMeasurement(editing.id, body);
      editing = null;
    } catch { err = t('common.error'); }
  }
  async function remove() {
    if (!editing || editing === 'new' || !confirm(t('common.confirm_delete'))) return;
    await (await getRepo()).deleteMeasurement(editing.id);
    editing = null;
  }
  const summary = (m: Measurement) =>
    [m.weight_g !== null && `${m.weight_g} g`, m.length_cm !== null && `${m.length_cm} cm`, m.head_cm !== null && `${m.head_cm} cm PC`].filter(Boolean).join(' · ');
</script>

<a href="/salud">{t('health.back')}</a>
<h1>{t('growth.title')}</h1>

{#if !session.ready}
  <p role="status">{t('common.loading')}</p>
{:else if baby?.birth_at == null}
  <p>{t('growth.no_birth')} <a href="/nacimiento">{t('birth.cta')}</a></p>
{:else if !baby.sex}
  <section class="glass card">
    <p>{t('growth.sex_needed')}</p>
    <label>{t('growth.sex_label')}
      <select value="" onchange={setSex}>
        <option value="" disabled>{t('growth.sex_pick')}</option>
        <option value="F">{t('growth.sex_F')}</option>
        <option value="M">{t('growth.sex_M')}</option>
      </select>
    </label>
  </section>
{:else}
  <div class="chips" role="group" aria-label={t('growth.title')}>
    {#each ['weight', 'length', 'head'] as const as ind (ind)}
      <Pill selected={tab === ind} onclick={() => (tab = ind)}>{t(`growth.tab_${ind}`)}</Pill>
    {/each}
  </div>
  <section class="glass card">
    <GrowthChart indicator={tab} sex={baby.sex} {points} unit={UNIT[tab]} label={t('growth.chart', { name: t(`growth.tab_${tab}`) })} />
    <p class="pct" role="status">{latestP === null ? t('growth.percentile_none') : t('growth.percentile', { p: latestP })}</p>
    <p class="muted">{t('growth.curves')} {t('growth.disclaimer')}</p>
  </section>
{/if}

{#if baby?.birth_at != null}
  <button class="primary" onclick={() => open('new')}>{t('growth.add')}</button>
  <h2>{t('growth.history')}</h2>
  {#if list.value.length === 0}
    <p>{t('growth.empty')}</p>
  {:else}
    <ul class="list">
      {#each [...list.value].reverse() as m (m.id)}
        <li><button class="glass card" onclick={() => open(m)}>
          <strong>{fmtDateTime(m.measured_at)}</strong><br />{summary(m)} · {t(`growth.source_${m.source}`)}
        </button></li>
      {/each}
    </ul>
  {/if}
{/if}

<Sheet bind:open={() => editing !== null, (v) => { if (!v) editing = null; }} title={editing === 'new' ? t('growth.add') : t('growth.edit')}>
  <form onsubmit={save}>
    {#if err}<p role="alert">{err}</p>{/if}
    <label>{t('growth.date')} <input type="datetime-local" bind:value={when} required /></label>
    <label>{t('growth.weight')} <input type="number" inputmode="decimal" min="0" step="1" bind:value={weight} /></label>
    <label>{t('growth.length')} <input type="number" inputmode="decimal" min="0" step="0.1" bind:value={length} /></label>
    <label>{t('growth.head')} <input type="number" inputmode="decimal" min="0" step="0.1" bind:value={head} /></label>
    <label>{t('growth.source')}
      <select bind:value={source}>
        <option value="home">{t('growth.source_home')}</option>
        <option value="doctor">{t('growth.source_doctor')}</option>
      </select>
    </label>
    <button class="primary">{t('common.save')}</button>
    {#if editing !== 'new'}<button type="button" class="primary danger" onclick={remove}>{t('common.delete')}</button>{/if}
  </form>
</Sheet>

<style>
  section { display: flex; flex-direction: column; gap: var(--space-3); margin-bottom: var(--space-3); }
  label { display: flex; flex-direction: column; gap: var(--space-1); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-bottom: var(--space-3); }
  .pct { font-size: var(--text-lg); font-weight: var(--weight-bold); margin: 0; }
  .list { list-style: none; padding: 0; display: grid; gap: var(--space-2); }
  .list button { width: 100%; text-align: left; min-height: var(--tap-min); color: var(--color-text); font: inherit; }
  .primary { margin-block: var(--space-3); }
</style>
