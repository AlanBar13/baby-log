<script lang="ts">
  import { MAX_AGE_DAYS, PERCENTILE_Z, valueAtZ, type GrowthIndicator, type GrowthSex } from '@babylog/medical-rules/growth';

  /** `value` is in the WHO unit (kg for weight, cm for length/head). */
  let { indicator, sex, points: allPoints, label, unit }: {
    indicator: GrowthIndicator; sex: GrowthSex; points: { age: number; value: number }[]; label: string; unit: string;
  } = $props();

  const W = 320, H = 220, PL = 38, PR = 10, PT = 10, PB = 26;
  const MONTH = 30.4375;
  const points = $derived(allPoints.filter((p) => p.age >= 0 && p.age <= MAX_AGE_DAYS));
  const maxDay = $derived(Math.min(MAX_AGE_DAYS, Math.max(183, ...points.map((p) => p.age))));
  const curves = $derived.by(() => {
    const step = Math.max(1, Math.ceil(maxDay / 80));
    const days = Array.from({ length: Math.floor(maxDay / step) + 1 }, (_, i) => i * step);
    if (days[days.length - 1] !== maxDay) days.push(maxDay);
    return Object.entries(PERCENTILE_Z).map(([p, z]) => ({ p, pts: days.map((d) => ({ d, v: valueAtZ(indicator, sex, d, z)! })) }));
  });
  const vals = $derived([...curves.flatMap((c) => c.pts.map((q) => q.v)), ...points.map((p) => p.value)]);
  const lo = $derived(Math.floor(Math.min(...vals)));
  const hi = $derived(Math.ceil(Math.max(...vals)));
  const x = (d: number) => PL + (d / maxDay) * (W - PL - PR);
  const y = (v: number) => H - PB - ((v - lo) / (hi - lo || 1)) * (H - PT - PB);
  const path = (c: { pts: { d: number; v: number }[] }) => c.pts.map((q, i) => `${i ? 'L' : 'M'}${x(q.d).toFixed(1)} ${y(q.v).toFixed(1)}`).join('');
  const yTicks = $derived(Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4));
  const xTicks = $derived.by(() => {
    const step = Math.max(1, Math.ceil(maxDay / MONTH / 6));
    return Array.from({ length: Math.floor(maxDay / MONTH / step) + 1 }, (_, i) => i * step);
  });
</script>

<svg viewBox="0 0 {W} {H}" role="img" aria-label={label}>
  {#each yTicks as v (v)}
    <line class="grid" x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} />
    <text class="tick" x={PL - 4} y={y(v) + 3} text-anchor="end">{Number.isInteger(v) ? v : v.toFixed(1)}</text>
  {/each}
  {#each xTicks as m (m)}
    <text class="tick" x={x(m * MONTH)} y={H - PB + 14} text-anchor="middle">{m}</text>
  {/each}
  <text class="tick" x={W - PR} y={H - 2} text-anchor="end">meses · {unit}</text>
  {#each curves as c (c.p)}
    <path class="curve" class:mid={c.p === '50'} d={path(c)} />
    <text class="tick" x={W - PR - 2} y={y(c.pts[c.pts.length - 1]!.v) - 2} text-anchor="end">P{c.p}</text>
  {/each}
  {#each points as p, i (i)}
    <circle class="pt" cx={x(p.age)} cy={y(p.value)} r="4" />
  {/each}
</svg>

<style>
  svg { width: 100%; height: auto; display: block; }
  .grid { stroke: var(--glass-border); stroke-width: 0.5; }
  .tick { fill: var(--color-text-muted); font-size: 9px; }
  .curve { fill: none; stroke: var(--color-text-muted); stroke-width: 1; opacity: 0.7; }
  .curve.mid { stroke-width: 1.75; opacity: 1; }
  .pt { fill: var(--color-accent); stroke: var(--color-text); stroke-width: 1; }
</style>
