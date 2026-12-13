<script lang="ts">
  import type { VaccineCatalog, VaccineDose } from '@babylog/schema';
  import { vaccinesMx as seed } from '@babylog/medical-rules/vaccines';
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { fmtDateTime, toLocalInput } from '../../lib/pregnancy/format';
  import Sheet from '../../lib/ui/Sheet.svelte';
  import { live, ticker } from '../../lib/ui/live.svelte';

  const DAY = 86_400_000;
  const session = live((r) => r.getSession(), null);
  const catalog = live((r) => r.listCatalog(), [] as VaccineCatalog[]);
  const doses = live((r) => r.listDoses(), [] as VaccineDose[]);
  const clock = ticker();
  const birth = $derived(session.value?.baby.birth_at ?? null);
  const dateOnly = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium' });

  const byId = $derived(new Map(catalog.value.map((c) => [c.id, c])));
  const appliedIds = $derived(new Set(doses.value.map((d) => d.catalog_id)));
  const upcoming = $derived(
    catalog.value
      .filter((c) => !appliedIds.has(c.id))
      .map((c) => ({ c, due: birth !== null && c.recommended_age_days !== null ? birth + c.recommended_age_days * DAY : null }))
      .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity))
  );
  const label = (c: VaccineCatalog | undefined) => (c ? `${c.name} · ${c.dose_label}` : t('vac.entry_removed'));
  const canSeed = $derived(catalog.ready && catalog.value.length === 0 && seed.entries.length > 0);
  async function loadSeed() {
    await (await getRepo()).seedVaccineCatalog(seed.entries);
  }

  let err = $state('');
  /** Runs a write; shows a message instead of failing silently. Returns true on success. */
  async function attempt(f: (repo: Awaited<ReturnType<typeof getRepo>>) => Promise<unknown>): Promise<boolean> {
    err = '';
    try { await f(await getRepo()); return true; } catch { err = t('common.error'); return false; }
  }

  // --- dose sheet (create from a catalog entry, or edit an existing dose) ---
  let dose = $state<{ catalogId: string; id: string | null } | null>(null);
  let appliedAt = $state('');
  let lot = $state('');
  let place = $state('');
  let reaction = $state('');
  function openDose(catalogId: string, d: VaccineDose | null) {
    appliedAt = toLocalInput(d?.applied_at ?? Date.now());
    lot = d?.lot ?? '';
    place = d?.place ?? '';
    reaction = d?.reaction_note ?? '';
    err = '';
    dose = { catalogId, id: d?.id ?? null };
  }
  async function saveDose(e: SubmitEvent) {
    e.preventDefault();
    if (!dose) return;
    const body = { applied_at: new Date(appliedAt).getTime(), lot: lot.trim() || null, place: place.trim() || null, reaction_note: reaction.trim() || null };
    const d = dose;
    if (await attempt((repo) => (d.id ? repo.updateDose(d.id, body) : repo.createDose({ catalog_id: d.catalogId, ...body })))) dose = null;
  }
  async function removeDose() {
    if (!dose?.id || !confirm(t('common.confirm_delete'))) return;
    const id = dose.id;
    if (await attempt((repo) => repo.deleteDose(id))) dose = null;
  }

  // --- catalog entry sheet ---
  let entry = $state<{ id: string | null } | null>(null);
  let name = $state('');
  let doseLabel = $state('');
  let ageDays = $state<number | null>(null);
  function openEntry(c: VaccineCatalog | null) {
    name = c?.name ?? '';
    doseLabel = c?.dose_label ?? '';
    ageDays = c?.recommended_age_days ?? null;
    err = '';
    entry = { id: c?.id ?? null };
  }
  async function saveEntry(e: SubmitEvent) {
    e.preventDefault();
    if (!entry) return;
    const body = { name: name.trim(), dose_label: doseLabel.trim(), recommended_age_days: typeof ageDays === 'number' && ageDays >= 0 ? Math.round(ageDays) : null };
    const en = entry;
    if (await attempt((repo) => (en.id ? repo.updateCatalogEntry(en.id, body) : repo.createCatalogEntry(body)))) entry = null;
  }
  async function removeEntry() {
    if (!entry?.id || !confirm(t('vac.delete_entry_confirm'))) return;
    const id = entry.id;
    if (await attempt((repo) => repo.deleteCatalogEntry(id))) entry = null;
  }
</script>

<a href="/salud">{t('health.back')}</a>
<h1>{t('vac.title')}</h1>
<p class="muted">{t('vac.verify')}</p>

{#if canSeed}
  <button class="primary" onclick={loadSeed}>{t('vac.seed')}</button>
{/if}

<h2>{t('vac.upcoming')}</h2>
{#if upcoming.length === 0}
  <p>{t('vac.empty_upcoming')}</p>
{:else}
  <ul class="list">
    {#each upcoming as { c, due } (c.id)}
      {@const overdue = due !== null && due < clock.now}
      <li class="glass card row" class:overdue>
        <div>
          <strong>{label(c)}</strong><br />
          <small>{due === null ? t('vac.no_date') : t('vac.due', { date: dateOnly.format(due) })}{#if overdue} · <b>{t('vac.overdue')}</b>{/if}</small>
        </div>
        <button onclick={() => openDose(c.id, null)}>{t('vac.apply')}</button>
      </li>
    {/each}
  </ul>
{/if}

<h2>{t('vac.applied')}</h2>
{#if doses.value.length === 0}
  <p>{t('vac.empty_applied')}</p>
{:else}
  <ul class="list">
    {#each [...doses.value].reverse() as d (d.id)}
      <li><button class="glass card full" onclick={() => openDose(d.catalog_id, d)}>
        <strong>{label(byId.get(d.catalog_id))}</strong><br />
        <small>{fmtDateTime(d.applied_at)}{d.lot ? ` · ${t('vac.lot')} ${d.lot}` : ''}{d.place ? ` · ${d.place}` : ''}</small>
      </button></li>
    {/each}
  </ul>
{/if}

<h2>{t('vac.catalog')}</h2>
{#if catalog.ready && catalog.value.length === 0}<p>{t('vac.empty_catalog')}</p>{/if}
<ul class="list">
  {#each catalog.value as c (c.id)}
    <li class="glass card row">
      <span>{label(c)}</span>
      <button onclick={() => openEntry(c)}>{t('vac.edit')}</button>
    </li>
  {/each}
</ul>
<button class="primary" onclick={() => openEntry(null)}>{t('vac.add_entry')}</button>

<Sheet bind:open={() => dose !== null, (v) => { if (!v) dose = null; }} title={dose?.id ? t('vac.edit_dose') : t('vac.apply_title')}>
  <form onsubmit={saveDose}>
    {#if err}<p role="alert">{err}</p>{/if}
    <p><strong>{dose ? label(byId.get(dose.catalogId)) : ''}</strong></p>
    <label>{t('vac.applied_at')} <input type="datetime-local" bind:value={appliedAt} required /></label>
    <label>{t('vac.lot')} <input bind:value={lot} maxlength="50" /></label>
    <label>{t('vac.place')} <input bind:value={place} maxlength="100" /></label>
    <label>{t('vac.reaction')} <textarea bind:value={reaction} maxlength="500"></textarea></label>
    <button class="primary">{t('common.save')}</button>
    {#if dose?.id}<button type="button" class="primary danger" onclick={removeDose}>{t('common.delete')}</button>{/if}
  </form>
</Sheet>

<Sheet bind:open={() => entry !== null, (v) => { if (!v) entry = null; }} title={entry?.id ? t('vac.edit_entry') : t('vac.add_entry')}>
  <form onsubmit={saveEntry}>
    {#if err}<p role="alert">{err}</p>{/if}
    <label>{t('vac.name')} <input bind:value={name} maxlength="100" required /></label>
    <label>{t('vac.dose_label')} <input bind:value={doseLabel} maxlength="50" required /></label>
    <label>{t('vac.age_days')} <input type="number" inputmode="numeric" min="0" step="1" bind:value={ageDays} /></label>
    <button class="primary">{t('common.save')}</button>
    {#if entry?.id}<button type="button" class="primary danger" onclick={removeEntry}>{t('common.delete')}</button>{/if}
  </form>
</Sheet>

<style>
  .list { list-style: none; padding: 0; display: grid; gap: var(--space-2); }
  .row { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); }
  .row button { min-height: var(--tap-min); }
  .overdue { box-shadow: inset 0 0 0 2px var(--color-danger); }
  .overdue b { color: var(--color-danger); }
  .full { width: 100%; text-align: left; min-height: var(--tap-min); color: var(--color-text); font: inherit; }
  .primary { margin-block: var(--space-3); }
</style>
