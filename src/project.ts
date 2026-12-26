import type { AudioClip, Clip, MidiClip, Project, Track, TrackKind } from './types';

export const uid = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

export const COLORS = ['#ff7a45', '#4cc9f0', '#b388ff', '#7bd88f', '#ffd166', '#ff6b9a'];

export const beatsToSec = (beats: number, bpm: number) => (beats * 60) / bpm;
export const secToBeats = (sec: number, bpm: number) => (sec * bpm) / 60;

export const clipBeats = (c: Clip, bpm: number): number =>
  c.type === 'midi' ? c.length : secToBeats(c.duration, bpm);

export const songBeats = (p: Project): number =>
  p.tracks.reduce(
    (max, t) => t.clips.reduce((m, c) => Math.max(m, c.start + clipBeats(c, p.bpm)), max),
    0,
  );

export function newTrack(kind: TrackKind, index: number): Track {
  const names = { audio: 'Voix / audio', instrument: 'Instrument', drums: 'Batterie' };
  return {
    id: uid(),
    name: `${names[kind]} ${index + 1}`,
    kind,
    color: COLORS[index % COLORS.length],
    volume: 0.8,
    pan: 0,
    mute: false,
    solo: false,
    instrument: kind === 'drums' ? 'drums' : 'piano',
    effects: [],
    clips: [],
  };
}

export function newProject(name: string): Project {
  const now = Date.now();
  return {
    id: uid(), name, version: 1, createdAt: now, updatedAt: now,
    bpm: 100, beatsPerBar: 4, masterVolume: 0.9,
    loop: { enabled: false, start: 0, end: 8 },
    tracks: [newTrack('audio', 0)],
  };
}

export const updateTrack = (p: Project, id: string, fn: (t: Track) => Track): Project => ({
  ...p, tracks: p.tracks.map((t) => (t.id === id ? fn(t) : t)),
});

export const updateClip = (p: Project, clipId: string, fn: (c: Clip) => Clip): Project => ({
  ...p,
  tracks: p.tracks.map((t) =>
    t.clips.some((c) => c.id === clipId)
      ? { ...t, clips: t.clips.map((c) => (c.id === clipId ? fn(c) : c)) }
      : t,
  ),
});

export const removeClip = (p: Project, clipId: string): Project => ({
  ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== clipId) })),
});

/** Coupe un clip à la position `at` (en temps). Renvoie null si la coupe tombe hors du clip. */
export function splitClip(c: Clip, at: number, bpm: number): [Clip, Clip] | null {
  const rel = at - c.start;
  if (rel <= 0.001 || rel >= clipBeats(c, bpm) - 0.001) return null;
  if (c.type === 'audio') {
    const sec = beatsToSec(rel, bpm);
    const a: AudioClip = { ...c, duration: sec, fadeOut: 0 };
    const b: AudioClip = { ...c, id: uid(), start: at, offset: c.offset + sec, duration: c.duration - sec, fadeIn: 0 };
    return [a, b];
  }
  const a: MidiClip = {
    ...c, length: rel,
    notes: c.notes.filter((n) => n.start < rel).map((n) => ({ ...n, duration: Math.min(n.duration, rel - n.start) })),
  };
  const b: MidiClip = {
    ...c, id: uid(), start: at, length: c.length - rel,
    notes: c.notes.filter((n) => n.start >= rel).map((n) => ({ ...n, id: uid(), start: n.start - rel })),
  };
  return [a, b];
}
