/** Traitements d'un clip audio : créent un nouveau fichier, l'original reste disponible pour « Annuler ». */
import { renderProject } from '../audio/export';
import { engine } from '../audio/engine';
import { bufferToWav, encodeWav } from '../audio/wav';
import { audibleLength, normalize, pitchShift, reverse, timeStretch } from '../dsp/stretch';
import { newTrack, uid, updateClip } from '../model/project';
import type { AudioClip, Project, Track } from '../model/types';
import { saveAsset } from '../storage/db';
import { store } from './store';

async function addAsset(projectId: string, name: string, blob: Blob) {
  const id = uid();
  await saveAsset({ id, projectId, name, blob });
  engine.buffers.set(id, await engine.decode(blob));
  return id;
}

export type ClipOp = { type: 'reverse' } | { type: 'normalize' } | { type: 'pitch'; semitones: number } | { type: 'stretch'; ratio: number };

export async function processClip(clip: AudioClip, op: ClipOp) {
  const buffer = engine.buffers.get(clip.assetId);
  if (!buffer) throw new Error('Fichier audio introuvable.');
  await new Promise((r) => setTimeout(r, 30)); // laisse l'interface afficher l'attente
  const from = Math.round(clip.offset * buffer.sampleRate), to = from + Math.round(clip.duration * buffer.sampleRate);
  let data: Float32Array[] = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice(from, to));
  const rate = buffer.sampleRate;
  if (op.type === 'reverse') data = reverse(data);
  else if (op.type === 'normalize') data = normalize(data);
  else if (op.type === 'pitch') data = pitchShift(data, op.semitones, rate);
  else data = timeStretch(data, op.ratio, rate);
  const assetId = await addAsset(store.get().project!.id, clip.name, encodeWav(data, rate, 24));
  const duration = data[0].length / rate;
  store.commit((p) => updateClip(p, clip.id, (c) => ({ ...(c as AudioClip), assetId, offset: 0, duration })));
}

/** « Gel » : transforme une piste (instrument, effets...) en audio, et coupe l'originale. */
export async function bounceTrack(project: Project, track: Track) {
  if (!track.clips.length) throw new Error('Cette piste est vide.');
  const buffer = await renderProject(project, engine.buffers, track.id, true);
  const name = `${track.name} (gelée)`;
  const assetId = await addAsset(project.id, name, bufferToWav(buffer, 24));
  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)];
  const duration = audibleLength(channels, buffer.sampleRate) / buffer.sampleRate;
  store.commit((p) => {
    const frozen: Track = {
      ...newTrack('audio', p.tracks.length), name, color: track.color,
      volume: track.volume, pan: track.pan, automation: track.automation,
      clips: [{ id: uid(), type: 'audio', name, assetId, start: 0, offset: 0, duration, gain: 1, fadeIn: 0, fadeOut: 0 }],
    };
    return { ...p, tracks: p.tracks.flatMap((t) => (t.id === track.id ? [{ ...t, mute: true, solo: false }, frozen] : [t])) };
  });
}

