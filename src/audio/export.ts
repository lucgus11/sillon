import { beatsToSec, songBeats } from '../model/project';
import type { Project } from '../model/types';
import { createMixer, scheduleRange, syncMixer } from './graph';

/** Rendu hors ligne du morceau entier, ou d'une seule piste (stem). */
export async function renderProject(p: Project, buffers: Map<string, AudioBuffer>, onlyTrack?: string): Promise<AudioBuffer> {
  const beats = songBeats(p);
  if (beats <= 0) throw new Error('Le morceau est vide.');
  const rate = 48000;
  const seconds = beatsToSec(beats, p.bpm) + 1.5; // queue des notes
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const mixer = createMixer(ctx);
  const project = onlyTrack
    ? { ...p, tracks: p.tracks.filter((t) => t.id === onlyTrack).map((t) => ({ ...t, mute: false, solo: false })) }
    : p;
  syncMixer(ctx, mixer, project);
  const anySolo = project.tracks.some((t) => t.solo);
  const playable = { ...project, tracks: project.tracks.filter((t) => !t.mute && (!anySolo || t.solo)) };
  scheduleRange(ctx, mixer, playable, buffers, 0, beats + 1, (b) => beatsToSec(b, p.bpm), true);
  return ctx.startRendering();
}
