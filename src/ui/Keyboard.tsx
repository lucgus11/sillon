import { useEffect, useRef, useState } from 'react';
import { DRUM_LANES } from '../audio/drums';
import { SYNTHS } from '../audio/instruments';
import { updateTrack } from '../model/project';
import type { Track } from '../model/types';
import { connectMidi } from '../midi/midi';
import { loadSample } from './importFiles';
import { playLive } from './session';
import { fail, store } from './store';

// positions physiques des touches : fonctionne en AZERTY comme en QWERTY
const CODES = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'];

/** Branche clavier d'ordinateur et MIDI sur la piste sélectionnée, quel que soit l'onglet ouvert. */
export function useInstrumentInput(track: Track | undefined) {
  const ref = useRef(track);
  ref.current = track;
  const [octave, setOctave] = useState(4);
  const [devices, setDevices] = useState<string[]>([]);
  const octaveRef = useRef(octave);
  octaveRef.current = octave;

  useEffect(() => {
    const down = new Map<string, { track: Track; pitch: number }>();
    const onDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if ((e.target as HTMLElement).matches('input:not([type=range]):not([type=checkbox]), select, textarea')) return;
      if (e.code === 'KeyZ') return setOctave((o) => Math.max(1, o - 1));
      if (e.code === 'KeyX') return setOctave((o) => Math.min(7, o + 1));
      const i = CODES.indexOf(e.code);
      const t = ref.current;
      if (i < 0 || !t || t.kind === 'audio') return;
      const pitch = t.kind === 'drums' ? DRUM_LANES[DRUM_LANES.length - 1 - (i % DRUM_LANES.length)].pitch : (octaveRef.current + 1) * 12 + i;
      down.set(e.code, { track: t, pitch });
      playLive(t, pitch, 0.8, true);
    };
    const onUp = (e: KeyboardEvent) => {
      const k = down.get(e.code);
      if (k) { down.delete(e.code); playLive(k.track, k.pitch, 0, false); }
    };
    const releaseAll = () => { down.forEach((k) => playLive(k.track, k.pitch, 0, false)); down.clear(); };
    addEventListener('keydown', onDown);
    addEventListener('keyup', onUp);
    addEventListener('blur', releaseAll);
    return () => { releaseAll(); removeEventListener('keydown', onDown); removeEventListener('keyup', onUp); removeEventListener('blur', releaseAll); };
  }, []);

  const midiConnect = () => connectMidi((pitch, vel, on) => {
    const t = ref.current;
    if (t) playLive(t, pitch, vel, on);
  }, setDevices).catch((e) => fail(e instanceof DOMException ? new Error('Accès MIDI refusé.') : e));

  return { octave, setOctave, devices, midiConnect };
}

export function Keyboard({ track, input }: { track: Track; input: ReturnType<typeof useInstrumentInput> }) {
  const { octave, setOctave, devices, midiConnect } = input;
  const drums = track.kind === 'drums';

  const key = (pitch: number, label: string, className: string, style?: React.CSSProperties) => {
    let on = false;
    const press = (e: React.PointerEvent) => {
      (e.target as Element).releasePointerCapture?.(e.pointerId);
      on = true;
      playLive(track, pitch, 0.8, true);
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId || !on) return;
        on = false;
        playLive(track, pitch, 0, false);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', up);
      };
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    };
    return <button key={pitch} className={className} style={style} onPointerDown={press} onContextMenu={(e) => e.preventDefault()}>{label}</button>;
  };

  if (track.kind === 'audio') return <p className="panel-pad hint">Sélectionne une piste instrument ou batterie pour utiliser le clavier.</p>;

  const whites = Array.from({ length: 15 }, (_, i) => (octave + 1 + Math.floor(i / 7)) * 12 + [0, 2, 4, 5, 7, 9, 11][i % 7]);
  return (
    <div className="keyboard">
      <div className="toolbar">
        {!drums && (
          <>
            <label>Son <select value={track.instrument} onChange={(e) => store.commit((p) => updateTrack(p, track.id, (t) => ({ ...t, instrument: e.target.value })))}>
              {Object.entries(SYNTHS).map(([id, s]) => <option key={id} value={id}>{s.name}</option>)}
              <option value="sampler">Sampler (ton son)</option>
            </select></label>
            <button onClick={() => setOctave(Math.max(1, octave - 1))}>Octave −</button>
            <span>Do{octave - 1}</span>
            <button onClick={() => setOctave(Math.min(7, octave + 1))}>Octave +</button>
          </>
        )}
        {track.kind === 'instrument' && track.instrument === 'sampler' && (
          <label className="btn">{track.sample?.name ?? 'Choisir un son…'}
            <input type="file" accept="audio/*" hidden onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void loadSample(file, track.id);
            }} />
          </label>
        )}
        <button onClick={midiConnect}>Connecter un clavier MIDI</button>
        <span className="hint">{devices.join(', ')}</span>
      </div>
      {drums ? (
        <div className="pads">{DRUM_LANES.map((l) => key(l.pitch, l.name, 'pad'))}</div>
      ) : (
        <div className="piano">
          {whites.map((w) => key(w, w % 12 === 0 ? `Do${w / 12 - 2}` : '', 'white'))}
          {whites.slice(0, -1).map((w, i) => ([4, 11].includes(w % 12) ? null : key(w + 1, '', 'black', { left: `${((i + 1) / whites.length) * 100}%` })))}
        </div>
      )}
    </div>
  );
}
