import { engine } from '../audio/engine';
import { newTrack, uid, updateTrack } from '../model/project';
import { importMidi } from '../midi/midi';
import { saveAsset } from '../storage/db';
import { fail, store } from './store';

export async function importFiles(files: File[], trackId: string) {
  for (const file of files) {
    try {
      const at = engine.position;
      const project = store.get().project!;
      if (/\.midi?$/i.test(file.name)) {
        const data = await file.arrayBuffer();
        store.commit((p) => importMidi(p, data, file.name, at));
        continue;
      }
      const buffer = await engine.decode(file).catch(() => { throw new Error(`Format non reconnu : ${file.name}`); });
      const id = uid();
      await saveAsset({ id, projectId: project.id, name: file.name, blob: file });
      engine.buffers.set(id, buffer);
      store.commit((p) => {
        let target = p.tracks.find((t) => t.id === trackId && t.kind === 'audio');
        let next = p;
        // plusieurs fichiers : un par piste (cas des stems)
        if (!target || files.length > 1) {
          target = { ...newTrack('audio', p.tracks.length), name: file.name.replace(/\.[^.]+$/, '') };
          next = { ...p, tracks: [...p.tracks, target] };
        }
        return updateTrack(next, target.id, (t) => ({
          ...t, clips: [...t.clips, { id: uid(), type: 'audio', name: file.name, assetId: id, start: at, offset: 0, duration: buffer.duration, gain: 1, fadeIn: 0, fadeOut: 0 }],
        }));
      });
    } catch (e) { fail(e); }
  }
}

/** Charge un son dans le sampler d'une piste instrument. */
export async function loadSample(file: File, trackId: string) {
  try {
    const buffer = await engine.decode(file).catch(() => { throw new Error(`Format non reconnu : ${file.name}`); });
    const id = uid();
    await saveAsset({ id, projectId: store.get().project!.id, name: file.name, blob: file });
    engine.buffers.set(id, buffer);
    store.commit((p) => updateTrack(p, trackId, (t) => ({ ...t, instrument: 'sampler', sample: { assetId: id, name: file.name } })));
  } catch (e) { fail(e); }
}
