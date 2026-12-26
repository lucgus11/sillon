/** Amplis et pédales : uniquement des nœuds Web Audio standards. */
import type { EffectPlugin } from '../registry';

/** Courbe de saturation douce (tanh). `asym` écrase davantage l'alternance négative (fuzz). */
export function driveCurve(k: number, asym = 0, n = 2048): Float32Array<ArrayBuffer> {
  const low = 1 - asym;
  return Float32Array.from({ length: n }, (_, i) => {
    const x = (i / (n - 1)) * 2 - 1;
    return (x >= 0 ? Math.tanh(k * x) : low * Math.tanh((k * x) / low)) / Math.tanh(k);
  });
}

const biquad = (ctx: BaseAudioContext, type: BiquadFilterType, frequency: number, Q = 0.7) =>
  new BiquadFilterNode(ctx, { type, frequency, Q });

const chain = (...nodes: AudioNode[]) => nodes.reduce((a, b) => a.connect(b));

const percent = (id: string, label: string, def: number) => ({ id, label, min: 0, max: 100, step: 1, default: def, unit: '%' });
const tone = (id: string, label: string) => ({ id, label, min: -15, max: 15, step: 1, default: 0, unit: 'dB' });

const AMPS = [
  { name: 'Clair', k: [0.6, 3], tight: 70, cab: 5500 },
  { name: 'Crunch', k: [2, 14], tight: 100, cab: 4800 },
  { name: 'Saturé', k: [8, 70], tight: 140, cab: 4200 },
  { name: 'Basse', k: [0.8, 8], tight: 35, cab: 3500 },
];

export const amp: EffectPlugin = {
  id: 'amp',
  name: 'Ampli',
  params: [
    { id: 'model', label: 'Modèle', min: 0, max: AMPS.length - 1, step: 1, default: 0, options: AMPS.map((a) => a.name) },
    percent('gain', 'Gain', 40), tone('bass', 'Graves'), tone('mid', 'Médiums'), tone('treble', 'Aigus'), percent('level', 'Volume', 60),
  ],
  create(ctx) {
    const tight = biquad(ctx, 'highpass', 70);
    const shaper = new WaveShaperNode(ctx, { oversample: '4x' });
    const bass = biquad(ctx, 'lowshelf', 150), mid = biquad(ctx, 'peaking', 650), treble = biquad(ctx, 'highshelf', 3000);
    // simulation du haut-parleur
    const cabA = biquad(ctx, 'lowpass', 5000), cabB = biquad(ctx, 'lowpass', 5000);
    const body = biquad(ctx, 'peaking', 110, 1);
    body.gain.value = 3;
    const out = new GainNode(ctx);
    chain(tight, shaper, bass, mid, treble, body, cabA, cabB, out);
    const v: Record<string, number> = { model: 0, gain: 40, level: 60 };
    let shape = '';
    const refresh = () => {
      const a = AMPS[v.model];
      const k = a.k[0] * (a.k[1] / a.k[0]) ** (v.gain / 100);
      tight.frequency.value = a.tight;
      cabA.frequency.value = cabB.frequency.value = a.cab;
      if (shape !== `${k}`) { shape = `${k}`; shaper.curve = driveCurve(k); }
      // plus on sature, plus on baisse : volume perçu à peu près constant
      out.gain.value = (0.65 * (v.level / 60)) / (1 + 0.5 * Math.log10(1 + k));
    };
    return {
      input: tight, output: out,
      set(id, value) {
        if (id === 'bass') bass.gain.value = value;
        else if (id === 'mid') mid.gain.value = value;
        else if (id === 'treble') treble.gain.value = value;
        else { v[id] = value; refresh(); }
      },
    };
  },
};

export const pedal: EffectPlugin = {
  id: 'drive',
  name: 'Pédale de saturation',
  params: [
    { id: 'type', label: 'Type', min: 0, max: 2, step: 1, default: 0, options: ['Overdrive', 'Distorsion', 'Fuzz'] },
    percent('drive', 'Saturation', 40), percent('tone', 'Tonalité', 60), percent('level', 'Volume', 60),
  ],
  create(ctx) {
    const hp = biquad(ctx, 'highpass', 90);
    const shaper = new WaveShaperNode(ctx, { oversample: '4x' });
    const dc = biquad(ctx, 'highpass', 30);
    const lp = biquad(ctx, 'lowpass', 4000);
    const out = new GainNode(ctx);
    chain(hp, shaper, dc, lp, out);
    const v: Record<string, number> = { type: 0, drive: 40 };
    let shape = '';
    return {
      input: hp, output: out,
      set(id, value) {
        if (id === 'tone') lp.frequency.value = 800 * 10 ** (value / 100);
        else if (id === 'level') out.gain.value = value / 100;
        else {
          v[id] = value;
          const k = [1.5, 6, 20][v.type] * (1 + v.drive / 12);
          if (shape !== `${v.type}:${k}`) { shape = `${v.type}:${k}`; shaper.curve = driveCurve(k, v.type === 2 ? 0.4 : 0); }
        }
      },
    };
  },
};

/** Oscillateur basse fréquence démarré, pour les effets de modulation. */
function lfo(ctx: BaseAudioContext, rate: number) {
  const osc = new OscillatorNode(ctx, { frequency: rate });
  const depth = new GainNode(ctx, { gain: 0 });
  osc.connect(depth);
  osc.start();
  return { osc, depth };
}

export const chorus: EffectPlugin = {
  id: 'chorus',
  name: 'Chorus / Flanger',
  params: [
    { id: 'type', label: 'Type', min: 0, max: 1, step: 1, default: 0, options: ['Chorus', 'Flanger'] },
    { id: 'rate', label: 'Vitesse', min: 0.1, max: 6, step: 0.1, default: 1.2, unit: 'Hz' },
    percent('depth', 'Profondeur', 50), percent('mix', 'Dosage', 50),
  ],
  create(ctx) {
    const input = new GainNode(ctx), output = new GainNode(ctx), wet = new GainNode(ctx, { gain: 0.5 });
    const line = new DelayNode(ctx, { maxDelayTime: 0.05, delayTime: 0.02 });
    const feedback = new GainNode(ctx, { gain: 0 });
    const { osc, depth } = lfo(ctx, 1.2);
    depth.connect(line.delayTime);
    input.connect(output);
    chain(input, line, wet, output);
    chain(line, feedback, line);
    const v: Record<string, number> = { type: 0, depth: 50 };
    return {
      input, output,
      set(id, value) {
        if (id === 'rate') osc.frequency.value = value;
        else if (id === 'mix') wet.gain.value = value / 100;
        else {
          v[id] = value;
          const flanger = v.type === 1;
          line.delayTime.value = flanger ? 0.004 : 0.02;
          feedback.gain.value = flanger ? 0.6 : 0;
          depth.gain.value = (flanger ? 0.0030 : 0.008) * (v.depth / 100);
        }
      },
      dispose: () => { osc.stop(); feedback.disconnect(); },
    };
  },
};

export const phaser: EffectPlugin = {
  id: 'phaser',
  name: 'Phaser',
  params: [
    { id: 'rate', label: 'Vitesse', min: 0.1, max: 6, step: 0.1, default: 0.5, unit: 'Hz' },
    percent('depth', 'Profondeur', 70),
  ],
  create(ctx) {
    const input = new GainNode(ctx), output = new GainNode(ctx, { gain: 0.7 });
    const { osc, depth } = lfo(ctx, 0.5);
    const stages = [300, 600, 1200, 2400].map((f) => {
      const a = biquad(ctx, 'allpass', f, 0.6);
      depth.connect(a.detune);
      return a;
    });
    input.connect(output);
    chain(input, ...stages, output);
    return {
      input, output,
      set(id, value) { if (id === 'rate') osc.frequency.value = value; else depth.gain.value = value * 18; },
      dispose: () => osc.stop(),
    };
  },
};

export const tremolo: EffectPlugin = {
  id: 'tremolo',
  name: 'Trémolo',
  params: [
    { id: 'rate', label: 'Vitesse', min: 1, max: 14, step: 0.5, default: 5, unit: 'Hz' },
    percent('depth', 'Profondeur', 60),
  ],
  create(ctx) {
    const amp = new GainNode(ctx);
    const { osc, depth } = lfo(ctx, 5);
    depth.connect(amp.gain);
    return {
      input: amp, output: amp,
      set(id, value) {
        if (id === 'rate') { osc.frequency.value = value; return; }
        amp.gain.value = 1 - value / 200;
        depth.gain.value = value / 200;
      },
      dispose: () => osc.stop(),
    };
  },
};
