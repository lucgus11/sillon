import { describe, expect, it } from 'vitest';
import { encodeWav } from '../src/audio/wav';
import { exportMidi, importMidi } from '../src/midi/midi';
import { newProject, newTrack, splitClip } from '../src/model/project';
import type { AudioClip, MidiClip } from '../src/model/types';

const midiClip: MidiClip = {
  id: 'c', type: 'midi', name: 'x', start: 4, length: 4,
  notes: [{ id: 'a', pitch: 60, start: 0, duration: 3, velocity: 0.8 }, { id: 'b', pitch: 64, start: 3, duration: 1, velocity: 0.8 }],
};

describe('découpe', () => {
  it('partage les notes et raccourcit celle qui dépasse', () => {
    const [a, b] = splitClip(midiClip, 6, 120) as [MidiClip, MidiClip];
    expect(a.length).toBe(2);
    expect(a.notes.map((n) => n.duration)).toEqual([2]);
    expect(b.start).toBe(6);
    expect(b.notes[0].start).toBe(1);
  });
  it('décale le point de lecture audio', () => {
    const c: AudioClip = { id: 'a', type: 'audio', name: 'x', assetId: 'z', start: 0, offset: 1, duration: 4, gain: 1, fadeIn: 0, fadeOut: 0 };
    const [a, b] = splitClip(c, 2, 120) as [AudioClip, AudioClip];
    expect([a.duration, b.offset, b.duration]).toEqual([1, 2, 3]);
  });
  it('refuse une coupe hors du clip', () => expect(splitClip(midiClip, 2, 120)).toBeNull());
});

describe('fichiers', () => {
  it('écrit un WAV 24 bits de la bonne taille', () => {
    expect(encodeWav([new Float32Array(100), new Float32Array(100)], 48000, 24).size).toBe(44 + 600);
  });
  it('fait un aller-retour MIDI', async () => {
    const p = newProject('t');
    const t = newTrack('drums', 1);
    t.clips = [midiClip];
    p.tracks.push(t);
    const back = importMidi(newProject('u'), await exportMidi(p).arrayBuffer(), 'f.mid', 0);
    const track = back.tracks.at(-1)!;
    expect(track.kind).toBe('drums');
    expect((track.clips[0] as MidiClip).notes.map((n) => [n.pitch, n.start])).toEqual([[60, 4], [64, 7]]);
  });
});
