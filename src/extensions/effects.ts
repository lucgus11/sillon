import { MIN_HZ } from '../../dsp/pitch';
import type { EffectNode, EffectPlugin } from '../registry';
import { loadVoiceWorklet, workletEffect } from './worklet';

const NOTES = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

export const autotune: EffectPlugin = {
  id: 'autotune',
  name: 'Autotune',
  params: [
    { id: 'key', label: 'Tonalité', min: 0, max: 11, step: 1, default: 0, options: NOTES },
    { id: 'scale', label: 'Gamme', min: 0, max: 4, step: 1, default: 1, options: ['Chromatique', 'Majeure', 'Mineure', 'Penta. majeure', 'Penta. mineure'] },
    { id: 'amount', label: 'Correction', min: 0, max: 100, step: 5, default: 100, unit: '%' },
    { id: 'speed', label: 'Réaction', min: 0, max: 200, step: 5, default: 30, unit: 'ms' },
    { id: 'transpose', label: 'Hauteur', min: -12, max: 12, step: 1, default: 0, unit: '½ tons' },
  ],
  prepare: loadVoiceWorklet,
  latency: (rate) => Math.ceil((2.5 * rate) / MIN_HZ) / rate,
  create: (ctx) => workletEffect(ctx, 'sillon-tune'),
};

export const gate: EffectPlugin = {
  id: 'gate',
  name: 'Anti-bruit',
  params: [{ id: 'threshold', label: 'Seuil', min: -70, max: -15, step: 1, default: -45, unit: 'dB' }],
  prepare: loadVoiceWorklet,
  create: (ctx) => workletEffect(ctx, 'sillon-gate'),
};

export const filter: EffectPlugin = {
  id: 'filter',
  name: 'Filtre',
  params: [
    { id: 'low', label: 'Coupe-bas', min: 20, max: 1000, step: 10, default: 90, unit: 'Hz' },
    { id: 'high', label: 'Coupe-haut', min: 1000, max: 20000, step: 100, default: 20000, unit: 'Hz' },
  ],
  create(ctx) {
    const hp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 90 });
    const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000 });
    hp.connect(lp);
    return { input: hp, output: lp, set: (id, v) => { (id === 'low' ? hp : lp).frequency.value = v; } };
  },
};

export const compressor: EffectPlugin = {
  id: 'compressor',
  name: 'Compresseur',
  params: [
    { id: 'threshold', label: 'Seuil', min: -60, max: 0, step: 1, default: -24, unit: 'dB' },
    { id: 'ratio', label: 'Taux', min: 1, max: 20, step: 0.5, default: 3, unit: ': 1' },
    { id: 'gain', label: 'Gain', min: -12, max: 18, step: 0.5, default: 0, unit: 'dB' },
  ],
  create(ctx) {
    const comp = new DynamicsCompressorNode(ctx, { attack: 0.005, release: 0.15, knee: 6 });
    const out = new GainNode(ctx);
    comp.connect(out);
    return {
      input: comp, output: out,
      set(id, v) {
        if (id === 'gain') out.gain.value = 10 ** (v / 20);
        else if (id === 'threshold') comp.threshold.value = v;
        else comp.ratio.value = v;
      },
    };
  },
};

/** Entrée -> [son direct + traitement dosé] -> sortie. */
function wetDry(ctx: BaseAudioContext) {
  const input = new GainNode(ctx), output = new GainNode(ctx), wet = new GainNode(ctx, { gain: 0 });
  input.connect(output);
  wet.connect(output);
  return { input, output, wet };
}

export const reverb: EffectPlugin = {
  id: 'reverb',
  name: 'Réverbe',
  params: [
    { id: 'size', label: 'Taille', min: 0.3, max: 4, step: 0.1, default: 1.6, unit: 's' },
    { id: 'mix', label: 'Dosage', min: 0, max: 100, step: 1, default: 25, unit: '%' },
  ],
  tail: 4,
  create(ctx): EffectNode {
    const { input, output, wet } = wetDry(ctx);
    const conv = new ConvolverNode(ctx);
    input.connect(conv).connect(wet);
    let size = 0;
    return {
      input, output,
      set(id, v) {
        if (id === 'mix') { wet.gain.value = v / 100; return; }
        if (v === size) return;
        size = v;
        // réponse impulsionnelle : bruit reproductible qui s'éteint
        const n = Math.floor(ctx.sampleRate * v);
        const ir = ctx.createBuffer(2, n, ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
          const d = ir.getChannelData(c);
          let seed = 1234 + c * 999;
          for (let i = 0; i < n; i++) {
            seed = (seed * 16807) % 2147483647;
            d[i] = ((seed / 2147483647) * 2 - 1) * (1 - i / n) ** 3;
          }
        }
        conv.buffer = ir;
      },
    };
  },
};

export const delay: EffectPlugin = {
  id: 'delay',
  name: 'Delay (écho)',
  params: [
    { id: 'time', label: 'Temps', min: 40, max: 1000, step: 10, default: 300, unit: 'ms' },
    { id: 'feedback', label: 'Répétitions', min: 0, max: 80, step: 1, default: 30, unit: '%' },
    { id: 'mix', label: 'Dosage', min: 0, max: 100, step: 1, default: 25, unit: '%' },
  ],
  tail: 5,
  create(ctx) {
    const { input, output, wet } = wetDry(ctx);
    const line = new DelayNode(ctx, { maxDelayTime: 1.2 });
    const fb = new GainNode(ctx, { gain: 0.3 });
    const tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 4000 });
    input.connect(line).connect(tone).connect(wet);
    tone.connect(fb).connect(line);
    return {
      input, output,
      set(id, v) {
        if (id === 'time') line.delayTime.value = v / 1000;
        else if (id === 'feedback') fb.gain.value = v / 100;
        else wet.gain.value = v / 100;
      },
      dispose: () => fb.disconnect(),
    };
  },
};
