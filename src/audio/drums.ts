import type { Voice } from './instruments';

/** Numéros General MIDI, pour que les pads et fichiers .mid tombent au bon endroit. */
export const DRUM_LANES = [
  { pitch: 49, name: 'Crash' }, { pitch: 46, name: 'Charley ouvert' }, { pitch: 42, name: 'Charley fermé' },
  { pitch: 50, name: 'Tom aigu' }, { pitch: 45, name: 'Tom grave' }, { pitch: 39, name: 'Clap' },
  { pitch: 38, name: 'Caisse claire' }, { pitch: 36, name: 'Grosse caisse' },
];

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    let seed = 12345; // bruit reproductible : l'export sonne comme la lecture
    for (let i = 0; i < d.length; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1; }
    noiseCache.set(ctx, b);
  }
  return b;
}

export function playDrum(ctx: BaseAudioContext, out: AudioNode, pitch: number, velocity: number, at: number): Voice {
  const bus = new GainNode(ctx, { gain: 0.3 + 0.7 * velocity });
  bus.connect(out);
  const sources: AudioScheduledSourceNode[] = [];
  const env = (peak: number, decay: number, t = at) => {
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    g.connect(bus);
    return g;
  };
  const tone = (from: number, to: number, decay: number, peak: number, type: OscillatorType = 'sine') => {
    const o = new OscillatorNode(ctx, { type, frequency: from });
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + decay * 0.6);
    o.connect(env(peak, decay));
    o.start(at); o.stop(at + decay + 0.02);
    sources.push(o);
  };
  const hiss = (type: BiquadFilterType, freq: number, decay: number, peak: number, t = at) => {
    const s = new AudioBufferSourceNode(ctx, { buffer: noise(ctx) });
    s.connect(new BiquadFilterNode(ctx, { type, frequency: freq })).connect(env(peak, decay, t));
    s.start(t); s.stop(t + decay + 0.02);
    sources.push(s);
  };
  switch (pitch) {
    case 35: case 36: tone(150, 45, 0.4, 0.9); break;
    case 38: case 40: tone(220, 160, 0.15, 0.4, 'triangle'); hiss('highpass', 1500, 0.2, 0.5); break;
    case 39: [0, 0.012, 0.025].forEach((d) => hiss('bandpass', 1200, d === 0.025 ? 0.18 : 0.02, 0.8, at + d)); break;
    case 42: case 44: hiss('highpass', 7500, 0.06, 0.35); break;
    case 46: hiss('highpass', 7000, 0.35, 0.3); break;
    case 49: case 57: hiss('highpass', 4500, 1.3, 0.3); break;
    case 41: case 43: case 45: case 47: tone(160, 90, 0.35, 0.6); break;
    case 48: case 50: tone(260, 150, 0.3, 0.55); break;
    default: hiss('bandpass', 2000, 0.1, 0.4);
  }
  return { release() {}, stop(t) { sources.forEach((s) => s.stop(t)); } };
}
