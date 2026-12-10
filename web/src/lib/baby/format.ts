import { isFeverAlert, isPaleStool } from '@babylog/medical-rules';
import type { Event } from '@babylog/schema';
import { t } from '../i18n/es-MX';

/** "hace 5 min" style relative time for a positive elapsed ms. */
export function ago(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return t('baby.ago_now');
  if (min < 60) return t('baby.ago_min', { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? t('baby.ago_h', { h, m: min % 60 }) : t('baby.ago_hh', { h });
  return t('baby.ago_d', { n: Math.floor(h / 24) });
}

type Side = 'L' | 'R' | 'both';
/** Breast to offer next: alternate L/R; after "both" or nothing, start with L. */
export const nextSide = (last?: Side): Side => (last === 'L' ? 'R' : 'L');

/** Which PLAN §7 alert (if any) an event triggers. */
export function eventAlert(e: Event, birthAt: number | null): 'fever' | 'stool' | null {
  if (e.type === 'temperature' && isFeverAlert({ celsius: e.data.celsius, takenAt: e.started_at, birthAt })) return 'fever';
  if (e.type === 'diaper' && isPaleStool(e.data.color)) return 'stool';
  return null;
}

export function describe(e: Event): string {
  switch (e.type) {
    case 'feeding': {
      const d = e.data;
      if (d.method === 'bottle') return d.ml ? `${t('baby.bottle')} ${d.ml} ml` : t('baby.bottle');
      return d.side ? t('baby.breast_side', { side: t(`baby.side_${d.side}`).toLowerCase() }) : t('baby.breast');
    }
    case 'diaper': {
      const d = e.data;
      const base = d.pee && d.poop ? t('baby.pee_poop') : d.poop ? t('baby.poop') : t('baby.pee');
      return d.color ? `${base} · ${t(`color.${d.color}`)}` : base;
    }
    case 'temperature': return `${e.data.celsius} °C · ${t(`baby.m_${e.data.method}`)}`;
    case 'medication': return `${e.data.name} · ${e.data.dose} ${e.data.unit}`;
    case 'umbilical': return t(`baby.cord_${e.data.status}`);
    case 'jaundice_check': return e.data.observation;
    default: return '';
  }
}
