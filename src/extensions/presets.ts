import { uid } from '../model/project';
import type { EffectInstance } from '../model/types';
import { effects } from './registry';

export const PRESET_GROUPS = ['Voix', 'Guitare', 'Basse'] as const;

export const PRESETS: { group?: (typeof PRESET_GROUPS)[number]; name: string; chain: [string, Record<string, number>][] }[] = [
  { name: 'Voix claire', chain: [['gate', {}], ['filter', { low: 90 }], ['eq3', { high: 3, mid: 1 }], ['compressor', { gain: 2 }], ['reverb', { mix: 12, size: 1 }]] },
  { name: 'Pop autotune', chain: [['gate', {}], ['autotune', { speed: 15 }], ['filter', { low: 100 }], ['compressor', { ratio: 4, gain: 3 }], ['reverb', { mix: 18 }]] },
  { name: 'Effet robot', chain: [['autotune', { speed: 0, scale: 0 }], ['compressor', {}], ['delay', { time: 90, feedback: 35, mix: 20 }]] },
  { name: 'Radio / téléphone', chain: [['filter', { low: 500, high: 3200 }], ['compressor', { threshold: -35, ratio: 8, gain: 4 }]] },
  { name: 'Grande salle', chain: [['filter', { low: 100 }], ['compressor', {}], ['delay', { time: 380, mix: 14 }], ['reverb', { size: 3.2, mix: 40 }]] },
  { group: 'Guitare', name: 'Son clair', chain: [['compressor', { threshold: -22 }], ['amp', { model: 0, gain: 30, treble: 3 }], ['chorus', { mix: 35 }], ['reverb', { mix: 18 }]] },
  { group: 'Guitare', name: 'Blues crunch', chain: [['amp', { model: 1, gain: 45, mid: 3 }], ['reverb', { mix: 15, size: 1.2 }]] },
  { group: 'Guitare', name: 'Rock saturé', chain: [['gate', { threshold: -50 }], ['drive', { type: 0, drive: 35, level: 70 }], ['amp', { model: 2, gain: 50, mid: -2 }]] },
  { group: 'Guitare', name: 'Solo avec écho', chain: [['gate', { threshold: -50 }], ['drive', { type: 1, drive: 45 }], ['amp', { model: 2, gain: 45, mid: 4 }], ['delay', { time: 360, mix: 22 }], ['reverb', { mix: 16 }]] },
  { group: 'Guitare', name: 'Fuzz vintage', chain: [['drive', { type: 2, drive: 75, tone: 45 }], ['amp', { model: 1, gain: 30 }], ['phaser', {}]] },
  { group: 'Basse', name: 'Basse ronde', chain: [['compressor', { threshold: -26, ratio: 4, gain: 3 }], ['amp', { model: 3, gain: 30, bass: 3, treble: -3 }]] },
  { group: 'Basse', name: 'Basse mordante', chain: [['compressor', { ratio: 4, gain: 2 }], ['amp', { model: 3, gain: 70, mid: 3, treble: 4 }]] },
];

export function createEffect(type: string, values: Record<string, number> = {}): EffectInstance {
  const params = Object.fromEntries(effects.get(type)!.params.map((p) => [p.id, values[p.id] ?? p.default]));
  return { id: uid(), type, enabled: true, params };
}
