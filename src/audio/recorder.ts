/** Capture PCM via AudioWorklet : permet de caler précisément la prise sur la timeline. */
const WORKLET = `
class Capture extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input.length) this.port.postMessage({ frame: currentFrame, channels: input.map(c => c.slice()) });
    return true;
  }
}
registerProcessor('sillon-capture', Capture);
`;

const loaded = new WeakSet<BaseAudioContext>();

export interface Take { channels: Float32Array[]; sampleRate: number; /** instant ctx du 1er échantillon */ startTime: number }

export async function openInput(deviceId: string): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Micro indisponible (il faut HTTPS).');
  return navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      // traitements « appel vidéo » désactivés : ils abîment la musique
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    },
  });
}

export class Recorder {
  private blocks: Float32Array[][] = [];
  private firstFrame = -1;
  private constructor(
    private ctx: AudioContext, readonly stream: MediaStream,
    private source: MediaStreamAudioSourceNode, private node: AudioWorkletNode,
  ) {
    node.port.onmessage = (e: MessageEvent<{ frame: number; channels: Float32Array[] }>) => {
      if (this.firstFrame < 0) this.firstFrame = e.data.frame;
      this.blocks.push(e.data.channels);
    };
  }

  static async open(ctx: AudioContext, deviceId: string, monitorTo?: AudioNode): Promise<Recorder> {
    const stream = await openInput(deviceId);
    if (!loaded.has(ctx)) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      loaded.add(ctx);
    }
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'sillon-capture', { numberOfInputs: 1, numberOfOutputs: 1 });
    source.connect(node);
    node.connect(ctx.destination); // sortie silencieuse, nécessaire pour que le nœud tourne
    if (monitorTo) source.connect(monitorTo);
    return new Recorder(ctx, stream, source, node);
  }

  /** Latence d'entrée annoncée par le navigateur (souvent absente). */
  get inputLatency(): number {
    return (this.stream.getAudioTracks()[0]?.getSettings() as { latency?: number })?.latency ?? 0;
  }

  close(): Take | null {
    this.node.port.onmessage = null;
    this.source.disconnect(); this.node.disconnect();
    this.stream.getTracks().forEach((t) => t.stop());
    if (!this.blocks.length) return null;
    const count = this.blocks[0].length;
    const length = this.blocks.reduce((n, b) => n + b[0].length, 0);
    const channels = Array.from({ length: count }, () => new Float32Array(length));
    let o = 0;
    for (const b of this.blocks) { channels.forEach((c, i) => c.set(b[i] ?? b[0], o)); o += b[0].length; }
    return { channels, sampleRate: this.ctx.sampleRate, startTime: this.firstFrame / this.ctx.sampleRate };
  }
}
