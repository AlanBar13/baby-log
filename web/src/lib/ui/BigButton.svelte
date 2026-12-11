<script lang="ts">
  import Icon, { type IconName } from './Icon.svelte';

  let { label, icon, onclick, active, detail, tone }: {
    label: string;
    icon: IconName;
    onclick?: () => void;
    active?: boolean;
    detail?: string;
    tone?: 'feeding' | 'diaper' | 'sleep' | 'medication' | 'temperature';
  } = $props();
</script>

<button type="button" class="glass big" class:active {onclick}
  style:--tone={tone ? `var(--color-${tone})` : undefined}>
  <span class="ico"><Icon name={icon} size={56} /></span>
  <span class="label">{label}</span>
  {#if detail}<span class="detail">{detail}</span>{/if}
</button>

<style>
  .big {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-2);
    min-height: var(--big-button-h); width: 100%; padding: var(--space-3) var(--space-1);
    border-radius: var(--radius-lg); color: var(--color-text); font: inherit; cursor: pointer;
    transition: transform var(--dur-fast) var(--ease);
  }
  /* night (05-modo-noche): every icon amber; by day the category color helps scanning */
  .ico { color: light-dark(var(--tone, var(--color-text-muted)), var(--color-accent)); filter: var(--icon-glow); display: flex; }
  .active { box-shadow: inset 0 0 0 2px var(--color-accent), var(--glass-shadow); }
  .active .ico { color: var(--color-accent); }
  .label { font-size: var(--text-md); font-weight: var(--weight-medium); }
  .detail { font-family: var(--font-num); font-size: var(--text-sm); color: var(--color-text-muted); }
  .big:active { transform: scale(0.97); }
  .big:focus-visible { outline: 3px solid var(--color-focus); outline-offset: 2px; }
  @media (prefers-reduced-motion: reduce) {
    .big { transition: none; }
    .big:active { transform: none; }
  }
</style>
