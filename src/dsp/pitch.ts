/** Correction de justesse temps réel : détection YIN + resynthèse PSOLA. Sans dépendance, testable. */

export const SCALES = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], // chromatique
  [0, 2, 4, 5, 7, 9, 11], // majeur
  [0, 2, 3, 5, 7, 8, 10], // mineur naturel
  [0, 2, 4, 7, 9], // pentatonique majeure
  [0, 3, 5, 7, 10], // pentatonique mineure
];

export const MIN_HZ = 75, MAX_HZ = 1000;

/** Note MIDI (entière) de la gamme la plus proche d'une note fractionnaire. */
export function nearestNote(note: number, key: number, scale: number): number {
  const steps = SCALES[scale] ?? SCALES[0];
  let best = Math.round(note), dist = Infinity;
  for (let n = Math.floor(note) - 3; n <= Math.ceil(note) + 3; n++) {
    if (!steps.includes((((n - key) % 12) + 12) % 12)) continue;
    const d = Math.abs(n - note);
    if (d < dist) { dist = d; best = n; }
  }
  return best;
}

/** YIN : renvoie la période en échantillons, ou 0 si le son n'est pas « voisé ». */
export function detectPeriod(
  x: Float32Array, sampleRate: number, diff: Float32Array = new Float32Array(x.length >> 1), minHz = MIN_HZ,
): number {
  const min = Math.floor(sampleRate / MAX_HZ);
  const max = Math.min(Math.ceil(sampleRate / minHz) + 1, x.length >> 1);
  const w = x.length - max;
  let energy = 0;
  for (let i = 0; i < w; i++) energy += x[i] * x[i];
  if (energy / w < 1e-5) return 0; // silence
  let sum = 0;
  diff[0] = 1;
  for (let tau = 1; tau < max; tau++) {
    let d = 0;
    for (let i = 0; i < w; i++) { const e = x[i] - x[i + tau]; d += e * e; }
    sum += d;
    diff[tau] = sum ? (d * tau) / sum : 1;
  }
  for (let tau = min; tau < max - 1; tau++) {
    if (diff[tau] >= 0.15) continue;
    while (tau + 1 < max - 1 && diff[tau + 1] < diff[tau]) tau++;
    const a = diff[tau - 1], b = diff[tau], c = diff[tau + 1];
    const den = a - 2 * b + c;
    return tau + (den ? (0.5 * (a - c)) / den : 0);
  }
  return 0;
}

export interface TuneSettings {
  key: number; scale: number;
  /** 0..1 : part de la correction appliquée */
  amount: number;
  /** temps de réaction en ms : 0 = effet « robot » */
  speed: number;
  /** décalage en demi-tons */
  transpose: number;
}

const SIZE = 16384, MASK = SIZE - 1, HOP = 512;

export class PitchCorrector {
  /** retard introduit, en échantillons */
  readonly latency: number;
  private input = new Float32Array(SIZE);
  private out = new Float32Array(SIZE);
  private weight = new Float32Array(SIZE);
  private time = 0;
  private synth = 256; // prochain grain, en temps de sortie (aucun avant le temps 0)
  private mark = 0; // dernier repère de période, en temps d'entrée
  private period = 0; // 0 = non voisé
  private shift = 0; // correction courante, en demi-tons
  private readonly frame: Float32Array;
  private readonly diff: Float32Array;
  private readonly dec: number;

  constructor(private sampleRate: number) {
    this.latency = Math.ceil((2.5 * sampleRate) / MIN_HZ);
    this.dec = sampleRate > 60000 ? 8 : 4; // détection sur un signal réduit : bien moins de calcul
    this.frame = new Float32Array(512);
    this.diff = new Float32Array(256);
  }

  private analyse(s: TuneSettings) {
    const { dec, frame } = this;
    const start = this.time - frame.length * dec;
    for (let i = 0; i < frame.length; i++) {
      let v = 0;
      for (let k = 0; k < dec; k++) v += this.input[(start + i * dec + k) & MASK];
      frame[i] = v / dec;
    }
    const p = detectPeriod(frame, this.sampleRate / dec, this.diff) * dec;
    this.period = p;
    if (!p) return;
    const note = 69 + 12 * Math.log2(this.sampleRate / p / 440);
    const wanted = (nearestNote(note, s.key, s.scale) - note) * s.amount + s.transpose;
    const k = s.speed <= 0 ? 1 : 1 - Math.exp(-HOP / ((s.speed / 1000) * this.sampleRate));
    this.shift += (wanted - this.shift) * k;
  }

  /** Repère suivant : une période plus loin, calé par corrélation pour éviter les ruptures de phase. */
  private nextMark(prev: number, T: number): number {
    const span = Math.round(T / 8), len = Math.round(T);
    let best = prev + len, score = -Infinity;
    for (let o = -span; o <= span; o++) {
      const c = prev + len + o;
      let dot = 0, norm = 1e-9;
      for (let i = -(len >> 1); i < len >> 1; i += 2) {
        const b = this.input[(c + i) & MASK];
        dot += this.input[(prev + i) & MASK] * b;
        norm += b * b;
      }
      const r = dot / Math.sqrt(norm);
      if (r > score) { score = r; best = c; }
    }
    return best;
  }

  private grain() {
    const voiced = this.period > 0;
    const T = voiced ? this.period : 256;
    const half = Math.round(T);
    const target = this.synth - this.latency;
    let centre = Math.round(target);
    if (voiced) {
      if (Math.abs(target - this.mark) > 2 * T) this.mark = centre; // reprise après un passage non voisé
      while (this.mark + T / 2 < target) this.mark = this.nextMark(this.mark, T);
      centre = this.mark;
    }
    const at = Math.round(this.synth);
    for (let i = -half; i < half; i++) {
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / half);
      this.out[(at + i) & MASK] += this.input[(centre + i) & MASK] * w;
      this.weight[(at + i) & MASK] += w;
    }
    this.synth += voiced ? T / 2 ** (this.shift / 12) : T;
  }

  process(input: Float32Array, output: Float32Array, s: TuneSettings) {
    for (let n = 0; n < output.length; n++) {
      this.input[this.time & MASK] = input[n] ?? 0;
      this.time++;
      if (this.time % HOP === 0) this.analyse(s);
      const now = this.time - 1;
      // prépare tous les grains qui peuvent toucher l'échantillon de sortie courant
      while (this.synth - (this.period || 256) <= now) this.grain();
      const i = now & MASK;
      output[n] = this.weight[i] > 1e-6 ? this.out[i] / Math.max(this.weight[i], 0.5) : 0;
      this.out[i] = 0;
      this.weight[i] = 0;
    }
  }
}
