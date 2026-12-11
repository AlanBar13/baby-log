<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';

  let { children, class: cls = '', ...rest }: HTMLAttributes<HTMLDivElement> & { children: Snippet } = $props();
</script>

<div {...rest} class="glass card {cls}">{@render children()}</div>

<style>
  .card { padding: var(--space-4); border-radius: var(--radius-md); }
</style>
