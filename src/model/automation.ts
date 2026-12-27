import type { AutomationPoint } from './types';

/** Valeur de l'automation (gain multiplicateur) à la position `beat`. */
export function valueAt(points: AutomationPoint[], beat: number): number {
  if (!points.length) return 1;
  if (beat <= points[0].beat) return points[0].value;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (beat < b.beat) return a.value + ((b.value - a.value) * (beat - a.beat)) / (b.beat - a.beat);
  }
  return points[points.length - 1].value;
}
