/** Enregistrement et notes en direct. */
import { useSyncExternalStore } from 'react';
import { engine } from '../audio/engine';
import { openInput, Recorder } from '../audio/recorder';
import { encodeWav } from '../audio/wav';
import { secToBeats, uid, updateTrack } from '../model/project';
import type { Note, Track } from '../model/types';
import { saveAsset } from '../storage/db';
import { fail, store } from './store';

export interface Settings { deviceId: string; offsetMs: number; monitor: boolean; countIn: boolean }
const DEFAULTS: Settings = { deviceId: '', offsetMs: 0, monitor: false, countIn: true };

function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('sillon.settings') ?? '{}') }; } catch { return DEFAULTS; }
}

interface Take { trackId: string; from: number; startTime: number; recorder?: Recorder; notes: Note[]; held: Map<number, Note>; lock?: { release(): Promise<void> } }

let settings = loadSettings();
let take: Take | null = null;
let busy = false;
let live: { trackId: string; stream: MediaStream; source: MediaStreamAudioSourceNode } | null = null;
let snapshot = { recording: false, settings, live: '' };
const listeners = new Set<() => void>();
const emit = () => { snapshot = { recording: !!take, settings, live: live?.trackId ?? '' }; listeners.forEach((l) => l()); };

export const useSession = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => snapshot);

export function setSettings(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  try { localStorage.setItem('sillon.settings', JSON.stringify(settings)); } catch { /* stockage privé */ }
  emit();
}

// ce qu'on entend est retardé par la sortie audio et par les effets
const outputLatency = () => (engine.ctx.outputLatency || engine.ctx.baseLatency || 0) + engine.mixer.latency;
const beatNow = (t: Take) => {
  const p = store.get().project!;
  return t.from + secToBeats(engine.ctx.currentTime - t.startTime - outputLatency(), p.bpm);
};

addEventListener('beforeunload', (e) => { if (take) e.preventDefault(); });

export function stopLive() {
  if (!live) return;
  live.source.disconnect();
  live.stream.getTracks().forEach((t) => t.stop());
  live = null;
  emit();
}

/** Écoute en direct de l'entrée à travers les effets de la piste, sans enregistrer. */
export async function toggleLive(trackId: string) {
  const was = live?.trackId;
  stopLive();
  if (was === trackId || busy) return;
  busy = true;
  try {
    const ctx = engine.init();
    await engine.effectsReady;
    const stream = await openInput(settings.deviceId);
    const strip = engine.mixer.strips.get(trackId);
    if (!strip) { stream.getTracks().forEach((t) => t.stop()); return; }
    const source = ctx.createMediaStreamSource(stream);
    source.connect(strip.input);
    live = { trackId, stream, source };
    emit();
  } catch (e) {
    fail(e instanceof DOMException ? new Error("Accès au micro refusé ou appareil introuvable.") : e);
  } finally { busy = false; }
}

export async function startRecording(track: Track) {
  if (take || busy) return;
  busy = true;
  try {
    const ctx = engine.init();
    await engine.effectsReady;
    let recorder: Recorder | undefined;
    if (track.kind === 'audio') {
      const strip = engine.mixer.strips.get(track.id);
      recorder = await Recorder.open(ctx, settings.deviceId, settings.monitor && live?.trackId !== track.id ? strip?.input : undefined);
    }
    const p = store.get().project!;
    const from = engine.position;
    engine.pause();
    const startTime = engine.start(from, settings.countIn ? p.beatsPerBar : 0, false);
    take = { trackId: track.id, from, startTime, recorder, notes: [], held: new Map() };
    const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    nav.wakeLock?.request('screen').then((l) => { if (take) take.lock = l; else void l.release(); }, () => {});
    emit();
  } catch (e) {
    fail(e instanceof DOMException ? new Error("Accès au micro refusé ou appareil introuvable. Vérifie l'autorisation et les réglages.") : e);
  } finally { busy = false; }
}

export async function stopRecording() {
  const t = take;
  if (!t) return;
  take = null;
  const project = store.get().project!;
  const endBeat = Math.max(t.from, beatNow(t));
  const latency = outputLatency() + (t.recorder?.inputLatency ?? 0) + settings.offsetMs / 1000;
  engine.pause();
  engine.seek(t.from);
  void t.lock?.release();
  emit();
  try {
    if (t.recorder) {
      const audio = t.recorder.close();
      if (!audio) return;
      // position, dans la prise, qui correspond au point de départ sur la timeline
      const trim = t.startTime - audio.startTime + latency;
      const offset = Math.max(0, trim);
      const duration = audio.channels[0].length / audio.sampleRate - offset;
      if (duration < 0.1) return;
      const id = uid();
      const name = `Prise ${new Date().toLocaleTimeString('fr-BE')}`;
      const blob = encodeWav(audio.channels, audio.sampleRate, 24);
      await saveAsset({ id, projectId: project.id, name, blob });
      engine.buffers.set(id, await engine.decode(blob));
      const start = t.from + secToBeats(offset - trim, project.bpm);
      store.commit((p) => updateTrack(p, t.trackId, (tr) => ({
        ...tr, clips: [...tr.clips, { id: uid(), type: 'audio', name, assetId: id, start, offset, duration, gain: 1, fadeIn: 0, fadeOut: 0 }],
      })));
    } else {
      t.held.forEach((n) => { n.duration = Math.max(0.1, endBeat - t.from - n.start); t.notes.push(n); });
      if (!t.notes.length) return;
      const end = Math.max(...t.notes.map((n) => n.start + n.duration));
      const length = Math.max(1, Math.ceil(end / project.beatsPerBar)) * project.beatsPerBar;
      store.commit((p) => updateTrack(p, t.trackId, (tr) => {
        // si un clip MIDI couvre déjà le départ, la prise s'y ajoute (superposition de couches)
        const host = tr.clips.find((c) => c.type === 'midi' && c.start <= t.from && c.start + c.length > t.from);
        if (host?.type !== 'midi') {
          return { ...tr, clips: [...tr.clips, { id: uid(), type: 'midi', name: 'Prise MIDI', start: t.from, length, notes: t.notes }] };
        }
        const shift = t.from - host.start;
        const merged = {
          ...host, length: Math.max(host.length, shift + length),
          notes: [...host.notes, ...t.notes.map((n) => ({ ...n, start: n.start + shift }))],
        };
        return { ...tr, clips: tr.clips.map((c) => (c.id === host.id ? merged : c)) };
      }));
    }
  } catch (e) { fail(e); }
}

export function playLive(track: Track, pitch: number, velocity: number, on: boolean) {
  if (track.kind === 'audio') return;
  if (on) engine.noteOn(track, pitch, velocity);
  else engine.noteOff(track, pitch);
  const t = take;
  if (!t || t.recorder || t.trackId !== track.id) return;
  const at = beatNow(t) - t.from;
  const held = t.held.get(pitch);
  if (held) { held.duration = Math.max(0.05, at - held.start); t.notes.push(held); t.held.delete(pitch); }
  // les notes jouées pendant le décompte sont ignorées, sauf très légère avance
  if (on && at > -0.25) t.held.set(pitch, { id: uid(), pitch, velocity, start: Math.max(0, at), duration: 0.25 });
}
