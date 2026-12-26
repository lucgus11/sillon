import { describe, expect, it } from 'vitest';
import { describePitch } from '../src/dsp/note';
import { detectPeriod } from '../src/dsp/pitch';
import { driveCurve } from '../src/extensions/guitar/effects';

describe('accordeur', () => {
  it.each([[82.41, 'Mi1'], [110, 'La1'], [329.63, 'Mi3'], [440, 'La3'], [41.2, 'Mi0']])('reconnaît %f Hz', (hz, name) => {
    const rate = 12000;
    const x = Float32Array.from({ length: 2048 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / rate) + 0.1 * Math.sin((4 * Math.PI * hz * i) / rate));
    const found = describePitch(rate / detectPeriod(x, rate, undefined, 28));
    expect(found.name).toBe(name);
    expect(Math.abs(found.cents)).toBeLessThanOrEqual(3);
  });
});

describe('saturation', () => {
  it.each([[0.6, 0], [70, 0], [20, 0.4]])('reste bornée et sans décalage (k=%f)', (k, bias) => {
    const c = driveCurve(k, bias, 2049);
    expect(Math.max(...c.map(Math.abs))).toBeLessThanOrEqual(1.000001);
    expect(c[1024]).toBeCloseTo(0, 6);
  });
  it('laisse passer un signal faible dans les deux sens (fuzz)', () => {
    const c = driveCurve(145, 0.4, 2049);
    expect(c[1024 + 50]).toBeGreaterThan(0.5);
    expect(c[1024 - 50]).toBeLessThan(-0.3);
  });
});
