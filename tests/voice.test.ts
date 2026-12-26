import { describe, expect, it } from 'vitest';
import { detectPeriod, nearestNote, PitchCorrector, type TuneSettings } from '../src/dsp/pitch';

const SR = 48000;
const settings: TuneSettings = { key: 0, scale: 1, amount: 1, speed: 0, transpose: 0 };
/** son harmonique proche d'une voyelle tenue */
const voice = (hz: number, n = SR) => Float32Array.from({ length: n }, (_, i) => {
  let v = 0;
  for (let h = 1; h <= 6; h++) v += Math.sin((2 * Math.PI * hz * h * i) / SR) / h;
  return v * 0.25;
});

function tune(input: Float32Array, s: TuneSettings) {
  const dsp = new PitchCorrector(SR);
  const out = new Float32Array(input.length);
  for (let i = 0; i + 128 <= input.length; i += 128) dsp.process(input.subarray(i, i + 128), out.subarray(i, i + 128), s);
  return { out, latency: dsp.latency };
}
const hzOf = (x: Float32Array) => SR / detectPeriod(x.subarray(24000, 28096), SR);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

describe('autotune', () => {
  it('choisit la note de la gamme', () => {
    expect(nearestNote(61.2, 0, 1)).toBe(62); // do# hors de do majeur
    expect(nearestNote(61.2, 0, 0)).toBe(61);
  });
  it.each([[226, 220], [213, 220], [452, 440], [135, 130.81]])('corrige %i Hz vers %f Hz', (from, to) => {
    expect(Math.abs(cents(hzOf(tune(voice(from), settings).out), to))).toBeLessThan(10);
  });
  it('transpose d’une octave', () => {
    expect(Math.abs(cents(hzOf(tune(voice(220), { ...settings, transpose: 12 }).out), 440))).toBeLessThan(15);
  });
  it('conserve le niveau et ne produit pas de valeurs aberrantes', () => {
    const { out } = tune(voice(226), settings);
    const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
    expect(rms(out.subarray(20000, 40000)) / rms(voice(226).subarray(20000, 40000))).toBeGreaterThan(0.8);
    expect(out.every((v) => Number.isFinite(v) && Math.abs(v) < 1.2)).toBe(true);
  });
  it('laisse passer le bruit (consonnes) en le retardant seulement', () => {
    let seed = 1;
    const noise = Float32Array.from({ length: SR }, () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.3; });
    const { out, latency } = tune(noise, settings);
    let err = 0;
    for (let i = 10000; i < 30000; i++) err = Math.max(err, Math.abs(out[i] - noise[i - latency]));
    expect(err).toBeLessThan(0.02);
  });
});
