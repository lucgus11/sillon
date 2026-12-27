import { describe, expect, it } from 'vitest';
import { detectPeriod } from '../src/dsp/pitch';
import { audibleLength, normalize, pitchShift, reverse, timeStretch } from '../src/dsp/stretch';
import { LOOPS, loopNotes } from '../src/loops/library';
import { valueAt } from '../src/model/automation';

const SR = 48000;
const sine = Float32Array.from({ length: SR }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / SR));
const hz = (x: Float32Array) => SR / detectPeriod(x.subarray(12000, 16096), SR);

describe('traitements audio', () => {
  it.each([1.25, 0.8])('étire (×%f) sans changer la hauteur', (ratio) => {
    const [out] = timeStretch([sine], ratio, SR);
    expect(out.length).toBe(Math.round(SR * ratio));
    expect(hz(out)).toBeCloseTo(220, 0);
  });
  it('change la hauteur sans changer la durée', () => {
    const [out] = pitchShift([sine], 12, SR);
    expect(Math.abs(out.length - SR)).toBeLessThan(2);
    expect(hz(out)).toBeCloseTo(440, 0);
  });
  it('inverse et normalise sans modifier l’original', () => {
    const x = Float32Array.of(0.1, 0.2, -0.4);
    expect([...reverse([x])[0]]).toEqual([x[2], x[1], x[0]]);
    expect(Math.max(...normalize([x])[0].map(Math.abs))).toBeCloseTo(0.89);
    expect(x[0]).toBeCloseTo(0.1);
  });
});

describe('automation', () => {
  const pts = [{ beat: 2, value: 1 }, { beat: 4, value: 0 }];
  it('interpole et prolonge les extrémités', () => {
    expect([valueAt(pts, 0), valueAt(pts, 3), valueAt(pts, 9), valueAt([], 1)]).toEqual([1, 0.5, 0, 1]);
  });
});

describe('boucles', () => {
  it('tiennent dans leur durée', () => {
    for (const l of LOOPS) {
      expect(l.notes.length).toBeGreaterThan(0);
      for (const n of l.notes) expect(n.start + n.duration).toBeLessThanOrEqual(l.bars * 4);
    }
  });
  it('se transposent, sauf la batterie', () => {
    const drum = LOOPS.find((l) => l.category === 'Batterie')!, bass = LOOPS.find((l) => l.category === 'Basse')!;
    expect(loopNotes(drum, 5)[0].pitch).toBe(drum.notes[0].pitch);
    expect(loopNotes(bass, 5)[0].pitch).toBe(bass.notes[0].pitch + 5);
  });
});

describe('gel de piste', () => {
  it('ignore le silence final', () => {
    const x = new Float32Array(SR * 3);
    x.fill(0.2, 0, SR);
    expect(audibleLength([x], SR) / SR).toBeCloseTo(1.05, 2);
  });
});
