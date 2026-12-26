import { uid } from '../model/project';
import type { EffectInstance } from '../model/types';
import { effects } from './registry';

export const PRESETS: { name: string; chain: [string, Record<string, number>][] }[] = [
  { name: 'Voix claire', chain: [['gate', {}], ['filter', { low: 90 }], ['eq3', { high: 3, mid: 1 }], ['compressor', { gain: 2 }], ['reverb', { mix: 12, size: 1 }]] },
  { name: 'Pop autotune', chain: [['gate', {}], ['autotune', { speed: 15 }], ['filter', { low: 100 }], ['compressor', { ratio: 4, gain: 3 }], ['reverb', { mix: 18 }]] },
  { name: 'Effet robot', chain: [['autotune', { speed: 0, scale: 0 }], ['compressor', {}], ['delay', { time: 90, feedback: 35, mix: 20 }]] },
  { name: 'Radio / téléphone', chain: [['filter', { low: 500, high: 3200 }], ['compressor', { threshold: -35, ratio: 8, gain: 4 }]] },
  { name: 'Grande salle', chain: [['filter', { low: 100 }], ['compressor', {}], ['delay', { time: 380, mix: 14 }], ['reverb', { size: 3.2, mix: 40 }]] },
];

export function createEffect(type: string, values: Record<string, number> = {}): EffectInstance {
  const params = Object.fromEntries(effects.get(type)!.params.map((p) => [p.id, values[p.id] ?? p.default]));
  return { id: uid(), type, enabled: true, params };
}
