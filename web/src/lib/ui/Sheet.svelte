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
  dialog { width: min(100% - 1rem, 36rem); margin: auto auto 0.5rem; border: 0; border-radius: 1rem; padding: 1rem; background: var(--surface); color: var(--text); max-height: 90vh; }
  dialog::backdrop { background: rgb(0 0 0 / 0.6); }
  header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
  h2 { margin: 0; font-size: 1.2rem; }
  dialog :global(label) { display: grid; gap: 0.25rem; margin-block: 0.75rem; }
  dialog :global(input), dialog :global(select), dialog :global(textarea) { min-height: var(--tap); font-size: 1rem; box-sizing: border-box; }
  dialog :global(.opts) { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-block: 0.75rem; }
  dialog :global(.opts button) { flex: 1; min-height: 4rem; font-size: 1.1rem; }
  dialog :global(.opts.chips button) { min-height: var(--tap); font-size: 1rem; }
  dialog :global(button[aria-pressed='true']) { background: var(--accent); color: #111; }
  dialog :global(.primary) { width: 100%; min-height: var(--tap); }
</style>
