/** Traitements hors temps réel des clips audio. */

/** Étirement temporel WSOLA (la hauteur ne change pas). `ratio` = durée de sortie / durée d'entrée. */
export function timeStretch(channels: Float32Array[], ratio: number, sampleRate: number): Float32Array<ArrayBuffer>[] {
  const n = channels[0].length;
  const outLength = Math.max(1, Math.round(n * ratio));
  const frame = Math.round(sampleRate * 0.05) & ~1;
  const hop = frame >> 1;
  const search = Math.round(sampleRate * 0.012);
  const window = Float32Array.from({ length: frame }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frame));
  const out = channels.map(() => new Float32Array(outLength));
  const weight = new Float32Array(outLength);
  const ref = channels[0];
  let previous = -1;
  for (let at = 0; at < outLength; at += hop) {
    let pos = Math.min(Math.max(0, Math.round(at / ratio)), Math.max(0, n - frame));
    if (previous >= 0) {
      // cherche le segment qui prolonge le mieux le précédent
      const natural = previous + hop;
      let best = pos, score = -Infinity;
      for (let c = Math.max(0, pos - search); c <= Math.min(n - frame, pos + search); c += 2) {
        let dot = 0, norm = 1e-9;
        for (let i = 0; i < hop; i += 4) { const v = ref[c + i] ?? 0; dot += v * (ref[natural + i] ?? 0); norm += v * v; }
        const s = dot / Math.sqrt(norm);
        if (s > score) { score = s; best = c; }
      }
      pos = best;
    }
    previous = pos;
    for (let i = 0; i < frame && at + i < outLength; i++) {
      const w = at === 0 && i < hop ? 1 : window[i];
      weight[at + i] += w;
      for (let c = 0; c < channels.length; c++) out[c][at + i] += (channels[c][pos + i] ?? 0) * w;
    }
  }
  for (const o of out) for (let i = 0; i < outLength; i++) if (weight[i] > 1e-6) o[i] /= Math.max(weight[i], 0.5);
  return out;
}

/** Relit le signal `factor` fois plus vite (interpolation cubique). */
export function resample(x: Float32Array, factor: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.max(1, Math.round(x.length / factor)));
  const at = (i: number) => x[Math.max(0, Math.min(x.length - 1, i))];
  for (let n = 0; n < out.length; n++) {
    const p = n * factor, i = Math.floor(p), t = p - i;
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    out[n] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  return out;
}

export const pitchShift = (channels: Float32Array[], semitones: number, sampleRate: number) => {
  const f = 2 ** (semitones / 12);
  return timeStretch(channels, f, sampleRate).map((c) => resample(c, f));
};

/** Longueur utile : ignore le silence final, avec une petite marge. */
export function audibleLength(channels: Float32Array[], sampleRate: number): number {
  let last = 0;
  for (const c of channels) for (let i = c.length - 1; i > last; i--) if (Math.abs(c[i]) > 0.001) { last = i; break; }
  return Math.min(channels[0].length, last + Math.round(sampleRate * 0.05));
}

export const reverse = (channels: Float32Array[]) => channels.map((c) => new Float32Array(c).reverse());

export function normalize(channels: Float32Array[], target = 0.89): Float32Array<ArrayBuffer>[] {
  let peak = 0;
  for (const c of channels) for (const v of c) peak = Math.max(peak, Math.abs(v));
  const g = peak > 1e-5 ? target / peak : 1;
  return channels.map((c) => c.map((v) => v * g) as Float32Array<ArrayBuffer>);
}
