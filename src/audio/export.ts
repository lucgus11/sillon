import { effects } from '../extensions/registry';
import { beatsToSec, songBeats } from '../model/project';
import type { Project } from '../model/types';
import { createMixer, prepareEffects, scheduleRange, syncMixer } from './graph';

/** Rendu hors ligne du morceau entier, ou d'une seule piste (stem). */
export async function renderProject(p: Project, buffers: Map<string, AudioBuffer>, onlyTrack?: string, bare = false): Promise<AudioBuffer> {
  const beats = songBeats(p);
  if (beats <= 0) throw new Error('Le morceau est vide.');
  const rate = 48000;
  // piste seule : sans le traitement général. `bare` (gel) : sans volume, pan ni automation, repris par la nouvelle piste
  const project: Project = onlyTrack
    ? {
      ...p, masterEffects: [], masterVolume: bare ? 1 : p.masterVolume,
      tracks: p.tracks.filter((t) => t.id === onlyTrack)
        .map((t) => ({ ...t, mute: false, solo: false, ...(bare ? { volume: 1, pan: 0, automation: [] } : {}) })),
    }
    : p;
  // traîne des notes, de la réverbe et de l'écho
  const tail = Math.max(1.5, ...[...project.tracks.flatMap((t) => t.effects), ...(project.masterEffects ?? [])].filter((e) => e.enabled).map((e) => effects.get(e.type)?.tail ?? 0));
  const seconds = beatsToSec(beats, p.bpm) + tail;
  const ctx = new OfflineAudioContext(2, Math.ceil((seconds + 0.2) * rate), rate);
  await prepareEffects(ctx);
  const mixer = createMixer(ctx);
  syncMixer(ctx, mixer, project);
  const anySolo = project.tracks.some((t) => t.solo);
  const playable = { ...project, tracks: project.tracks.filter((t) => !t.mute && (!anySolo || t.solo)) };
  scheduleRange(ctx, mixer, playable, buffers, 0, beats + 1, (b) => beatsToSec(b, p.bpm), true);
  const rendered = await ctx.startRendering();
  // retire le retard introduit par les effets
  const skip = Math.round(mixer.latency * rate);
  const trimmed = new AudioBuffer({ numberOfChannels: 2, length: Math.ceil(seconds * rate), sampleRate: rate });
  for (let c = 0; c < 2; c++) trimmed.copyToChannel(rendered.getChannelData(c).subarray(skip, skip + trimmed.length), c);
  return trimmed;
}
