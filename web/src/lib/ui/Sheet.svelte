<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '../i18n/es-MX';

  let { open = $bindable(false), title, children }: { open: boolean; title: string; children: Snippet } = $props();
  let dlg: HTMLDialogElement;

  $effect(() => {
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  });
</script>

<!-- children render only while open so forms start fresh (e.g. "now" defaults) -->
<dialog bind:this={dlg} onclose={() => (open = false)} onclick={(e) => { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) open = false; }}>
  {#if open}
    <header><h2>{title}</h2><button type="button" onclick={() => (open = false)}>{t('common.close')}</button></header>
    {@render children()}
  {/if}
</dialog>

<style>
  dialog { width: min(100% - 1rem, 36rem); margin: auto auto var(--space-2); padding: var(--space-4); box-sizing: border-box;
    background: var(--glass-bg-solid); color: var(--color-text); border: 1px solid var(--glass-border);
    border-radius: var(--radius-lg); box-shadow: var(--glass-shadow); max-height: 90vh; }
  dialog::backdrop { background: rgb(0 0 0 / 0.45); }
  header { display: flex; justify-content: space-between; align-items: center; gap: var(--space-4); }
  h2 { margin: 0; }
  dialog :global(label) { display: grid; gap: var(--space-1); margin-block: var(--space-3); }
  dialog :global(.opts) { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-block: var(--space-3); }
  dialog :global(.opts button) { flex: 1; min-height: 4rem; font-size: var(--text-lg); border-radius: var(--radius-md); }
  dialog :global(.opts.chips button) { min-height: var(--tap-min); font-size: var(--text-md); border-radius: var(--radius-pill); }
  dialog :global(.primary) { width: 100%; }
</style>
