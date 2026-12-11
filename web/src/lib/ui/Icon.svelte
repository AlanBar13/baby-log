<script module lang="ts">
  export type IconName =
    | 'bottle' | 'diaper' | 'moon' | 'thermometer' | 'dropper' | 'more' | 'home'
    | 'list' | 'heart-pulse' | 'gear' | 'plus' | 'footprints' | 'calendar' | 'bell' | 'timer';
</script>

<script lang="ts">
  let { name, size = 24 }: { name: IconName; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
  {#if name === 'bottle'}
    <path d="M10 4.5C10 3 10.9 2 12 2s2 1 2 2.5M8.5 4.5h7V7h-7zM9 7l-1 3v9.5A2.5 2.5 0 0 0 10.5 22h3a2.5 2.5 0 0 0 2.5-2.5V10l-1-3M8 12.5h3M8 16h3" />
  {:else if name === 'diaper'}
    <path d="M3 5h18v4H3zM3 9c0 6 4 10 9 10s9-4 9-10M3 9c3 0 5 2 5.5 5M21 9c-3 0-5 2-5.5 5" />
  {:else if name === 'moon'}
    <path d="M20 14.500A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.500z" />
  {:else if name === 'thermometer'}
    <path d="M14 14.800V5a2 2 0 0 0-4 0v9.800a4 4 0 1 0 4 0zM12 9v7" />
  {:else if name === 'dropper'}
    <path d="m2 22 1-1h3l9-9M3 21v-3l9-9M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4z" />
  {:else if name === 'more'}
    <circle cx="12" cy="12" r="9.5" /><path d="M8 12h.01M12 12h.01M16 12h.01" stroke-width="2.5" />
  {:else if name === 'home'}
    <path d="M3 11.5 12 4l9 7.500M5.5 10v10h13V10M10 20v-6h4v6" />
  {:else if name === 'list'}
    <path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01" />
  {:else if name === 'heart-pulse'}
    <path d="M12 20.500S3 15 3 8.800A4.8 4.8 0 0 1 12 6.500a4.8 4.8 0 0 1 9 2.300c0 6.2-9 11.7-9 11.700zM6 12h3l1.5-2.5 3 5L15 12h3" />
  {:else if name === 'gear'}
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.500v2.500M12 19v2.500M2.5 12H5M19 12h2.500M5.3 5.300l1.8 1.800M16.9 16.900l1.8 1.800M5.3 18.700l1.8-1.800M16.9 7.100l1.8-1.8" />
    <circle cx="12" cy="12" r="6.5" />
  {:else if name === 'plus'}
    <path d="M12 5v14M5 12h14" />
  {:else if name === 'footprints'}
    <path d="M8 3c2 0 3 2 3 4.500S10 11 8 11 5 9.5 5 7s1-4 3-4zM6 14h4v1.500a2 2 0 0 1-4 0zM16 9c2 0 3 2 3 4.500S18 17 16 17s-3-1.5-3-4 1-4 3-4zM14 20h4v.5a2 2 0 0 1-4 0z" />
  {:else if name === 'calendar'}
    <path d="M4 6.500a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v3M16 3v3" />
  {:else if name === 'bell'}
    <path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15zM10 21h4" />
  {:else if name === 'timer'}
    <circle cx="12" cy="13.500" r="7.500" /><path d="M12 13.500V9.500M9.500 2.500h5M12 2.500v3.500M18.500 6.500l1.300-1.300" />
  {/if}
</svg>
