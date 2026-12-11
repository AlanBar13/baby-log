<script lang="ts">
  import { t } from '../i18n/es-MX';

  let { message, onundo, onclose }: { message: string; onundo: () => void; onclose: () => void } = $props();
  $effect(() => {
    const id = setTimeout(onclose, 5000);
    return () => clearTimeout(id);
  });
</script>

<div class="toast" role="status">
  <span>{message}</span>
  <button type="button" class="primary" onclick={() => { onundo(); onclose(); }}>{t('baby.undo')}</button>
</div>

<style>
  .toast { position: fixed; left: var(--space-2); right: var(--space-2); bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + var(--space-3));
    z-index: 40; max-width: 36rem; margin: 0 auto; display: flex; justify-content: space-between; align-items: center; gap: var(--space-4);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4); border-radius: var(--radius-pill);
    background: var(--glass-bg-solid); border: 1px solid var(--glass-border); box-shadow: var(--glass-shadow); color: var(--color-text); }
</style>
