/** Instruments synthétisés (aucun échantillon à télécharger). */
export interface Voice { release(at: number): void; stop(at: number): void }

interface SynthDef {
  name: string;
  partials: { type: OscillatorType; ratio: number; gain: number; detune?: number }[];
  attack: number; decay: number; sustain: number; release: number;
  cutoff: number; keyFollow: number;
}

export const SYNTHS: Record<string, SynthDef> = {
  piano: { name: 'Piano doux', partials: [{ type: 'triangle', ratio: 1, gain: 1 }, { type: 'sine', ratio: 2, gain: 0.35 }, { type: 'sine', ratio: 3, gain: 0.12 }], attack: 0.004, decay: 1.4, sustain: 0.08, release: 0.25, cutoff: 1800, keyFollow: 3 },
  epiano: { name: 'Piano électrique', partials: [{ type: 'sine', ratio: 1, gain: 1 }, { type: 'sine', ratio: 2, gain: 0.25, detune: 5 }, { type: 'sine', ratio: 7, gain: 0.05 }], attack: 0.005, decay: 1.8, sustain: 0.2, release: 0.35, cutoff: 4000, keyFollow: 2 },
  organ: { name: 'Orgue', partials: [{ type: 'sine', ratio: 0.5, gain: 0.5 }, { type: 'sine', ratio: 1, gain: 1 }, { type: 'sine', ratio: 2, gain: 0.5 }, { type: 'sine', ratio: 4, gain: 0.25 }], attack: 0.01, decay: 0.05, sustain: 1, release: 0.08, cutoff: 6000, keyFollow: 0 },
  bass: { name: 'Basse synthé', partials: [{ type: 'sawtooth', ratio: 1, gain: 0.7 }, { type: 'square', ratio: 0.5, gain: 0.4 }], attack: 0.005, decay: 0.3, sustain: 0.6, release: 0.1, cutoff: 500, keyFollow: 2 },
  lead: { name: 'Lead', partials: [{ type: 'sawtooth', ratio: 1, gain: 0.6, detune: -7 }, { type: 'sawtooth', ratio: 1, gain: 0.6, detune: 7 }], attack: 0.01, decay: 0.2, sustain: 0.7, release: 0.2, cutoff: 3000, keyFollow: 2 },
  pad: { name: 'Nappe', partials: [{ type: 'sawtooth', ratio: 1, gain: 0.4, detune: -11 }, { type: 'sawtooth', ratio: 1, gain: 0.4, detune: 11 }, { type: 'triangle', ratio: 0.5, gain: 0.5 }], attack: 0.5, decay: 0.8, sustain: 0.8, release: 1.1, cutoff: 1400, keyFollow: 1 },
};

export const midiToFreq = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

export function playSynth(ctx: BaseAudioContext, out: AudioNode, instrument: string, pitch: number, velocity: number, at: number): Voice {
  const def = SYNTHS[instrument] ?? SYNTHS.piano;
  const freq = midiToFreq(pitch);
  const amp = new GainNode(ctx, { gain: 0 });
  const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: Math.min(18000, def.cutoff + freq * def.keyFollow) });
  filter.connect(amp).connect(out);
  const oscs = def.partials.map((p) => {
    const osc = new OscillatorNode(ctx, { type: p.type, frequency: Math.min(18000, freq * p.ratio), detune: p.detune ?? 0 });
    osc.connect(new GainNode(ctx, { gain: p.gain })).connect(filter);
    osc.start(at);
    return osc;
  });
  const peak = 0.22 * (0.25 + 0.75 * velocity);
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(peak, at + def.attack);
  amp.gain.setTargetAtTime(peak * def.sustain, at + def.attack, def.decay / 3);
  oscs[0].onended = () => amp.disconnect();
  const stop = (t: number) => oscs.forEach((o) => o.stop(t));
  return {
    release(t) {
      const r = Math.max(t, at + def.attack);
      amp.gain.cancelScheduledValues(r);
      // valeur de l'enveloppe à l'instant du relâchement (évite les clics)
      const level = peak * def.sustain + peak * (1 - def.sustain) * Math.exp(-Math.max(0, r - at - def.attack) / (def.decay / 3));
      amp.gain.setValueAtTime(level, r);
      amp.gain.setTargetAtTime(0, r, def.release / 4);
      stop(r + def.release * 1.5);
    },
    stop(t) { amp.gain.cancelScheduledValues(t); amp.gain.setTargetAtTime(0, t, 0.01); stop(t + 0.08); },
  };
}

/** Sampler : rejoue un son plus ou moins vite selon la note. Do3 (60) = son d'origine. */
export function playSample(ctx: BaseAudioContext, out: AudioNode, buffer: AudioBuffer, pitch: number, velocity: number, at: number): Voice {
  const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: 2 ** ((pitch - 60) / 12) });
  const amp = new GainNode(ctx, { gain: 0.25 + 0.75 * velocity });
  src.connect(amp).connect(out);
  src.start(at);
  src.onended = () => amp.disconnect();
  return {
    release(t) { amp.gain.setTargetAtTime(0, Math.max(t, at), 0.03); src.stop(Math.max(t, at) + 0.2); },
    stop(t) { amp.gain.setTargetAtTime(0, t, 0.01); src.stop(t + 0.08); },
  };
}
