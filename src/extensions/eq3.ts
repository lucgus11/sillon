import type { EffectPlugin } from './registry';

const band = (id: string, label: string) => ({ id, label, min: -18, max: 18, step: 0.5, default: 0, unit: 'dB' });

export const eq3: EffectPlugin = {
  id: 'eq3',
  name: 'Égaliseur 3 bandes',
  params: [band('low', 'Graves'), band('mid', 'Médiums'), band('high', 'Aigus')],
  create(ctx) {
    const low = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 200 });
    const mid = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 1200, Q: 0.8 });
    const high = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 4500 });
    low.connect(mid).connect(high);
    const nodes: Record<string, BiquadFilterNode> = { low, mid, high };
    return { input: low, output: high, set: (p, v) => { if (nodes[p]) nodes[p].gain.value = v; } };
  },
};
