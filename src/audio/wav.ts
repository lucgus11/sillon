/** Encodage WAV PCM 16 ou 24 bits. */
export function encodeWav(channels: Float32Array[], sampleRate: number, bits: 16 | 24 = 24): Blob {
  const n = channels[0]?.length ?? 0;
  const bytes = bits / 8;
  const size = n * channels.length * bytes;
  const view = new DataView(new ArrayBuffer(44 + size));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); view.setUint32(4, 36 + size, true); str(8, 'WAVE'); str(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels.length, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * channels.length * bytes, true);
  view.setUint16(32, channels.length * bytes, true); view.setUint16(34, bits, true);
  str(36, 'data'); view.setUint32(40, size, true);
  const max = 2 ** (bits - 1) - 1;
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (const ch of channels) {
      const v = Math.round(Math.max(-1, Math.min(1, ch[i])) * max);
      if (bits === 16) view.setInt16(o, v, true);
      else { view.setUint8(o, v & 255); view.setUint8(o + 1, (v >> 8) & 255); view.setUint8(o + 2, (v >> 16) & 255); }
      o += bytes;
    }
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}

export const bufferToWav = (b: AudioBuffer, bits: 16 | 24 = 24) =>
  encodeWav(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), b.sampleRate, bits);
