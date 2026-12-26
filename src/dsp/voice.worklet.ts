import { Gate } from './gate';
import { PitchCorrector } from './pitch';

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort }

const param = (name: string, defaultValue: number) => ({ name, defaultValue, automationRate: 'k-rate' as const });
type Params = Record<string, Float32Array>;

abstract class Disposable extends AudioWorkletProcessor {
  protected alive = true;
  constructor() { super(); this.port.onmessage = () => { this.alive = false; }; }
}

class Tune extends Disposable {
  static get parameterDescriptors() {
    return [param('key', 0), param('scale', 1), param('amount', 100), param('speed', 30), param('transpose', 0)];
  }
  private dsp = new PitchCorrector(sampleRate);
  private mono = new Float32Array(128);
  process(inputs: Float32Array[][], outputs: Float32Array[][], p: Params) {
    const input = inputs[0], out = outputs[0];
    this.mono.fill(0);
    for (const c of input) for (let i = 0; i < c.length; i++) this.mono[i] += c[i] / input.length;
    this.dsp.process(this.mono, out[0], {
      key: p.key[0], scale: p.scale[0], amount: p.amount[0] / 100, speed: p.speed[0], transpose: p.transpose[0],
    });
    for (let c = 1; c < out.length; c++) out[c].set(out[0]);
    return this.alive;
  }
}

class GateProcessor extends Disposable {
  static get parameterDescriptors() { return [param('threshold', -45)]; }
  private dsp = new Gate(sampleRate);
  process(inputs: Float32Array[][], outputs: Float32Array[][], p: Params) {
    if (inputs[0].length) this.dsp.process(inputs[0], outputs[0], p.threshold[0]);
    return this.alive;
  }
}

registerProcessor('sillon-tune', Tune);
registerProcessor('sillon-gate', GateProcessor);
