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
  <button type="button" onclick={() => { onundo(); onclose(); }}>{t('baby.undo')}</button>
</div>

<style>
  .toast { position: fixed; left: 0.5rem; right: 0.5rem; bottom: 4.5rem; z-index: 20; max-width: 36rem; margin: 0 auto; display: flex; justify-content: space-between;
    align-items: center; gap: 1rem; padding: 0.5rem 1rem; border-radius: 0.75rem; background: var(--text); color: var(--bg); }
  button { background: transparent; border: 0; color: inherit; font-weight: 700; font-size: 1rem; text-decoration: underline; }
</style>
