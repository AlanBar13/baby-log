<script lang="ts">
  import { STOOL_COLORS, type EventData, type StoolColor } from '@babylog/schema';
  import { t } from '../i18n/es-MX';
  import { getRepo } from '../repo';
  import { ago, describe, eventAlert, nextSide } from '../baby/format';
  import { downscale } from '../baby/photo';
  import { fmtDuration, toLocalInput } from '../pregnancy/format';
  import { live, ticker } from './live.svelte';
  import BigButton from './BigButton.svelte';
  import Icon from './Icon.svelte';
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

<h1 class="name">{session.value?.baby.name ?? ''}</h1>

<!-- sticky: the buttons are below the fold on phones, the alert must stay visible after saving -->
<div class="alerts">
  {#if topErr}<div class="alert" role="alert">{topErr}</div>{/if}
  {#each alerts as a (a)}
    <div class="alert" role="alert">{t(a === 'fever' ? 'alert.fever' : 'alert.stool')}</div>
  {/each}
</div>

<div class="cards">
  <section class="glass card">
    <h2><Icon name="bottle" size={20} /> {t('baby.last_feeding')}</h2>
    {#if lastFeed?.type === 'feeding'}
      <p class="big">{describe(lastFeed)}</p>
      {#if openFeed}
        <p class="muted">{t('baby.in_progress')} <span role="timer">{fmtDuration(clock.now - openFeed.started_at)}</span></p>
      {:else}
        <p class="muted">{ago(clock.now - lastFeed.started_at)}</p>
      {/if}
    {:else}<p class="muted">{t('baby.never')}</p>{/if}
  </section>
  <section class="glass card">
    <h2 style:--tone="var(--color-diaper)"><Icon name="diaper" size={20} /> {t('baby.last_diaper')}</h2>
    {#if lastDiaper}
      <p class="big">{describe(lastDiaper)}</p>
      <p class="muted">{ago(clock.now - lastDiaper.started_at)}</p>
    {:else}<p class="muted">{t('baby.never')}</p>{/if}
    <p class="muted">{t('baby.diapers_today', { n: diapersToday.value.length })}</p>
  </section>
  <section class="glass card">
    <h2 style:--tone="var(--color-sleep)"><Icon name="moon" size={20} /> {t('baby.sleep')}</h2>
    {#if openSleep}
      <p class="big">{t('baby.in_progress')}</p>
      <p class="muted"><span role="timer">{fmtDuration(clock.now - openSleep.started_at)}</span></p>
    {:else if lastSleep}
      <p class="muted">{ago(clock.now - (lastSleep.ended_at ?? lastSleep.started_at))}</p>
    {:else}<p class="muted">{t('baby.never')}</p>{/if}
  </section>
</div>

<!-- no `detail` on BigButton: the timer would become part of the accessible name (e2e matches it exactly); the cards above show it -->
<div class="actions">
  <BigButton icon="bottle" tone="feeding" active={!!openFeed} label={openFeed ? t('baby.feeding_stop') : t('baby.feeding')} onclick={toggleFeeding} />
  <BigButton icon="diaper" tone="diaper" label={t('baby.diaper')} onclick={() => openSheet('diaper')} />
  <BigButton icon="moon" tone="sleep" active={!!openSleep} label={openSleep ? t('baby.sleep_stop') : t('baby.sleep_start')} onclick={toggleSleep} />
  <BigButton icon="thermometer" tone="temperature" label={t('baby.temperature')} onclick={() => openSheet('temperature')} />
  <BigButton icon="dropper" tone="medication" label={t('baby.medication')} onclick={() => openSheet('medication')} />
  <BigButton icon="more" label={t('baby.umbilical')} onclick={() => openSheet('umbilical')} />
  <BigButton icon="more" label={t('baby.jaundice')} onclick={() => openSheet('jaundice')} />
</div>

{#if openFeed && feedData}
  <div class="opts chips glass card">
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
  .name { font-size: var(--text-display); margin: var(--space-2) 0 var(--space-4); }
  .alerts { position: sticky; top: 0; z-index: 5; }
  .alert { background: var(--color-danger-soft); color: var(--color-danger); padding: var(--space-3) var(--space-4); border-radius: var(--radius-md); font-weight: var(--weight-bold); margin-bottom: var(--space-3); }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-2); margin-bottom: var(--space-4); }
  .cards section { padding: var(--space-3); min-width: 0; }
  .cards h2 { display: flex; align-items: center; gap: var(--space-1); font-size: var(--text-sm); margin: 0 0 var(--space-1); color: var(--color-text); }
  .cards h2 :global(svg) { color: var(--tone, var(--color-feeding)); flex: none; }
  .cards p { margin: var(--space-1) 0; font-size: var(--text-sm); }
  .cards p.big { font-size: var(--text-md); font-weight: var(--weight-bold); }
  .actions { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-3); }
  .opts { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; margin-top: var(--space-3); }
  .opts.card { margin-bottom: var(--space-3); }
  .opts input { width: 6rem; }
</style>
