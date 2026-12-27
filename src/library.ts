/** Boucles originales écrites sous forme de notes : elles suivent le tempo et restent modifiables. */
import { uid } from '../model/project';
import type { Note } from '../model/types';

export interface Loop {
  name: string; category: 'Batterie' | 'Basse' | 'Accords' | 'Mélodie';
  instrument: string; bars: number; notes: Omit<Note, 'id'>[];
}

const note = (pitch: number, start: number, duration: number, velocity = 0.8) => ({ pitch, start, duration, velocity });

/** Une mesure par chaîne de 16 pas ; « x » fort, « o » doux. */
function beat(name: string, lanes: Record<number, string>): Loop {
  const notes = Object.entries(lanes).flatMap(([pitch, steps]) =>
    [...steps].flatMap((c, i) => (c === '.' ? [] : [note(+pitch, i / 4, 0.25, c === 'x' ? 0.9 : 0.45)])));
  return { name, category: 'Batterie', instrument: 'drums', bars: Math.max(...Object.values(lanes).map((l) => l.length)) / 16, notes };
}

const KICK = 36, SNARE = 38, CLAP = 39, HAT = 42, OPEN = 46;

const DRUMS: Loop[] = [
  beat('Rock', { [KICK]: 'x.......x.x.....', [SNARE]: '....x.......x...', [HAT]: 'x.o.x.o.x.o.x.o.' }),
  beat('Pop', { [KICK]: 'x......xx.......', [SNARE]: '....x.......x...', [HAT]: 'x.x.x.x.x.x.x.x.' }),
  beat('Boom bap', { [KICK]: 'x.........xx....', [SNARE]: '....x.......x...', [HAT]: 'x.o.x.o.x.o.x.oo' }),
  beat('Trap', { [KICK]: 'x......x..x.....', [CLAP]: '........x.......', [HAT]: 'xoxoxoxoxoxxxxxx' }),
  beat('House', { [KICK]: 'x...x...x...x...', [CLAP]: '....x.......x...', [OPEN]: '..o...o...o...o.' }),
  beat('Reggaeton', { [KICK]: 'x...x...x...x...', [SNARE]: '...x..x....x..x.', [HAT]: 'x.o.x.o.x.o.x.o.' }),
  beat('Reggae', { [KICK]: '........x.......', [SNARE]: '........o.......', [HAT]: '..x...x...x...x.' }),
];

// progressions en do : [fondamentale MIDI, intervalles]
const MAJ = [0, 4, 7], MIN = [0, 3, 7];
type Chord = [number, number[]];
const POP: Chord[] = [[60, MAJ], [55, MAJ], [57, MIN], [53, MAJ]];
const SAD: Chord[] = [[57, MIN], [53, MAJ], [60, MAJ], [55, MAJ]];
const DOOWOP: Chord[] = [[60, MAJ], [57, MIN], [53, MAJ], [55, MAJ]];

const chords = (name: string, instrument: string, prog: Chord[]): Loop => ({
  name, category: 'Accords', instrument, bars: 4,
  notes: prog.flatMap(([root, iv], bar) => iv.map((i) => note(root + i, bar * 4, 3.9, 0.6))),
});
const bass = (name: string, prog: Chord[], pattern: [number, number, number?][]): Loop => ({
  name, category: 'Basse', instrument: 'bass', bars: 4,
  notes: prog.flatMap(([root], bar) => pattern.map(([at, len, up = 0]) => note(root - 24 + up, bar * 4 + at, len, 0.85))),
});
const arpeggio = (name: string, instrument: string, prog: Chord[], order: number[]): Loop => ({
  name, category: 'Mélodie', instrument, bars: 4,
  notes: prog.flatMap(([root, iv], bar) =>
    Array.from({ length: 8 }, (_, i) => {
      const k = order[i % order.length];
      return note(root + (k === 3 ? 12 : iv[k]), bar * 4 + i / 2, 0.45, i % 2 ? 0.5 : 0.7);
    })),
});

export const LOOPS: Loop[] = [
  ...DRUMS,
  bass('Basse droite', POP, [0, 1, 2, 3].flatMap((i) => [[i, 0.45], [i + 0.5, 0.45]] as [number, number][])),
  bass('Basse octaves', SAD, [0, 1, 2, 3].flatMap((i) => [[i, 0.4], [i + 0.5, 0.4, 12]] as [number, number, number?][])),
  bass('Basse syncopée', DOOWOP, [[0, 1], [1.5, 0.5], [2.5, 1], [3.5, 0.5, 7]]),
  chords('Accords pop', 'piano', POP),
  chords('Nappe mélancolique', 'pad', SAD),
  chords('Années 50', 'epiano', DOOWOP),
  arpeggio('Arpège clair', 'piano', POP, [0, 1, 2, 3]),
  arpeggio('Arpège synthé', 'lead', SAD, [0, 2, 3, 2, 1, 2]),
];

/** Notes prêtes à poser dans un clip, transposées de `key` demi-tons (la batterie ne bouge pas). */
export function loopNotes(loop: Loop, key: number): Note[] {
  const shift = loop.category === 'Batterie' ? 0 : key > 6 ? key - 12 : key;
  return loop.notes.map((n) => ({ ...n, id: uid(), pitch: n.pitch + shift }));
}
