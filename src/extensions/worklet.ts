import url from '../../dsp/voice.worklet.ts?worker&url';
import type { EffectNode } from '../registry';

const loading = new WeakMap<BaseAudioContext, Promise<void>>();

export function loadVoiceWorklet(ctx: BaseAudioContext): Promise<void> {
  let p = loading.get(ctx);
  if (!p) {
    p = ctx.audioWorklet.addModule(url);
    p.catch(() => loading.delete(ctx));
    loading.set(ctx, p);
  }
  return p;
}

export function workletEffect(ctx: BaseAudioContext, name: string): EffectNode {
  const node = new AudioWorkletNode(ctx, name, { outputChannelCount: [2] });
  return {
    input: node,
    output: node,
    set: (id, v) => { const p = node.parameters.get(id); if (p) p.value = v; },
    dispose: () => node.port.postMessage('stop'),
  };
}
