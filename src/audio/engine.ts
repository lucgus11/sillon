/** Moteur temps réel : transport, métronome, boucle, notes jouées en direct. */
import { beatsToSec, secToBeats } from '../model/project';
import type { Project, Track } from '../model/types';
import { createMixer, playNote, prepareEffects, scheduleRange, syncMixer, type Mixer, type Playing } from './graph';
import type { Voice } from './instruments';

interface Segment { time: number; beat: number }

export class Engine {
  ctx!: AudioContext;
  mixer!: Mixer;
  buffers = new Map<string, AudioBuffer>();
  playing = false;
  metronome = false;
  effectsReady: Promise<void> = Promise.resolve();
  private project!: Project;
  private segments: Segment[] = [];
  private nextBeat = 0;
  private nextClick = 0;
  private fresh = true;
  private looping = false;
  private timer = 0;
  private active: Playing[] = [];
  private live = new Map<string, Voice>();
  private pausedAt = 0;

  init(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.mixer = createMixer(this.ctx);
      if (this.project) syncMixer(this.ctx, this.mixer, this.project);
      this.effectsReady = prepareEffects(this.ctx)
        .then(() => { if (this.project) syncMixer(this.ctx, this.mixer, this.project); })
        .catch((e) => console.error('Effets indisponibles', e));
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  setProject(p: Project) {
    const timingChanged = this.project && this.playing && (p.bpm !== this.project.bpm || p.tracks.some((t) => {
      const old = this.project.tracks.find((o) => o.id === t.id);
      return !old || old.clips !== t.clips || old.automation !== t.automation;
    }));
    const at = this.position;
    this.project = p;
    if (this.ctx) syncMixer(this.ctx, this.mixer, p);
    if (timingChanged) { const loop = this.looping; this.halt(); this.start(at, 0, loop); }
  }

  /** Position de lecture en temps. */
  get position(): number {
    if (!this.playing) return this.pausedAt;
    const now = this.ctx.currentTime;
    let seg = this.segments[0];
    for (const s of this.segments) if (s.time <= now) seg = s;
    // pendant le décompte la tête de lecture reste sur place
    return seg.beat + secToBeats(Math.max(0, now - seg.time), this.project.bpm);
  }

  seek(beat: number) {
    const b = Math.max(0, beat);
    if (this.playing) { const loop = this.looping; this.halt(); this.start(b, 0, loop); }
    else this.pausedAt = b;
  }

  /** `countIn` : nombre de temps de décompte avant `from`. Renvoie l'instant ctx de `from`. */
  start(from = this.pausedAt, countIn = 0, allowLoop = true): number {
    this.init();
    this.halt();
    const bpm = this.project.bpm;
    const t0 = this.ctx.currentTime + 0.08;
    const startTime = t0 + beatsToSec(countIn, bpm);
    for (let i = 0; i < countIn; i++) this.click(t0 + beatsToSec(i, bpm), i % this.project.beatsPerBar === 0);
    const { loop } = this.project;
    this.looping = allowLoop && loop.enabled && loop.end > loop.start && from < loop.end;
    this.segments = [{ time: startTime, beat: from }];
    this.nextBeat = from;
    this.nextClick = Math.ceil(from - 1e-6);
    this.fresh = true;
    this.playing = true;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 25);
    return startTime;
  }

  private tick() {
    const p = this.project;
    // en arrière-plan les minuteries sont ralenties : on programme plus loin
    const horizon = this.ctx.currentTime + (document.hidden ? 1.5 : 0.12);
    for (let guard = 0; guard < 64; guard++) {
      const seg = this.segments[this.segments.length - 1];
      const timeOf = (b: number) => seg.time + beatsToSec(b - seg.beat, p.bpm);
      const end = this.looping ? p.loop.end : Infinity;
      const to = Math.min(end, seg.beat + secToBeats(horizon - seg.time, p.bpm));
      if (to <= this.nextBeat) break;
      this.active.push(...scheduleRange(this.ctx, this.mixer, p, this.buffers, this.nextBeat, to, timeOf, this.fresh, end));
      for (; this.nextClick < to; this.nextClick++) {
        if (this.metronome) this.click(timeOf(this.nextClick), this.nextClick % p.beatsPerBar === 0);
      }
      this.fresh = false;
      this.nextBeat = to;
      if (to < end) break;
      this.segments.push({ time: timeOf(end), beat: p.loop.start });
      this.nextBeat = p.loop.start;
      this.nextClick = Math.ceil(p.loop.start - 1e-6);
      this.fresh = true;
    }
    if (this.segments.length > 8) this.segments.splice(0, this.segments.length - 8);
    if (this.active.length > 2000) this.active.splice(0, 1000);
  }

  private click(at: number, accent: boolean) {
    const o = new OscillatorNode(this.ctx, { frequency: accent ? 1600 : 1100 });
    const g = new GainNode(this.ctx, { gain: 0 });
    g.gain.setValueAtTime(0.25, at + this.mixer.latency);
    g.gain.exponentialRampToValueAtTime(0.001, at + this.mixer.latency + 0.05);
    // hors du bus master : jamais présent dans l'export
    o.connect(g).connect(this.ctx.destination);
    o.start(at + this.mixer.latency); o.stop(at + this.mixer.latency + 0.06);
    this.active.push({ stop: (t) => o.stop(t) });
  }

  private halt() {
    if (!this.playing) return;
    clearInterval(this.timer);
    const now = this.ctx.currentTime;
    this.active.forEach((a) => { try { a.stop(now); } catch { /* déjà terminé */ } });
    this.active = [];
    for (const s of this.mixer.strips.values()) { s.auto.gain.cancelScheduledValues(0); s.auto.gain.value = 1; }
    this.playing = false;
  }

  pause() { const at = this.position; this.halt(); this.pausedAt = Math.max(0, at); }

  noteOn(track: Track, pitch: number, velocity = 0.8) {
    this.init();
    const strip = this.mixer.strips.get(track.id);
    if (!strip) return;
    this.noteOff(track, pitch);
    this.live.set(`${track.id}:${pitch}`, playNote(this.ctx, strip.input, track, pitch, velocity, this.ctx.currentTime, this.buffers));
  }

  noteOff(track: Track, pitch: number) {
    const key = `${track.id}:${pitch}`;
    this.live.get(key)?.release(this.ctx.currentTime);
    this.live.delete(key);
  }

  async decode(blob: Blob): Promise<AudioBuffer> {
    return this.init().decodeAudioData(await blob.arrayBuffer());
  }
}

export const engine = new Engine();
