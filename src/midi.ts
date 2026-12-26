import { Midi } from '@tonejs/midi';
import { newTrack, uid } from '../model/project';
import type { Project, Track } from '../model/types';

export type NoteHandler = (pitch: number, velocity: number, on: boolean) => void;

/** Écoute tous les claviers / pads MIDI, y compris branchés après coup. */
export async function connectMidi(onNote: NoteHandler, onDevices: (names: string[]) => void): Promise<void> {
  if (!('requestMIDIAccess' in navigator)) throw new Error('Ce navigateur ne gère pas le MIDI.');
  const access = await navigator.requestMIDIAccess();
  const bind = () => {
    const names: string[] = [];
    access.inputs.forEach((input) => {
      names.push(input.name ?? 'Appareil MIDI');
      input.onmidimessage = (e) => {
        const [status, pitch, vel] = e.data!;
        const cmd = status & 0xf0;
        if (cmd === 0x90 && vel > 0) onNote(pitch, vel / 127, true);
        else if (cmd === 0x80 || cmd === 0x90) onNote(pitch, 0, false);
      };
    });
    onDevices(names);
  };
  access.onstatechange = bind;
  bind();
}

/** Ajoute une piste par piste MIDI non vide du fichier (positions converties en temps). */
export function importMidi(p: Project, data: ArrayBuffer, fileName: string, at: number): Project {
  const midi = new Midi(data);
  const ppq = midi.header.ppq;
  const added: Track[] = [];
  midi.tracks.filter((t) => t.notes.length).forEach((t, i) => {
    const drums = t.channel === 9;
    const track = newTrack(drums ? 'drums' : 'instrument', p.tracks.length + i);
    const notes = t.notes.map((n) => ({ id: uid(), pitch: n.midi, start: n.ticks / ppq, duration: Math.max(0.05, n.durationTicks / ppq), velocity: n.velocity }));
    const end = notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0);
    track.name = t.name || track.name;
    track.clips = [{ id: uid(), type: 'midi', name: fileName, start: at, length: Math.ceil(end / p.beatsPerBar) * p.beatsPerBar, notes }];
    added.push(track);
  });
  if (!added.length) throw new Error('Aucune note dans ce fichier MIDI.');
  return { ...p, tracks: [...p.tracks, ...added] };
}

export function exportMidi(p: Project): Blob {
  const midi = new Midi();
  midi.header.setTempo(p.bpm);
  const ppq = midi.header.ppq;
  let channel = 0;
  for (const t of p.tracks.filter((t) => t.kind !== 'audio')) {
    const out = midi.addTrack();
    out.name = t.name;
    if (t.kind === 'drums') out.channel = 9;
    else { if (channel === 9) channel++; out.channel = channel++ % 16; }
    for (const c of t.clips) {
      if (c.type !== 'midi') continue;
      for (const n of c.notes) {
        if (n.start >= c.length) continue;
        out.addNote({ midi: n.pitch, ticks: Math.round((c.start + n.start) * ppq), durationTicks: Math.round(Math.min(n.duration, c.length - n.start) * ppq), velocity: n.velocity });
      }
    }
  }
  return new Blob([midi.toArray() as Uint8Array<ArrayBuffer>], { type: 'audio/midi' });
}
