/** Anti-bruit : atténue le signal sous le seuil. */
export class Gate {
  private env = 0;
  private gain = 1;
  private hold = 0;
  constructor(private sampleRate: number) {}
  process(input: Float32Array[], output: Float32Array[], thresholdDb: number) {
    const threshold = 10 ** (thresholdDb / 20);
    const fall = Math.exp(-1 / (0.02 * this.sampleRate));
    const open = 1 - Math.exp(-1 / (0.002 * this.sampleRate));
    const close = 1 - Math.exp(-1 / (0.08 * this.sampleRate));
    for (let n = 0; n < output[0].length; n++) {
      let peak = 0;
      for (const c of input) peak = Math.max(peak, Math.abs(c[n]));
      this.env = Math.max(peak, this.env * fall);
      if (this.env >= threshold) this.hold = this.sampleRate * 0.1;
      else if (this.hold > 0) this.hold--;
      const target = this.hold > 0 ? 1 : 0;
      this.gain += (target - this.gain) * (target ? open : close);
      output.forEach((c, i) => (c[n] = (input[i] ?? input[0])[n] * this.gain));
    }
  }
}
