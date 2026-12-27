import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { DRUM_LANES } from '../audio/drums';
import { uid, updateClip } from '../model/project';
import type { AudioClip, MidiClip, Note, Track } from '../model/types';
import { processClip, type ClipOp } from './clipTools';
import { drag, snapTo } from './hooks';
import { fail, store } from './store';

const change = (clip: MidiClip, fn: (notes: Note[]) => Note[], history = true) => {
  const apply = history ? store.commit : store.live;
  apply((p) => updateClip(p, clip.id, (c) => ({ ...(c as MidiClip), notes: fn((c as MidiClip).notes) })));
};

const audition = (t: Track, pitch: number) => {
  engine.noteOn(t, pitch, 0.8);
  setTimeout(() => engine.noteOff(t, pitch), 250);
};

function LengthBar({ clip, beatsPerBar }: { clip: MidiClip; beatsPerBar: number }) {
  const set = (length: number) => store.commit((p) => updateClip(p, clip.id, (c) => ({ ...c, length }) as MidiClip));
  return (
    <>
      <button onClick={() => set(Math.max(beatsPerBar, clip.length - beatsPerBar))}>− mesure</button>
      <button onClick={() => set(clip.length + beatsPerBar)}>+ mesure</button>
      <button onClick={() => store.commit((p) => updateClip(p, clip.id, (c) => {
        const m = c as MidiClip;
        const kept = m.notes.filter((n) => n.start < m.length);
        return { ...m, length: m.length * 2, notes: [...kept, ...kept.map((n) => ({ ...n, id: uid(), start: n.start + m.length }))] };
      }))}>Doubler</button>
    </>
  );
}

export function DrumGrid({ track, clip, beatsPerBar }: { track: Track; clip: MidiClip; beatsPerBar: number }) {
  const steps = Math.ceil(clip.length * 4);
  const find = (pitch: number, i: number) => clip.notes.find((n) => n.pitch === pitch && Math.round(n.start * 4) === i);
  return (
    <div className="editor">
      <div className="toolbar">
        <LengthBar clip={clip} beatsPerBar={beatsPerBar} />
        <button onClick={() => change(clip, () => [])}>Effacer</button>
      </div>
      <div className="grid-scroll">
        {DRUM_LANES.map((lane) => (
          <div className="drum-row" key={lane.pitch}>
            <button className="label" onClick={() => audition(track, lane.pitch)}>{lane.name}</button>
            {Array.from({ length: steps }, (_, i) => {
              const note = find(lane.pitch, i);
              return (
                <button key={i} aria-label={`${lane.name}, pas ${i + 1}`} aria-pressed={!!note}
                  className={`step ${note ? 'on' : ''} ${i % 4 === 0 ? 'beat' : ''}`}
                  onClick={() => {
                    if (note) change(clip, (ns) => ns.filter((n) => n.id !== note.id));
                    else { change(clip, (ns) => [...ns, { id: uid(), pitch: lane.pitch, start: i / 4, duration: 0.25, velocity: 0.8 }]); audition(track, lane.pitch); }
                  }} />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

const LOW = 24, HIGH = 96, ROW = 18, BEAT = 64;
const NAMES = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const noteName = (p: number) => `${NAMES[p % 12]}${Math.floor(p / 12) - 2}`;

export function PianoRoll({ track, clip, beatsPerBar }: { track: Track; clip: MidiClip; beatsPerBar: number }) {
  const [grid, setGrid] = useState(0.25);
  const [selected, setSelected] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const note = clip.notes.find((n) => n.id === selected);

  useEffect(() => {
    const mid = clip.notes.length ? clip.notes.reduce((s, n) => s + n.pitch, 0) / clip.notes.length : 62;
    if (scroller.current) scroller.current.scrollTop = (HIGH - mid) * ROW - scroller.current.clientHeight / 2;
  }, [clip.id]);

  const remove = (id: string) => change(clip, (ns) => ns.filter((n) => n.id !== id));

  // Suppr efface la note sélectionnée, pas tout le clip
  useEffect(() => {
    if (!note) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      e.preventDefault();
      e.stopPropagation();
      remove(note.id);
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  });

  const noteDown = (e: React.PointerEvent, n: Note, resize: boolean) => {
    e.stopPropagation();
    setSelected(n.id);
    let started = false;
    drag(e, (dx, dy) => {
      if (!started) { store.checkpoint(); started = true; }
      change(clip, (ns) => ns.map((k) => {
        if (k.id !== n.id) return k;
        if (resize) return { ...k, duration: Math.max(grid, snapTo(n.duration + dx / BEAT, grid)) };
        return {
          ...k,
          start: Math.max(0, Math.min(clip.length - grid, snapTo(n.start + dx / BEAT, grid))),
          pitch: Math.max(LOW, Math.min(HIGH, n.pitch - Math.round(dy / ROW))),
        };
      }), false);
    });
  };

  return (
    <div className="editor">
      <div className="toolbar">
        <label>Grille <select value={grid} onChange={(e) => setGrid(+e.target.value)}>
          <option value={1}>1/4</option><option value={0.5}>1/8</option><option value={0.25}>1/16</option><option value={0.125}>1/32</option>
        </select></label>
        <button onClick={() => change(clip, (ns) => ns.map((n) => ({ ...n, start: snapTo(n.start, grid) })))}>Quantifier</button>
        <LengthBar clip={clip} beatsPerBar={beatsPerBar} />
        {note && (
          <>
            <label>Vélocité <input type="range" min={0.05} max={1} step={0.05} value={note.velocity}
              onPointerDown={() => store.checkpoint()}
              onChange={(e) => change(clip, (ns) => ns.map((n) => (n.id === note.id ? { ...n, velocity: +e.target.value } : n)), false)} /></label>
            <button className="danger" onClick={() => remove(note.id)}>Supprimer la note</button>
          </>
        )}
      </div>
      <div className="grid-scroll" ref={scroller}>
        <div className="roll" style={{ height: (HIGH - LOW + 1) * ROW }}>
          <div className="keys">
            {Array.from({ length: HIGH - LOW + 1 }, (_, i) => HIGH - i).map((pitch) => (
              <button key={pitch} style={{ height: ROW }} className={NAMES[pitch % 12].includes('#') ? 'black' : ''}
                onClick={() => audition(track, pitch)}>{noteName(pitch)}</button>
            ))}
          </div>
          <div className="notes" style={{ width: clip.length * BEAT, backgroundSize: `${BEAT * beatsPerBar}px 100%, ${BEAT * grid}px 100%, 100% ${ROW}px` }}
            onClick={(e) => {
              if (e.target !== e.currentTarget) return;
              const r = e.currentTarget.getBoundingClientRect();
              const pitch = HIGH - Math.floor((e.clientY - r.top) / ROW);
              const start = Math.floor((e.clientX - r.left) / BEAT / grid) * grid;
              const id = uid();
              change(clip, (ns) => [...ns, { id, pitch, start, duration: Math.max(grid, 0.5), velocity: 0.8 }]);
              setSelected(id);
              audition(track, pitch);
            }}>
            {clip.notes.map((n) => (
              <div key={n.id} className={`note ${n.id === selected ? 'selected' : ''}`}
                style={{ left: n.start * BEAT, top: (HIGH - n.pitch) * ROW, width: Math.max(6, n.duration * BEAT - 1), height: ROW - 1, background: track.color }}
                onPointerDown={(e) => noteDown(e, n, false)} onDoubleClick={() => remove(n.id)}>
                <i onPointerDown={(e) => noteDown(e, n, true)} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AudioClipPanel({ clip, bpm }: { clip: AudioClip; bpm: number }) {
  const [busy, setBusy] = useState(false);
  const run = async (op: ClipOp) => {
    setBusy(true);
    try { await processClip(clip, op); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const fit = () => {
    const original = +(prompt('Tempo d’origine de ce son (BPM) ?') ?? '').replace(',', '.');
    if (original >= 40 && original <= 240) void run({ type: 'stretch', ratio: original / bpm });
  };
  const slider = (label: string, key: 'gain' | 'fadeIn' | 'fadeOut', max: number, fmt: (v: number) => string) => (
    <label className="field">{label}
      <input type="range" min={0} max={max} step={0.01} value={clip[key]} onPointerDown={() => store.checkpoint()}
        onChange={(e) => store.live((p) => updateClip(p, clip.id, (c) => ({ ...c, [key]: +e.target.value }) as AudioClip))} />
      <output>{fmt(clip[key])}</output>
    </label>
  );
  return (
    <div className="editor panel-pad scroll">
      <h3>{clip.name}</h3>
      {slider('Volume du clip', 'gain', 2, (v) => `${Math.round(v * 100)} %`)}
      {slider('Fondu d’entrée', 'fadeIn', Math.min(5, clip.duration / 2), (v) => `${v.toFixed(2)} s`)}
      {slider('Fondu de sortie', 'fadeOut', Math.min(5, clip.duration / 2), (v) => `${v.toFixed(2)} s`)}
      <div className="row-tools">
        <button disabled={busy} onClick={() => void run({ type: 'normalize' })}>Normaliser</button>
        <button disabled={busy} onClick={() => void run({ type: 'reverse' })}>Inverser</button>
        <button disabled={busy} onClick={() => void run({ type: 'pitch', semitones: -1 })}>Hauteur −½ ton</button>
        <button disabled={busy} onClick={() => void run({ type: 'pitch', semitones: 1 })}>Hauteur +½ ton</button>
        <button disabled={busy} onClick={() => void run({ type: 'stretch', ratio: 1.1 })}>Ralentir 10 %</button>
        <button disabled={busy} onClick={() => void run({ type: 'stretch', ratio: 1 / 1.1 })}>Accélérer 10 %</button>
        <button disabled={busy} onClick={fit}>Caler sur le tempo ({bpm})</button>
        {busy && <span className="hint">Traitement en cours…</span>}
      </div>
    </div>
  );
}
