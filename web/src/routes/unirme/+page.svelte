<script lang="ts">
  import { onMount } from 'svelte';
  import type { Member } from '@babylog/schema';
  import { t, type MessageKey } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { ApiError, createHttpTransport, getSync } from '../../lib/sync';

  const COLORS = ['#e57373', '#f2c94c', '#4ade80', '#4fc3f7', '#9575cd', '#f06292'];
  let code = $state('');
  let deviceName = $state('Mi celular');
  let step = $state<'code' | 'pull' | 'who'>('code');
  let busy = $state(false);
  let error = $state<MessageKey | null>(null);
  let members = $state<Member[]>([]);
  let isNew = $state(false);
  let name = $state('');
  let role = $state<Member['role']>('parent');
  let color = $state(COLORS[0]);

  const clean = (s: string) => s.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();

  // Redeem already happened (token + pending join): only the pull is repeated, never the redeem.
  async function pullThenWho() {
    step = 'pull';
    busy = true;
    error = null;
    try {
      const sync = await getSync();
      await sync.syncNow(); // never throws: failures land in status
      if (sync.status.get().state !== 'idle') { error = 'join.err_sync'; return; }
      members = await (await getRepo()).listMembers();
      step = 'who';
    } catch {
      error = 'join.err_sync';
    } finally {
      busy = false;
    }
  }

  async function join(e?: Event) {
    e?.preventDefault();
    const c = clean(code);
    if (c.length !== 8) { error = 'join.err_invalid'; return; }
    busy = true;
    error = null;
    try {
      const repo = await getRepo();
      const transport = createHttpTransport(location.origin, async () => null);
      let res;
      try {
        res = await transport.redeem({ code: c, device_id: repo.deviceId, device_name: deviceName.trim() || 'Mi celular' });
      } catch (err) {
        error = err instanceof ApiError ? (err.status === 429 ? 'join.err_rate' : 'join.err_invalid') : 'join.err_offline';
        return;
      }
      await repo.setSyncState({ token: res.token, householdId: res.household_id });
      await repo.beginJoin(res.household_id);
      await pullThenWho();
    } catch {
      error = 'join.err_sync';
    } finally {
      busy = false;
    }
  }

  async function finish(choice: Parameters<Awaited<ReturnType<typeof getRepo>>['completeJoin']>[0]) {
    busy = true;
    try {
      await (await getRepo()).completeJoin(choice);
      location.assign('/'); // reload: the layout loads the session and starts sync
    } catch {
      error = 'join.err_sync';
      busy = false;
    }
  }

  onMount(async () => {
    const repo = await getRepo();
    if (await repo.getPendingJoin()) {
      if ((await repo.getSyncState()).token) return pullThenWho();
      members = await repo.listMembers(); // restore-from-backup flow: data is already local
      step = 'who';
      return;
    }
    const hash = clean(location.hash);
    if (hash) {
      code = hash;
      history.replaceState(null, '', location.pathname);
      await join();
    }
  });
</script>

<main>
  <h1>{t('join.title')}</h1>
  {#if step === 'code'}
    <form class="glass card" onsubmit={join}>
      <label>{t('join.code')}
        <input class="code" bind:value={code} maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" inputmode="text" />
      </label>
      <p class="hint">{t('join.code_hint')}</p>
      <label>{t('sync.device_name')} <input bind:value={deviceName} /></label>
      <button class="primary" disabled={busy}>{busy ? t('join.working') : t('join.submit')}</button>
    </form>
    <a class="back" href="/">{t('join.back')}</a>
  {:else if step === 'pull'}
    <p role="status">{t('join.working')}</p>
    {#if error}<button class="primary" disabled={busy} onclick={pullThenWho}>{t('join.retry')}</button>{/if}
  {:else}
    <h2>{t('join.who')}</h2>
    {#if !isNew}
      <div class="list">
        {#each members as m (m.id)}
          <button class="big" disabled={busy} onclick={() => finish({ memberId: m.id })}>
            <span class="dot" style:background={m.color}></span>{m.display_name}
          </button>
        {/each}
        <button class="big" disabled={busy} onclick={() => (isNew = true)}>{t('join.someone_new')}</button>
      </div>
    {:else}
      <form class="glass card" onsubmit={(e) => { e.preventDefault(); void finish({ newMember: { display_name: name.trim(), role, color } }); }}>
        <label>{t('onb.member')} <input bind:value={name} required /></label>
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
        <button class="primary" disabled={busy}>{t('join.new_submit')}</button>
      </form>
    {/if}
  {/if}
  <p role="alert" aria-live="assertive" class="err">{error ? t(error) : ''}</p>
</main>

<style>
  main { max-width: 40rem; margin: 0 auto; padding: var(--space-4) var(--space-4) calc(var(--tabbar-h) + env(safe-area-inset-bottom) + var(--space-6)); }
  form, .list { display: flex; flex-direction: column; gap: var(--space-4); }
  label { display: flex; flex-direction: column; gap: var(--space-1); }
  .opt { flex-direction: row; align-items: center; min-height: var(--tap-min); gap: var(--space-2); }
  .code { font-size: var(--text-xl); letter-spacing: 0.2em; text-transform: uppercase; text-align: center; }
  .colors { display: flex; gap: var(--space-2); flex-wrap: wrap; }
  .sw { width: var(--tap-min); height: var(--tap-min); padding: 0; border-radius: 50%; border: 3px solid transparent; }
  .sw.sel { border-color: var(--color-text); }
  .big { justify-content: flex-start; gap: var(--space-4); min-height: 4rem; font-size: var(--text-lg); border-radius: var(--radius-md); }
  .dot { width: 1.5rem; height: 1.5rem; border-radius: 50%; flex: none; }
  .hint { margin: 0; }
  .err { color: var(--color-danger); font-weight: var(--weight-bold); min-height: 1.5rem; }
  .back { display: inline-flex; align-items: center; margin-top: var(--space-4); }
</style>
