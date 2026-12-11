<script lang="ts">
  import type { Snippet } from 'svelte';

  let { selected, tone = 'default', onclick, children }: {
    selected?: boolean;
    tone?: 'default' | 'celebrate' | 'danger';
    onclick?: () => void;
    children: Snippet;
  } = $props();
</script>

<button type="button" class="glass pill {tone}" class:selected aria-pressed={selected === undefined ? undefined : selected} {onclick}>
  {@render children()}
</button>

<style>
  .pill {
    min-height: var(--tap-min); padding: 0 var(--space-5); border-radius: var(--radius-pill);
    font: inherit; font-size: var(--text-md); color: var(--color-text); cursor: pointer;
    transition: transform var(--dur-fast) var(--ease);
  }
  .pill.selected { background: var(--color-accent-soft); color: var(--color-on-accent-soft); font-weight: var(--weight-bold); }
  .celebrate { background: var(--color-celebrate); }
  .danger { background: var(--color-danger-soft); color: var(--color-danger); }
  .pill:active { transform: scale(0.97); }
  .pill:focus-visible { outline: 3px solid var(--color-focus); outline-offset: 2px; }
  @media (prefers-reduced-motion: reduce) { .pill { transition: none; } .pill:active { transform: none; } }
</style>
