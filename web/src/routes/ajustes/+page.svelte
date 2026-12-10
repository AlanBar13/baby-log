<script lang="ts">
  import { renderSVG } from 'uqr';
  import { t } from '../../lib/i18n/es-MX';
  import { getRepo } from '../../lib/repo';
  import { ApiError, createHttpTransport, getSync } from '../../lib/sync';
  import type { Transport } from '../../lib/sync/transport';
  import IosInstallGuide from '../../lib/ui/IosInstallGuide.svelte';
  import { live, ticker } from '../../lib/ui/live.svelte';
  import { ago, initSync, syncUi } from '../../lib/ui/sync.svelte';

  type Device = Awaited<ReturnType<Transport['listDevices']>>['devices'][number];

  const session = live((r) => r.getSession(), null);
  const persistent = live((r) => Promise.resolve(r.persistent), true);
  const clock = ticker();

  const transport = createHttpTransport(location.origin, async () => (await (await getRepo()).getSyncState()).token);

  let deviceName = $state('');
  let setupToken = $state('');
  let msg = $state('');
  let busy = $state(false);
  let invite = $state<{ code: string; expires_at: number } | null>(null);
  let devices = $state<Device[]>([]);
  let importMsg = $state('');

  const nameDefault = $derived(t('sync.device_default', { name: session.value?.member.display_name ?? '' }));
  const stateKey = $derived(syncUi.token ? (`sync.state.${syncUi.status.state}` as const) : 'sync.state.off');
  const left = $derived(invite ? Math.max(0, Math.ceil((invite.expires_at - clock.now) / 1000)) : 0);
  const fmtCode = (c: string) => `${c.slice(0, 4)}-${c.slice(4)}`;

  async function run(f: () => Promise<void>) {
    busy = true;
    msg = '';
    try { await f(); } catch (e) { msg = e instanceof ApiError || e instanceof TypeError ? t('sync.connect_error') : t('sync.error'); }
    busy = false;
  }

  async function loadDevices() {
    devices = (await transport.listDevices()).devices;
  }

  // refresh the device list once connected
  $effect(() => {
    if (syncUi.token) void loadDevices().catch(() => {});
  });

  const connect = () => run(async () => {
    const s = session.value;
    if (!s) return;
    const repo = await getRepo();
    try {
      const { token } = await transport.createHousehold({
        household_id: s.household.id, device_id: repo.deviceId, device_name: deviceName.trim() || nameDefault,
        setupToken: setupToken.trim() || undefined
      });
      await repo.setSyncState({ token, householdId: s.household.id });
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) { msg = t('sync.setup_required'); return; }
      throw e;
    }
    await initSync();
  });

  const syncNow = () => run(async () => (await getSync()).syncNow());
  const newInvite = () => run(async () => { invite = await transport.invite(); });

  const revoke = (d: Device) => run(async () => {
    if (!confirm(t('sync.revoke_confirm', { name: d.name }))) return;
    await transport.revoke(d.device_id);
    if (d.current) {
      await (await getRepo()).setSyncState({ token: null });
      await initSync();
      invite = null;
      msg = t('sync.revoked_self');
    } else await loadDevices();
  });

  async function exportData() {
    const repo = await getRepo();
    const blob = new Blob([JSON.stringify(await repo.exportAll())], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `babylog-${new Date().toLocaleDateString('sv')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function importData(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const { applied } = await (await getRepo()).importFile(JSON.parse(await file.text()));
      importMsg = t('bak.imported', { n: applied });
    } catch {
      importMsg = t('bak.import_error');
    }
    input.value = '';
  }
</script>

<h1>{t('set.title')}</h1>
<p class="disclaimer">{t('disclaimer')}</p>
{#if session.value}
  <dl>
    <dt>{t('set.household')}</dt><dd>{session.value.household.name}</dd>
    <dt>{t('set.member')}</dt><dd>{session.value.member.display_name}</dd>
    <dt>{t('set.storage')}</dt><dd>{persistent.value ? t('set.persistent') : t('set.not_persistent')}</dd>
  </dl>

  <section>
    <h2>{t('sync.title')}</h2>
    <p role="status" aria-live="polite"><span class="dot" class:ok={syncUi.token && syncUi.status.state === 'idle'}></span>{t(stateKey)}</p>
    {#if !syncUi.token}
      <p>{t('sync.intro')}</p>
      <label>{t('sync.device_name')} <input bind:value={deviceName} placeholder={nameDefault} /></label>
      <details>
        <summary>{t('sync.advanced')}</summary>
        <label>{t('sync.setup_token')} <input bind:value={setupToken} autocomplete="off" /></label>
      </details>
      <button class="primary" disabled={busy} onclick={connect}>{t('sync.connect')}</button>
    {:else}
      <p>{syncUi.status.lastSyncedAt ? t('sync.last', { when: ago(syncUi.status.lastSyncedAt, clock.now) }) : t('sync.never')}</p>
      <button disabled={busy || syncUi.status.state === 'syncing'} onclick={syncNow}>{t('sync.now')}</button>

      <h3>{t('sync.add_device')}</h3>
      {#if !invite}
        <button class="primary" disabled={busy} onclick={newInvite}>{t('sync.add_device')}</button>
      {:else}
        <p>{t('sync.invite_hint')}</p>
        <p class="code" aria-label={fmtCode(invite.code)}>{fmtCode(invite.code)}</p>
        <div class="qr" role="img" aria-label={t('sync.qr_label')}>
          <!-- eslint-disable-next-line svelte/no-at-html-tags -- SVG generated locally by uqr from a server code -->
          {@html renderSVG(`${location.origin}/unirme#${invite.code}`)}
        </div>
        <p role="timer" aria-live="off">{left > 0 ? t('sync.invite_expires', { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` }) : t('sync.invite_expired')}</p>
        <button disabled={busy} onclick={newInvite}>{t('sync.invite_another')}</button>
      {/if}

      <h3>{t('sync.devices')}</h3>
      <ul>
        {#each devices.filter((d) => !d.revoked) as d (d.device_id)}
          <li>
            <div>
              <strong>{d.name}</strong>{#if d.current} <em>({t('sync.this_device')})</em>{/if}<br />
              <small>{d.last_seen_at === null ? t('sync.never_seen') : t('sync.last_seen', { when: ago(d.last_seen_at, clock.now) })}</small>
            </div>
            <button disabled={busy} onclick={() => revoke(d)}>{t('sync.revoke')}</button>
          </li>
        {/each}
      </ul>
    {/if}
    <p role="alert" aria-live="assertive" class="msg">{msg}</p>
  </section>

  <section>
    <a class="btn" href="/recordatorios">{t('rem.link')}</a>
  </section>
  <IosInstallGuide />

  <section>
    <h2>{t('bak.title')}</h2>
    <button onclick={exportData}>{t('bak.export')}</button>
    <p class="hint">{t('bak.import_hint')}</p>
    <label class="btn">{t('bak.import')}<input type="file" accept=".json,application/json" hidden onchange={importData} /></label>
    <p role="status" aria-live="polite">{importMsg}</p>
  </section>
{/if}

<style>
  .disclaimer, .hint { color: var(--muted); }
  dt { color: var(--muted); margin-top: 0.75rem; }
  dd { margin: 0; font-size: 1.1rem; }
  section { margin-top: 2rem; display: flex; flex-direction: column; gap: 0.75rem; }
  section :is(h2, h3, p) { margin: 0; }
  label { display: flex; flex-direction: column; gap: 0.25rem; }
  input:not([type='file']) { min-height: var(--tap); font-size: 1rem; padding: 0 0.5rem; }
  summary { min-height: var(--tap); display: flex; align-items: center; }
  .btn { text-decoration: none; }
  button, .btn { min-height: var(--tap); border-radius: 0.75rem; border: 1px solid var(--muted); background: var(--surface);
    color: var(--text); font-size: 1rem; display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .primary { background: var(--accent); color: #111; border: 0; font-weight: 600; }
  .dot { display: inline-block; width: 0.75rem; height: 0.75rem; border-radius: 50%; background: var(--warn); margin-right: 0.5rem; }
  .dot.ok { background: var(--ok); }
  .code { font-size: 2.25rem; font-weight: 700; letter-spacing: 0.15em; text-align: center; font-variant-numeric: tabular-nums; }
  .qr { background: #fff; padding: 0.5rem; border-radius: 0.5rem; width: 12rem; align-self: center; }
  .qr :global(svg) { display: block; width: 100%; height: auto; }
  ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.5rem; }
  li { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; }
  li button { padding: 0 1rem; }
  .msg { color: var(--warn); font-weight: 600; }
</style>
