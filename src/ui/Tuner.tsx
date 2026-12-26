import { useEffect, useState } from 'react';
import { engine } from '../audio/engine';
import { openInput } from '../audio/recorder';
import { describePitch } from '../dsp/note';
import { detectPeriod } from '../dsp/pitch';
import { useSession } from './session';

const DECIMATE = 4;

export function Tuner() {
  const { settings } = useSession();
  const [hz, setHz] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let timer = 0, closed = false;
    let stream: MediaStream | undefined, source: MediaStreamAudioSourceNode | undefined;
    (async () => {
      const ctx = engine.init();
      stream = await openInput(settings.deviceId);
      if (closed) return stream.getTracks().forEach((t) => t.stop());
      source = ctx.createMediaStreamSource(stream);
      const analyser = new AnalyserNode(ctx, { fftSize: 8192 });
      source.connect(analyser);
      const raw = new Float32Array(analyser.fftSize);
      const small = new Float32Array(analyser.fftSize / DECIMATE);
      const diff = new Float32Array(small.length / 2);
      timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(raw);
        for (let i = 0; i < small.length; i++) {
          let v = 0;
          for (let k = 0; k < DECIMATE; k++) v += raw[i * DECIMATE + k];
          small[i] = v / DECIMATE;
        }
        const rate = ctx.sampleRate / DECIMATE;
        const period = detectPeriod(small, rate, diff, 28); // jusqu'au Si grave d'une basse 5 cordes
        setHz(period ? rate / period : 0);
      }, 100);
    })().catch(() => setError('Micro inaccessible. Vérifie l’autorisation et les réglages.'));
    return () => { closed = true; clearInterval(timer); source?.disconnect(); stream?.getTracks().forEach((t) => t.stop()); };
  }, [settings.deviceId]);

  const pitch = hz ? describePitch(hz) : null;
  const ok = !!pitch && Math.abs(pitch.cents) <= 5;
  return (
    <div className="panel-pad tuner">
      <div className="note-name">{pitch?.name ?? '–'}</div>
      <div className="gauge">{pitch && <div className={`needle ${ok ? 'ok' : ''}`} style={{ left: `${50 + pitch.cents}%` }} />}</div>
      <p>{error || (pitch ? `${hz.toFixed(1)} Hz · ${ok ? 'juste' : pitch.cents < 0 ? 'trop bas, tends la corde' : 'trop haut, détends la corde'}` : 'Joue une seule corde à la fois.')}</p>
    </div>
  );
}
