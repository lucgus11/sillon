/** Graphe de mixage et programmation des événements, partagés par la lecture et l'export. */
import { effects, type EffectNode } from '../extensions/registry';
import { beatsToSec, clipBeats } from '../model/project';
import type { AudioClip, Project, Track } from '../model/types';
import { playDrum } from './drums';
import { playSynth, type Voice } from './instruments';

export interface Strip {
  input: GainNode; fader: GainNode; panner: StereoPannerNode; analyser: AnalyserNode;
  chain: { id: string; node: EffectNode }[]; chainKey: string;
}
export interface Mixer { master: GainNode; analyser: AnalyserNode; strips: Map<string, Strip> }

export function createMixer(ctx: BaseAudioContext): Mixer {
  const master = new GainNode(ctx);
  // limiteur de sécurité contre la saturation
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.12 });
  const analyser = new AnalyserNode(ctx, { fftSize: 512 });
  master.connect(limiter).connect(analyser).connect(ctx.destination);
  return { master, analyser, strips: new Map() };
}

export const audible = (t: Track, anySolo: boolean) => !t.mute && (!anySolo || t.solo);

export function syncMixer(ctx: BaseAudioContext, mixer: Mixer, p: Project): void {
  const anySolo = p.tracks.some((t) => t.solo);
  mixer.master.gain.value = p.masterVolume;
  for (const [id, s] of mixer.strips) {
    if (!p.tracks.some((t) => t.id === id)) {
      s.input.disconnect(); s.analyser.disconnect(); s.chain.forEach((e) => e.node.dispose?.());
      mixer.strips.delete(id);
    }
  }
  for (const t of p.tracks) {
    let s = mixer.strips.get(t.id);
    if (!s) {
      const input = new GainNode(ctx), fader = new GainNode(ctx), panner = new StereoPannerNode(ctx);
      const analyser = new AnalyserNode(ctx, { fftSize: 512 });
      fader.connect(panner).connect(analyser).connect(mixer.master);
      s = { input, fader, panner, analyser, chain: [], chainKey: '-' };
      mixer.strips.set(t.id, s);
    }
    const active = t.effects.filter((e) => e.enabled && effects.has(e.type));
    const key = active.map((e) => e.id).join();
    if (key !== s.chainKey) {
      s.input.disconnect();
      s.chain.forEach((e) => { e.node.output.disconnect(); e.node.dispose?.(); });
      s.chain = active.map((e) => ({ id: e.id, node: effects.get(e.type)!.create(ctx) }));
      let tail: AudioNode = s.input;
      for (const e of s.chain) { tail.connect(e.node.input); tail = e.node.output; }
      tail.connect(s.fader);
      s.chainKey = key;
    }
    s.chain.forEach((e, i) => {
      for (const [param, value] of Object.entries(active[i].params)) e.node.set(param, value);
    });
    s.fader.gain.value = audible(t, anySolo) ? t.volume : 0;
    s.panner.pan.value = t.pan;
  }
}

export interface Playing { stop(at: number): void }

function playAudioClip(ctx: BaseAudioContext, out: AudioNode, c: AudioClip, buffer: AudioBuffer, skip: number, at: number, maxDur: number): Playing {
  const src = new AudioBufferSourceNode(ctx, { buffer });
  const g = new GainNode(ctx, { gain: c.gain });
  const dur = Math.min(c.duration - skip, maxDur);
  // fondus (au moins 3 ms pour éviter les clics aux coupes)
  const fi = Math.max(0.003, c.fadeIn), fo = Math.max(0.003, c.fadeOut);
  const level = (t: number) => c.gain * Math.max(0, Math.min(1, t / fi, (c.duration - t) / fo));
  g.gain.setValueAtTime(skip > 0 ? level(skip) : 0, at);
  if (skip < fi) g.gain.linearRampToValueAtTime(level(Math.min(fi, skip + dur)), at + Math.min(fi - skip, dur));
  const fadeStart = c.duration - fo;
  if (skip + dur > fadeStart) {
    const from = Math.max(fadeStart, skip, fi);
    g.gain.setValueAtTime(level(from), at + from - skip);
    g.gain.linearRampToValueAtTime(level(skip + dur), at + dur);
  }
  src.connect(g).connect(out);
  src.start(at, c.offset + skip, dur);
  src.onended = () => g.disconnect();
  return { stop: (t) => src.stop(t) };
}

export const playNote = (ctx: BaseAudioContext, out: AudioNode, t: Track, pitch: number, vel: number, at: number): Voice =>
  t.kind === 'drums' ? playDrum(ctx, out, pitch, vel, at) : playSynth(ctx, out, t.instrument, pitch, vel, at);

/**
 * Programme tout ce qui démarre dans [from, to) (en temps).
 * `isStart` : reprend aussi les clips audio et notes déjà en cours à `from`.
 * `limit` : position où tout doit s'arrêter (fin de boucle).
 */
export function scheduleRange(
  ctx: BaseAudioContext, mixer: Mixer, p: Project, buffers: Map<string, AudioBuffer>,
  from: number, to: number, timeOf: (beat: number) => number, isStart: boolean, limit = Infinity,
): Playing[] {
  const out: Playing[] = [];
  for (const t of p.tracks) {
    const strip = mixer.strips.get(t.id);
    if (!strip) continue;
    for (const c of t.clips) {
      const end = c.start + clipBeats(c, p.bpm);
      if (end <= from || c.start >= to) continue;
      if (c.type === 'audio') {
        const buffer = buffers.get(c.assetId);
        const begin = Math.max(c.start, from);
        if (!buffer || (c.start < from && !isStart)) continue;
        const maxDur = beatsToSec(limit - begin, p.bpm);
        out.push(playAudioClip(ctx, strip.input, c, buffer, beatsToSec(begin - c.start, p.bpm), timeOf(begin), maxDur));
      } else {
        for (const n of c.notes) {
          const s = c.start + n.start;
          const e = Math.min(s + n.duration, end, limit);
          if (n.start >= c.length || s >= to) continue;
          const held = isStart && s < from && e > from && t.kind !== 'drums';
          if (s < from && !held) continue;
          const begin = Math.max(s, from);
          const voice = playNote(ctx, strip.input, t, n.pitch, n.velocity, timeOf(begin));
          voice.release(timeOf(e));
          out.push(voice);
        }
      }
    }
  }
  return out;
}
