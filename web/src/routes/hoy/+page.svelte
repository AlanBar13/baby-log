<script lang="ts">
  import { STOOL_COLORS, type Event, type EventType, type StoolColor } from '@babylog/schema';
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { describe, eventAlert } from '../../lib/baby/format';
  import { fmtDuration, fmtTime, toLocalInput } from '../../lib/pregnancy/format';
  import { live } from '../../lib/ui/live.svelte';
  import Icon, { type IconName } from '../../lib/ui/Icon.svelte';
  import Photo from '../../lib/ui/Photo.svelte';
  import Sheet from '../../lib/ui/Sheet.svelte';

  type Baby = 'feeding' | 'diaper' | 'sleep' | 'temperature' | 'medication' | 'umbilical' | 'jaundice_check';
  const TYPES: Baby[] = ['feeding', 'diaper', 'sleep', 'temperature', 'medication', 'umbilical', 'jaundice_check'];
  const METHODS = ['axilar', 'rectal', 'oido', 'frente'] as const;
  const STATUSES = ['ok', 'secrecion', 'enrojecido', 'cayo'] as const;

  const session = live((r) => r.getSession(), null);
  let day = $state(new Date().setHours(0, 0, 0, 0));
  const nextDay = $derived(new Date(day).setDate(new Date(day).getDate() + 1));
  const events = live((r) => r.listEvents({ types: TYPES, since: day, until: nextDay }), [] as Event[]);
  // live() runs its query once with the first `day`; re-run when the day changes.
  $effect(() => { void day; events.refresh(); });
  let filter = $state<Baby | 'all'>('all');
  const shown = $derived(filter === 'all' ? events.value : events.value.filter((e) => e.type === filter));
  const birthAt = $derived(session.value?.baby.birth_at ?? null);
  const dayLabel = $derived(new Intl.DateTimeFormat('es-MX', { dateStyle: 'full' }).format(day));

  const shift = (n: number) => { const d = new Date(day); d.setDate(d.getDate() + n); day = d.getTime(); };

  // --- edit sheet ---
  let editing = $state<Event | null>(null);
  let err = $state('');
  let start = $state('');
  let end = $state('');
  let note = $state('');
  let method = $state<'breast' | 'bottle'>('breast');
  let side = $state('');
  let ml = $state<number | null>(null);
  let pee = $state(false);
  let poop = $state(false);
  let color = $state('');
  let celsius = $state<number | null>(null);
  let tmethod = $state<(typeof METHODS)[number]>('axilar');
  let medName = $state('');
  let medDose = $state('');
  let medUnit = $state('');
  let status = $state<(typeof STATUSES)[number]>('ok');
  let observation = $state('');

  function edit(e: Event) {
    err = '';
    start = toLocalInput(e.started_at);
    end = e.ended_at === null ? '' : toLocalInput(e.ended_at);
    note = e.note ?? '';
    if (e.type === 'feeding') { method = e.data.method; side = e.data.side ?? ''; ml = e.data.ml ?? null; }
    else if (e.type === 'diaper') { pee = e.data.pee; poop = e.data.poop; color = e.data.color ?? ''; }
    else if (e.type === 'temperature') { celsius = e.data.celsius; tmethod = e.data.method; }
    else if (e.type === 'medication') { medName = e.data.name; medDose = e.data.dose; medUnit = e.data.unit; }
    else if (e.type === 'umbilical') status = e.data.status;
    else if (e.type === 'jaundice_check') observation = e.data.observation;
    editing = e;
  }

  function buildData(e: Event): unknown {
    switch (e.type) {
      case 'feeding':
        return method === 'bottle'
          ? { method, ...(Number(ml) > 0 ? { ml: Math.round(Number(ml)) } : {}) }
          : { method, ...(side ? { side } : {}) };
      case 'diaper': return { pee, poop, ...(poop && color ? { color } : {}) };
      case 'temperature': return { celsius: Number(celsius ?? NaN), method: tmethod };
      case 'medication': return { name: medName.trim(), dose: medDose.trim(), unit: medUnit.trim() };
      case 'umbilical': return { status };
      case 'jaundice_check': return { ...(e.data.photo_id ? { photo_id: e.data.photo_id } : {}), observation: observation.trim() };
      default: return e.data;
    }
  }

  async function save(ev: SubmitEvent) {
    ev.preventDefault();
    const e = editing;
    if (!e) return;
    err = '';
    try {
      await (await getRepo()).updateEvent(e.id, {
        started_at: new Date(start).getTime(),
        ended_at: end ? new Date(end).getTime() : null,
        data: buildData(e),
        note: note.trim() || null
      });
      editing = null;
    } catch {
      err = t('common.error');
    }
  }

  async function remove() {
    const e = editing;
    if (!e || !confirm(t('common.confirm_delete'))) return;
    try {
      const repo = await getRepo();
      await repo.deleteEvent(e.id);
      if (e.type === 'jaundice_check' && e.data.photo_id) await repo.deletePhoto(e.data.photo_id);
      editing = null;
    } catch {
      err = t('common.error');
    }
  }

  const ICONS: Partial<Record<EventType, IconName>> = { feeding: 'bottle', diaper: 'diaper', sleep: 'moon', temperature: 'thermometer', medication: 'dropper' };
  const hasEnd = (type: EventType) => type === 'feeding' || type === 'sleep';
  const title = (type: EventType) => t(`tl.f_${type}` as 'tl.f_feeding');
</script>

<h1>{t('tl.title')}</h1>
<div class="days">
  <button onclick={() => shift(-1)}>{t('tl.prev')}</button>
  <span>{dayLabel}</span>
  <button onclick={() => shift(1)}>{t('tl.next')}</button>
</div>

<div class="chips">
  {#each ['all', ...TYPES] as const as f (f)}
    <button aria-pressed={filter === f} onclick={() => (filter = f)}>{t(`tl.f_${f}`)}</button>
  {/each}
</div>

{#if shown.length === 0}
  <p>{t('tl.empty')}</p>
{:else}
  <ul class="list">
    {#each shown as e (e.id)}
      {@const alert = eventAlert(e, birthAt)}
      <li>
        <button class="glass" onclick={() => edit(e)} aria-label={`${t('tl.edit')}: ${title(e.type)} ${fmtTime(e.started_at)}`}>
          <span class="time">{fmtTime(e.started_at)}</span>
          <span class="badge-ico" style:--cat={ICONS[e.type] ? `var(--color-${e.type})` : 'var(--color-text-muted)'}><Icon name={ICONS[e.type] ?? 'more'} size={24} /></span>
          <span class="body">
            <strong>{title(e.type)}</strong>
            <span>
              {describe(e)}
              {#if e.ended_at !== null && hasEnd(e.type)} · {fmtDuration(e.ended_at - e.started_at)}{/if}
              {#if e.ended_at === null && hasEnd(e.type)} · {t('baby.in_progress')}{/if}
            </span>
            {#if alert}<span class="badge">{t(alert === 'fever' ? 'alert.badge_fever' : 'alert.badge_stool')}</span>{/if}
          </span>
          {#if e.type === 'jaundice_check' && e.data.photo_id}<Photo id={e.data.photo_id} />{/if}
        </button>
      </li>
    {/each}
  </ul>
{/if}

<Sheet bind:open={() => editing !== null, (v) => { if (!v) editing = null; }} title={t('tl.edit')}>
  {#if editing}
    {@const e = editing}
    <form onsubmit={save}>
      {#if err}<p role="alert">{err}</p>{/if}
      <label>{t('tl.start')} <input type="datetime-local" bind:value={start} required /></label>
      {#if hasEnd(e.type)}
        <label>{t('tl.end')} <input type="datetime-local" bind:value={end} /></label>
      {/if}
      {#if e.type === 'feeding'}
        <label>{t('baby.method')}
          <select bind:value={method}><option value="breast">{t('baby.breast')}</option><option value="bottle">{t('baby.bottle')}</option></select>
        </label>
        {#if method === 'breast'}
          <label>{t('baby.side')}
            <select bind:value={side}>
              <option value="">{t('common.none')}</option>
              {#each ['L', 'R', 'both'] as const as s (s)}<option value={s}>{t(`baby.side_${s}`)}</option>{/each}
            </select>
          </label>
        {:else}
          <label>{t('baby.ml')} <input type="number" min="1" max="1000" bind:value={ml} /></label>
        {/if}
      {:else if e.type === 'diaper'}
        <label><span><input type="checkbox" bind:checked={pee} /> {t('baby.pee')}</span></label>
        <label><span><input type="checkbox" bind:checked={poop} /> {t('baby.poop')}</span></label>
        <label>{t('baby.stool_color')}
          <select bind:value={color}>
            <option value="">{t('common.none')}</option>
            {#each STOOL_COLORS as c (c)}<option value={c satisfies StoolColor}>{t(`color.${c}`)}</option>{/each}
          </select>
        </label>
      {:else if e.type === 'temperature'}
        <label>{t('baby.celsius')} <input type="number" inputmode="decimal" step="0.1" min="30" max="45" bind:value={celsius} required /></label>
        <label>{t('baby.method')}
          <select bind:value={tmethod}>{#each METHODS as m (m)}<option value={m}>{t(`baby.m_${m}`)}</option>{/each}</select>
        </label>
      {:else if e.type === 'medication'}
        <label>{t('baby.med_name')} <input bind:value={medName} maxlength="100" required /></label>
        <label>{t('baby.med_dose')} <input bind:value={medDose} maxlength="50" required /></label>
        <label>{t('baby.med_unit')} <input bind:value={medUnit} maxlength="20" required /></label>
      {:else if e.type === 'umbilical'}
        <label>{t('baby.cord_title')}
          <select bind:value={status}>{#each STATUSES as s (s)}<option value={s}>{t(`baby.cord_${s}`)}</option>{/each}</select>
        </label>
      {:else if e.type === 'jaundice_check'}
        <label>{t('baby.observation')} <textarea bind:value={observation} maxlength="500" required></textarea></label>
      {/if}
      <label>{t('tl.note')} <textarea bind:value={note}></textarea></label>
      <button class="primary">{t('common.save')}</button>
      <button type="button" class="primary danger" onclick={remove}>{t('common.delete')}</button>
    </form>
  {/if}
</Sheet>

<style>
  .days { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); }
  .days span { text-align: center; text-transform: capitalize; }
  .chips { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-bottom: var(--space-3); }
  .list { list-style: none; padding: 0; display: grid; gap: var(--space-2); }
  .list button { width: 100%; justify-content: flex-start; gap: var(--space-3); text-align: left; padding: var(--space-2) var(--space-3); border-radius: var(--radius-md); }
  .time { font-variant-numeric: tabular-nums; color: var(--color-text-muted); }
  .badge-ico { display: flex; align-items: center; justify-content: center; flex: none; width: 44px; height: 44px; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--cat); color: var(--cat); }
  .body { display: grid; flex: 1; }
  .badge { justify-self: start; background: var(--color-danger-soft); color: var(--color-danger); border-radius: var(--radius-sm); padding: 0 var(--space-2); font-size: var(--text-sm); font-weight: var(--weight-bold); }
  .danger { margin-top: var(--space-2); }
</style>
