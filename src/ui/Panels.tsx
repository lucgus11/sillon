import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { playNote } from '../audio/graph';
import { LOOPS, loopNotes, type Loop } from '../loops/library';
import { beatsToSec, clipBeats, newTrack, uid, updateTrack } from '../model/project';
import type { Project } from '../model/types';
import type { Selection } from './Timeline';
import { store } from './store';

const KEYS = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const CATEGORIES = ['Batterie', 'Basse', 'Accords', 'Mélodie'] as const;

export function LoopsPanel({ project: p, selection, select }: { project: Project; selection: Selection; select(s: Selection): void }) {
  const [key, setKey] = useState(0);
  const [playing, setPlaying] = useState('');
  const preview = useRef<{ out: GainNode; timer: number } | null>(null);

  const stopPreview = () => {
    if (preview.current) { preview.current.out.disconnect(); clearTimeout(preview.current.timer); preview.current = null; }
    setPlaying('');
  };
  useEffect(() => stopPreview, []);

  const listen = (loop: Loop) => {
    const again = playing === loop.name;
    stopPreview();
    if (again) return;
    const ctx = engine.init();
    const out = new GainNode(ctx, { gain: 0.8 });
    out.connect(ctx.destination);
    const t0 = ctx.currentTime + 0.05;
    const track = { kind: loop.category === 'Batterie' ? 'drums' as const : 'instrument' as const, instrument: loop.instrument };
    for (const n of loopNotes(loop, key)) {
      playNote(ctx, out, track, n.pitch, n.velocity, t0 + beatsToSec(n.start, p.bpm)).release(t0 + beatsToSec(n.start + n.duration, p.bpm));
    }
    preview.current = { out, timer: window.setTimeout(stopPreview, beatsToSec(loop.bars * 4, p.bpm) * 1000 + 300) };
    setPlaying(loop.name);
  };

  const insert = (loop: Loop) => {
    stopPreview();
    const kind = loop.category === 'Batterie' ? 'drums' : 'instrument';
    const current = p.tracks.find((t) => t.id === selection.trackId);
    const start = Math.floor(engine.position / p.beatsPerBar) * p.beatsPerBar;
    // réutilise la piste sélectionnée si elle joue le même son et que la place est libre
    const reuse = current && current.kind === kind && (kind === 'drums' || current.instrument === loop.instrument)
      && !current.clips.some((c) => c.start < start + loop.bars * 4 && c.start + clipBeats(c, p.bpm) > start);
    const track = reuse ? current : { ...newTrack(kind, p.tracks.length), name: loop.name, instrument: loop.instrument };
    const id = uid();
    store.commit((pr) => updateTrack(reuse ? pr : { ...pr, tracks: [...pr.tracks, track] }, track.id, (t) => ({
      ...t, clips: [...t.clips, { id, type: 'midi', name: loop.name, start, length: loop.bars * 4, notes: loopNotes(loop, key) }],
    })));
    select({ trackId: track.id, clipId: id });
  };

  return (
    <div className="panel-pad loops">
      <label className="field">Tonalité <select value={key} onChange={(e) => { stopPreview(); setKey(+e.target.value); }}>
        {KEYS.map((k, i) => <option key={k} value={i}>{k}</option>)}
      </select><span className="hint">Boucles à 4 temps par mesure, posées à la tête de lecture.</span></label>
      {CATEGORIES.map((category) => (
        <section key={category}>
          <h3>{category}</h3>
          <div className="loop-list">
            {LOOPS.filter((l) => l.category === category).map((l) => (
              <div key={l.name} className="loop-item">
                <button className={playing === l.name ? 'on' : ''} onClick={() => listen(l)} aria-label={`Écouter ${l.name}`}>{playing === l.name ? '⏹' : '▶'}</button>
                <span>{l.name}</span>
                <button onClick={() => insert(l)} aria-label={`Ajouter ${l.name}`}>+</button>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function LyricsPanel({ project: p }: { project: Project }) {
  return (
    <textarea className="lyrics" aria-label="Paroles et notes" placeholder="Paroles, accords, idées…" value={p.lyrics ?? ''}
      onFocus={() => store.checkpoint()} onChange={(e) => store.live((pr) => ({ ...pr, lyrics: e.target.value }))} />
  );
}
