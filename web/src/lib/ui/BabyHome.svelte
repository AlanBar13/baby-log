<script lang="ts">
  import { STOOL_COLORS, type EventData, type StoolColor } from '@babylog/schema';
  import { t } from '../i18n/es-MX';
  import { getRepo } from '../repo';
  import { ago, describe, eventAlert, nextSide } from '../baby/format';
  import { downscale } from '../baby/photo';
  import { fmtDuration, toLocalInput } from '../pregnancy/format';
  import { live, ticker } from './live.svelte';
  import Sheet from './Sheet.svelte';
  import Toast from './Toast.svelte';

  type Kind = 'diaper' | 'temperature' | 'medication' | 'umbilical' | 'jaundice';
  type Feeding = EventData<'feeding'>;
  const METHODS = ['axilar', 'rectal', 'oido', 'frente'] as const;
  const STATUSES = ['ok', 'secrecion', 'enrojecido', 'cayo'] as const;
  const startOfToday = () => new Date().setHours(0, 0, 0, 0);

  const session = live((r) => r.getSession(), null);
  const clock = ticker();
  const feedings = live((r) => r.listEvents({ type: 'feeding', limit: 1 }), []);
  const sleeps = live((r) => r.listEvents({ type: 'sleep', limit: 1 }), []);
  const diapers = live((r) => r.listEvents({ type: 'diaper', limit: 1 }), []);
  const diapersToday = live((r) => r.listEvents({ type: 'diaper', since: startOfToday() }), []);
  // UX window, not a medical value
  const ALERT_WINDOW_MS = 86_400_000;
  const recent = live((r) => r.listEvents({ types: ['temperature', 'diaper'], since: Date.now() - ALERT_WINDOW_MS }), []);

  const lastFeed = $derived(feedings.value[0]);
  const lastSleep = $derived(sleeps.value[0]);
  const lastDiaper = $derived(diapers.value[0]);
  const openFeed = $derived(lastFeed && lastFeed.type === 'feeding' && lastFeed.ended_at === null ? lastFeed : null);
  const openSleep = $derived(lastSleep && lastSleep.ended_at === null ? lastSleep : null);
  const feedData = $derived(lastFeed?.type === 'feeding' ? lastFeed.data : null);
  const alerts = $derived.by(() => {
    const birthAt = session.value?.baby.birth_at ?? null;
    const fresh = recent.value.filter((e) => clock.now - e.started_at < ALERT_WINDOW_MS);
    return [...new Set(fresh.flatMap((e) => eventAlert(e, birthAt) ?? []))];
  });

  let toastId = 0;
  let toast = $state<{ id: number; msg: string; undo: () => Promise<unknown> } | null>(null);
  const notify = (msg: string, undo: () => Promise<unknown>) => (toast = { id: ++toastId, msg, undo });

  let topErr = $state('');
  async function toggle(type: 'feeding' | 'sleep', open: { id: string } | null, data: Feeding | Record<string, never>) {
    topErr = '';
    try {
      const repo = await getRepo();
      if (open) {
        await repo.endOpenEvents(type);
        return notify(t('baby.stopped'), () => repo.updateEvent(open.id, { ended_at: null }));
      }
      const ev = type === 'feeding' ? await repo.startEvent('feeding', data as Feeding) : await repo.startEvent('sleep', {});
      notify(t('baby.saved'), () => repo.deleteEvent(ev.id));
    } catch {
      topErr = t('common.error');
    }
  }
  const toggleFeeding = () =>
    toggle('feeding', openFeed, feedData?.method === 'bottle' ? { method: 'bottle' } : { method: 'breast', side: nextSide(feedData?.side) });
  const toggleSleep = () => toggle('sleep', openSleep, {});

  async function setFeed(data: Feeding) {
    if (openFeed) await (await getRepo()).updateEvent(openFeed.id, { data });
  }
  const setMethod = (m: Feeding['method']) =>
    setFeed(m === 'bottle' ? { method: 'bottle', ...(feedData?.ml ? { ml: feedData.ml } : {}) } : { method: 'breast', side: feedData?.side ?? 'L' });
  const setSide = (side: NonNullable<Feeding['side']>) => setFeed({ method: 'breast', side });
  const setMl = (v: string) => setFeed({ method: 'bottle', ...(Number(v) > 0 ? { ml: Math.round(Number(v)) } : {}) });

  // --- sheets ---
  let sheet = $state<Kind | null>(null);
  let err = $state('');
  let color = $state<StoolColor | undefined>();
  let when = $state('');
  let celsius = $state<number | null>(null);
  let tmethod = $state<(typeof METHODS)[number]>('axilar');
  let medName = $state('');
  let medDose = $state('');
  let medUnit = $state('');
  let observation = $state('');
  let file = $state<File | null>(null);

  function openSheet(k: Kind) {
    err = '';
    color = undefined;
    when = toLocalInput(Date.now());
    celsius = null;
    medName = medDose = medUnit = observation = '';
    tmethod = 'axilar';
    file = null;
    sheet = k;
  }
  async function submit(fn: () => Promise<void>) {
    err = '';
    try {
      await fn();
      sheet = null;
    } catch {
      err = t('common.error');
    }
  }
  const at = () => new Date(when).getTime();

  const saveDiaper = (pee: boolean, poop: boolean) =>
    submit(async () => {
      const repo = await getRepo();
      const ev = await repo.addEvent('diaper', { pee, poop, ...(poop && color ? { color } : {}) });
      notify(t('baby.saved'), () => repo.deleteEvent(ev.id));
    });
  const saveCord = (status: (typeof STATUSES)[number]) =>
    submit(async () => {
      const repo = await getRepo();
      const ev = await repo.addEvent('umbilical', { status });
      notify(t('baby.saved'), () => repo.deleteEvent(ev.id));
    });
  const saveTemp = (e: SubmitEvent) => {
    e.preventDefault();
    return submit(async () => {
      const repo = await getRepo();
      const ev = await repo.addEvent('temperature', { celsius: Number(celsius ?? NaN), method: tmethod }, { startedAt: at() });
      notify(t('baby.saved'), () => repo.deleteEvent(ev.id));
    });
  };
  const saveMed = (e: SubmitEvent) => {
    e.preventDefault();
    return submit(async () => {
      const repo = await getRepo();
      const ev = await repo.addEvent('medication', { name: medName.trim(), dose: medDose.trim(), unit: medUnit.trim() }, { startedAt: at() });
      notify(t('baby.saved'), () => repo.deleteEvent(ev.id));
    });
  };
  const saveJaundice = (e: SubmitEvent) => {
    e.preventDefault();
    return submit(async () => {
      const repo = await getRepo();
      const photo_id = file ? await repo.savePhoto(await downscale(file)) : undefined;
      try {
        const ev = await repo.addEvent('jaundice_check', { observation: observation.trim(), ...(photo_id ? { photo_id } : {}) }, { startedAt: at() });
        notify(t('baby.saved'), async () => {
          await repo.deleteEvent(ev.id);
          if (photo_id) await repo.deletePhoto(photo_id);
        });
      } catch (x) {
        if (photo_id) await repo.deletePhoto(photo_id);
        throw x;
      }
    });
  };
</script>

<!-- sticky: the buttons are below the fold on phones, the alert must stay visible after saving -->
<div class="alerts">
  {#if topErr}<div class="alert" role="alert">{topErr}</div>{/if}
  {#each alerts as a (a)}
    <div class="alert" role="alert">{t(a === 'fever' ? 'alert.fever' : 'alert.stool')}</div>
  {/each}
</div>

<div class="cards">
  <section>
    <h2>{t('baby.last_feeding')}</h2>
    {#if lastFeed?.type === 'feeding'}
      <p class="big">{describe(lastFeed)}</p>
      {#if openFeed}
        <p>{t('baby.in_progress')} <span role="timer">{fmtDuration(clock.now - openFeed.started_at)}</span></p>
      {:else}
        <p>{ago(clock.now - lastFeed.started_at)}</p>
      {/if}
    {:else}<p>{t('baby.never')}</p>{/if}
  </section>
  <section>
    <h2>{t('baby.last_diaper')}</h2>
    {#if lastDiaper}
      <p class="big">{describe(lastDiaper)}</p>
      <p>{ago(clock.now - lastDiaper.started_at)}</p>
    {:else}<p>{t('baby.never')}</p>{/if}
    <p>{t('baby.diapers_today', { n: diapersToday.value.length })}</p>
  </section>
  <section>
    <h2>{t('baby.sleep')}</h2>
    {#if openSleep}
      <p class="big">{t('baby.in_progress')}</p>
      <p><span role="timer">{fmtDuration(clock.now - openSleep.started_at)}</span></p>
    {:else if lastSleep}
      <p>{ago(clock.now - (lastSleep.ended_at ?? lastSleep.started_at))}</p>
    {:else}<p>{t('baby.never')}</p>{/if}
  </section>
</div>

<div class="actions">
  <button class="act" class:on={!!openFeed} onclick={toggleFeeding}>
    {openFeed ? t('baby.feeding_stop') : t('baby.feeding')}
    {#if openFeed}<span role="timer">{fmtDuration(clock.now - openFeed.started_at)}</span>{/if}
  </button>
  <button class="act" onclick={() => openSheet('diaper')}>{t('baby.diaper')}</button>
  <button class="act" class:on={!!openSleep} onclick={toggleSleep}>
    {openSleep ? t('baby.sleep_stop') : t('baby.sleep_start')}
    {#if openSleep}<span role="timer">{fmtDuration(clock.now - openSleep.started_at)}</span>{/if}
  </button>
  <button class="act" onclick={() => openSheet('temperature')}>{t('baby.temperature')}</button>
  <button class="act" onclick={() => openSheet('medication')}>{t('baby.medication')}</button>
</div>

{#if openFeed && feedData}
  <div class="opts chips">
    <button aria-pressed={feedData.method === 'breast'} onclick={() => setMethod('breast')}>{t('baby.breast')}</button>
    <button aria-pressed={feedData.method === 'bottle'} onclick={() => setMethod('bottle')}>{t('baby.bottle')}</button>
    {#if feedData.method === 'breast'}
      {#each ['L', 'R', 'both'] as const as s (s)}
        <button aria-pressed={feedData.side === s} onclick={() => setSide(s)}>{t(`baby.side_${s}`)}</button>
      {/each}
    {:else}
      <label>{t('baby.ml')} <input type="number" inputmode="numeric" min="1" max="1000" value={feedData.ml ?? ''} onchange={(e) => setMl(e.currentTarget.value)} /></label>
    {/if}
  </div>
{/if}

<div class="small">
  <button onclick={() => openSheet('umbilical')}>{t('baby.umbilical')}</button>
  <button onclick={() => openSheet('jaundice')}>{t('baby.jaundice')}</button>
</div>

<Sheet bind:open={() => sheet !== null, (v) => { if (!v) sheet = null; }} title={sheet ? t(sheet === 'jaundice' ? 'baby.jaundice' : `baby.${sheet}`) : ''}>
  {#if err}<p role="alert">{err}</p>{/if}
  {#if sheet === 'diaper'}
    <p>{t('baby.stool_color')}</p>
    <div class="opts chips">
      {#each STOOL_COLORS as c (c)}
        <button aria-pressed={color === c} onclick={() => (color = color === c ? undefined : c)}>{t(`color.${c}`)}</button>
      {/each}
    </div>
    <div class="opts">
      <button onclick={() => saveDiaper(true, false)}>{t('baby.pee')}</button>
      <button onclick={() => saveDiaper(false, true)}>{t('baby.poop')}</button>
      <button onclick={() => saveDiaper(true, true)}>{t('baby.both')}</button>
    </div>
  {:else if sheet === 'umbilical'}
    <div class="opts">
      {#each STATUSES as s (s)}<button onclick={() => saveCord(s)}>{t(`baby.cord_${s}`)}</button>{/each}
    </div>
  {:else if sheet === 'temperature'}
    <form onsubmit={saveTemp}>
      <label>{t('baby.celsius')} <input type="number" inputmode="decimal" step="0.1" min="30" max="45" bind:value={celsius} required /></label>
      <label>{t('baby.method')}
        <select bind:value={tmethod}>{#each METHODS as m (m)}<option value={m}>{t(`baby.m_${m}`)}</option>{/each}</select>
      </label>
      <label>{t('baby.when')} <input type="datetime-local" bind:value={when} required /></label>
      <button class="primary">{t('common.save')}</button>
    </form>
  {:else if sheet === 'medication'}
    <form onsubmit={saveMed}>
      <label>{t('baby.med_name')} <input bind:value={medName} maxlength="100" required /></label>
      <label>{t('baby.med_dose')} <input bind:value={medDose} maxlength="50" required /></label>
      <label>{t('baby.med_unit')} <input bind:value={medUnit} maxlength="20" required /></label>
      <label>{t('baby.when')} <input type="datetime-local" bind:value={when} required /></label>
      <button class="primary">{t('common.save')}</button>
    </form>
  {:else if sheet === 'jaundice'}
    <form onsubmit={saveJaundice}>
      <label>{t('baby.photo')}
        <input type="file" accept="image/*" capture="environment" onchange={(e) => (file = e.currentTarget.files?.[0] ?? null)} />
      </label>
      <label>{t('baby.observation')} <textarea bind:value={observation} maxlength="500" required></textarea></label>
      <label>{t('baby.when')} <input type="datetime-local" bind:value={when} required /></label>
      <button class="primary">{t('common.save')}</button>
    </form>
  {/if}
</Sheet>

{#if toast}
  {#key toast.id}
    <Toast message={toast.msg} onundo={() => void toast?.undo()} onclose={() => (toast = null)} />
  {/key}
{/if}

<style>
  .alerts { position: sticky; top: 0; z-index: 5; }
  .alert { background: #b91c1c; color: #fff; padding: 0.75rem 1rem; border-radius: 0.75rem; font-weight: 600; margin-bottom: 0.75rem; }
  .cards { display: grid; gap: 0.5rem; margin-bottom: 1rem; }
  .cards section { background: var(--surface); border-radius: 0.75rem; padding: 0.5rem 1rem; }
  .cards h2 { font-size: 0.9rem; margin: 0; color: var(--muted); }
  .cards p { margin: 0.1rem 0; }
  .big { font-size: 1.2rem; font-weight: 600; }
  .actions { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
  .act { min-height: 6rem; border: 0; border-radius: 1rem; background: var(--surface); color: var(--text); font-size: 1.3rem; font-weight: 600;
    outline: 2px solid var(--accent); display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .act.on { background: var(--accent); color: #111; }
  .act:last-child { grid-column: span 2; }
  .opts { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin-top: 0.75rem; }
  .opts button { min-height: var(--tap); padding: 0 1rem; font-size: 1rem; }
  .opts button[aria-pressed='true'] { background: var(--accent); color: #111; }
  .opts input { width: 6rem; min-height: var(--tap); font-size: 1rem; }
  .small { display: flex; gap: 0.75rem; margin-top: 1rem; }
  .small button { flex: 1; min-height: var(--tap); font-size: 1rem; }
</style>
