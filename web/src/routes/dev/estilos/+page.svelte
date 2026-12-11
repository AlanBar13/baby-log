<script lang="ts">
  import BigButton from '../../../lib/ui/BigButton.svelte';
  import GlassCard from '../../../lib/ui/GlassCard.svelte';
  import Icon, { type IconName } from '../../../lib/ui/Icon.svelte';
  import Pill from '../../../lib/ui/Pill.svelte';
  import TabBar from '../../../lib/ui/TabBar.svelte';

  let theme = $state<'light' | 'dark' | undefined>(undefined);
  const themes = [
    { label: 'Sistema', value: undefined },
    { label: 'Día', value: 'light' as const },
    { label: 'Noche', value: 'dark' as const }
  ];

  const colors = [
    'bg', 'text', 'text-muted', 'accent', 'accent-soft', 'on-accent-soft', 'celebrate', 'danger', 'danger-soft',
    'focus', 'feeding', 'diaper', 'sleep', 'medication', 'temperature'
  ];
  const texts = ['display', 'xl', 'lg', 'md', 'sm', 'xs'];
  const spaces = [1, 2, 3, 4, 5, 6];
  const radii = ['sm', 'md', 'lg', 'pill'];

  type Tone = 'feeding' | 'diaper' | 'sleep' | 'medication' | 'temperature';
  const tiles: { label: string; icon: IconName; tone?: Tone; detail?: string }[] = [
    { label: 'Toma', icon: 'bottle', tone: 'feeding' },
    { label: 'Pañal', icon: 'diaper', tone: 'diaper' },
    { label: 'Sueño', icon: 'moon', tone: 'sleep', detail: '32 min' },
    { label: 'Temperatura', icon: 'thermometer', tone: 'temperature' },
    { label: 'Medicamento', icon: 'dropper', tone: 'medication' },
    { label: 'Más', icon: 'more' }
  ];
  let on = $state<Record<string, boolean>>({ Sueño: true });

  let day = $state('Hoy');
  let measure = $state('Peso');

  const tabs: { href: string; label: string; icon: IconName }[] = [
    { href: '/', label: 'Inicio', icon: 'home' },
    { href: '/hoy', label: 'Línea de tiempo', icon: 'list' },
    { href: '/dev/estilos', label: 'Salud', icon: 'heart-pulse' },
    { href: '/ajustes', label: 'Ajustes', icon: 'gear' }
  ];
  const contractions = [['09:45', '1:10', '8 min'], ['09:37', '1:05', '9 min'], ['09:28', '0:58', '10 min']];
</script>

<svelte:head><title>Estilos</title></svelte:head>

<div class="app-bg" data-theme={theme}>
  <div class="wrap">
    <h1>Estilos</h1>
    <div role="group" class="segmented" aria-label="Tema">
      {#each themes as th (th.label)}
        <Pill selected={theme === th.value} onclick={() => (theme = th.value)}>{th.label}</Pill>
      {/each}
    </div>

    <section>
      <h2>Colores</h2>
      <div class="swatches">
        {#each colors as c (c)}
          <div class="sw"><span class="chip" style:background="var(--color-{c})"></span><code>--color-{c}</code></div>
        {/each}
      </div>
    </section>

    <section>
      <h2>Tipografía</h2>
      {#each texts as s (s)}
        <div style:font-size="var(--text-{s})" style:font-weight={s === 'display' ? 'var(--weight-bold)' : undefined}>{s === 'display' ? 'Axel' : `Texto ${s}`}</div>
      {/each}
      <div class="num">00:00</div>
    </section>

    <section>
      <h2>Radios, sombras y espaciado</h2>
      <div class="row">
        {#each radii as r (r)}<div class="glass box" style:border-radius="var(--radius-{r})">{r}</div>{/each}
      </div>
      <div class="row">
        {#each spaces as s (s)}<div class="sp" style:width="var(--space-{s})" style:height="var(--space-{s})" title="space-{s}"></div>{/each}
      </div>
    </section>

    <section>
      <h2>Tarjeta de vidrio</h2>
      <div class="grid3">
        <GlassCard><Icon name="bottle" /><div class="t">Última toma</div><small>hace 2 h 10 min · Izq</small></GlassCard>
        <GlassCard><Icon name="diaper" /><div class="t">Último pañal</div><small>hace 45 min</small></GlassCard>
        <GlassCard><Icon name="moon" /><div class="t">Durmiendo</div><small>32 min</small></GlassCard>
      </div>
      <GlassCard class="wide">
        {#each contractions as [time, dur, gap] (time)}
          <div class="crow"><b>{time}</b><span>{dur}</span><span>{gap}</span></div>
        {/each}
      </GlassCard>
    </section>

    <section>
      <h2>Botón grande</h2>
      <div class="grid3">
        {#each tiles as b (b.label)}
          <BigButton label={b.label} icon={b.icon} tone={b.tone} detail={b.detail} active={!!on[b.label]}
            onclick={() => (on[b.label] = !on[b.label])} />
        {/each}
      </div>
    </section>

    <section>
      <h2>Pastilla</h2>
      <div class="row">
        {#each ['Ayer', 'Hoy', 'Mañana'] as d (d)}<Pill selected={day === d} onclick={() => (day = d)}>{d}</Pill>{/each}
      </div>
      <div role="group" class="segmented" aria-label="Medida">
        {#each ['Peso', 'Talla', 'Cabeza'] as m (m)}<Pill selected={measure === m} onclick={() => (measure = m)}>{m}</Pill>{/each}
      </div>
      <div class="row">
        <Pill tone="celebrate">¡Ya nació!</Pill>
        <Pill tone="danger">Borrar</Pill>
      </div>
    </section>

    <section>
      <h2>Barra de pestañas</h2>
      <TabBar items={tabs} label="Navegación de ejemplo" />
      <p><small>Se muestra en línea (no fija) para poder inspeccionarla.</small></p>
    </section>

    <p><small>Sin soporte de backdrop-filter o con transparencia reducida, las tarjetas usan fondo sólido.</small></p>
  </div>
</div>

<style>
  .app-bg { min-height: 100dvh; }
  .wrap { max-width: 28rem; margin: 0 auto; padding: var(--space-4); display: flex; flex-direction: column; gap: var(--space-6); }
  h1, h2, p { margin: 0; }
  h2 { font-size: var(--text-lg); margin-bottom: var(--space-3); }
  .segmented { display: flex; gap: var(--space-1); }
  .row { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; margin-bottom: var(--space-3); }
  .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-3); margin-bottom: var(--space-3); }
  .swatches { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
  .sw { display: flex; align-items: center; gap: var(--space-2); font-size: var(--text-xs); }
  .chip { width: 28px; height: 28px; border-radius: var(--radius-sm); border: 1px solid var(--glass-border); flex: none; }
  .num { font-family: var(--font-num); font-size: var(--text-display); font-variant-numeric: tabular-nums; }
  .box { padding: var(--space-3) var(--space-4); font-size: var(--text-sm); }
  .sp { background: var(--color-accent); }
  .t { font-weight: var(--weight-medium); margin-top: var(--space-2); }
  small { font-size: var(--text-xs); color: var(--color-text-muted); }
  .crow { display: flex; justify-content: space-between; padding: var(--space-2) 0; font-family: var(--font-num); }
</style>
