import { useEffect, useRef } from 'react';
import { engine } from '../audio/engine';
import { clipBeats, songBeats, beatsToSec, secToBeats, uid, updateClip, updateTrack } from '../model/project';
import type { AutomationPoint, Clip, Project, Track } from '../model/types';
import { drag, snapTo, useFrame } from './hooks';
import { importFiles } from './importFiles';
import { store } from './store';

export interface Selection { trackId: string; clipId: string }
interface Props {
  project: Project; selection: Selection; select(s: Selection): void; edit(): void;
  px: number; snap: number; recording: boolean; automation: boolean;
}

const LANE = 84;

export function Timeline({ project: p, selection, select, edit, px, snap, recording, automation }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const position = useFrame(() => engine.position);
  const total = Math.max(songBeats(p), position, p.loop.end) + p.beatsPerBar * 8;
  const width = total * px;
  const bars = Math.ceil(total / p.beatsPerBar);
  const headW = () => (scroller.current?.querySelector('.head') as HTMLElement | null)?.offsetWidth ?? 0;

  // suit la tête de lecture
  useEffect(() => {
    const el = scroller.current;
    if (!el || !engine.playing) return;
    const x = position * px;
    const view = el.clientWidth - headW();
    if (x < el.scrollLeft || x > el.scrollLeft + view - 40) el.scrollLeft = Math.max(0, x - 40);
  });

  const beatAt = (clientX: number, el: Element) => (clientX - el.getBoundingClientRect().left) / px;

  const rulerDown = (e: React.PointerEvent) => {
    if (recording) return;
    const el = e.currentTarget;
    const start = Math.max(0, beatAt(e.clientX, el));
    // glisser sur la règle = définir la boucle ; simple clic = se déplacer
    drag(e, (_dx, _dy, ev) => {
      const now = Math.max(0, beatAt(ev.clientX, el));
      const a = snapTo(Math.min(start, now), 1), b = snapTo(Math.max(start, now), 1);
      if (b > a) store.live((pr) => ({ ...pr, loop: { enabled: true, start: a, end: b } }));
    }, (moved) => { if (!moved) engine.seek(snapTo(start, snap)); });
  };

  const addMidiClip = (t: Track, beat: number) => {
    const start = Math.floor(beat / p.beatsPerBar) * p.beatsPerBar;
    const id = uid();
    store.commit((pr) => updateTrack(pr, t.id, (tr) => ({
      ...tr, clips: [...tr.clips, { id, type: 'midi', name: tr.kind === 'drums' ? 'Motif' : 'Clip MIDI', start, length: p.beatsPerBar, notes: [] }],
    })));
    select({ trackId: t.id, clipId: id });
    edit();
  };

  const clipDown = (e: React.PointerEvent, t: Track, c: Clip, mode: 'move' | 'left' | 'right') => {
    e.stopPropagation();
    select({ trackId: t.id, clipId: c.id });
    if (recording) return;
    const lanes = (e.currentTarget as HTMLElement).closest('.tracks')!;
    let started = false;
    drag(e, (dx, _dy, ev) => {
      if (!started) { store.checkpoint(); started = true; }
      const delta = dx / px;
      if (mode === 'move') {
        const start = Math.max(0, snapTo(c.start + delta, snap));
        const row = Math.floor((ev.clientY - lanes.getBoundingClientRect().top) / LANE);
        store.live((pr) => {
          const from = pr.tracks.find((tr) => tr.clips.some((k) => k.id === c.id))!;
          const target = pr.tracks[Math.max(0, Math.min(pr.tracks.length - 1, row))];
          const to = target.kind === from.kind ? target : from;
          const moved = { ...from.clips.find((k) => k.id === c.id)!, start };
          if (to.id !== from.id) select({ trackId: to.id, clipId: c.id });
          return { ...pr, tracks: pr.tracks.map((tr) => {
            const rest = tr.clips.filter((k) => k.id !== c.id);
            return tr.id === to.id ? { ...tr, clips: [...rest, moved] } : tr.id === from.id ? { ...tr, clips: rest } : tr;
          }) };
        });
        return;
      }
      store.live((pr) => updateClip(pr, c.id, () => {
        const len = clipBeats(c, pr.bpm);
        if (mode === 'right') {
          const end = Math.max(c.start + 0.25, snapTo(c.start + len + delta, snap));
          if (c.type === 'midi') return { ...c, length: end - c.start };
          const max = (engine.buffers.get(c.assetId)?.duration ?? c.offset + c.duration) - c.offset;
          return { ...c, duration: Math.min(max, beatsToSec(end - c.start, pr.bpm)) };
        }
        let start = Math.max(0, Math.min(c.start + len - 0.25, snapTo(c.start + delta, snap)));
        if (c.type === 'audio') {
          start = Math.max(start, c.start - secToBeats(c.offset, pr.bpm));
          const d = beatsToSec(start - c.start, pr.bpm);
          return { ...c, start, offset: c.offset + d, duration: c.duration - d };
        }
        const d = start - c.start;
        return {
          ...c, start, length: c.length - d,
          notes: c.notes.map((n) => ({ ...n, start: n.start - d })).filter((n) => n.start >= 0),
        };
      }));
    });
  };

  return (
    <div className="timeline" ref={scroller}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); void importFiles([...e.dataTransfer.files], selection.trackId); }}>
      <div className="row-ruler">
        <div className="head corner" />
        <div className="ruler" style={{ width }} onPointerDown={rulerDown}>
          {p.loop.end > p.loop.start && (
            <div className={`loop ${p.loop.enabled ? 'on' : ''}`} style={{ left: p.loop.start * px, width: (p.loop.end - p.loop.start) * px }} />
          )}
          {p.markers?.map((m) => (
            <button key={m.id} className="marker" style={{ left: m.beat * px }} title="Toucher : aller au repère. Double-clic : renommer (vide = supprimer)."
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => { if (!recording) engine.seek(m.beat); }}
              onDoubleClick={() => {
                const name = prompt('Nom du repère (laisser vide pour supprimer)', m.name);
                if (name === null) return;
                store.commit((pr) => ({ ...pr, markers: (pr.markers ?? []).flatMap((x) => (x.id !== m.id ? [x] : name.trim() ? [{ ...x, name: name.trim() }] : [])) }));
              }}>{m.name}</button>
          ))}
          {Array.from({ length: bars }, (_, i) => (
            <span key={i} style={{ left: i * p.beatsPerBar * px }}>{i + 1}</span>
          ))}
        </div>
      </div>
      <div className="tracks">
        {p.tracks.map((t) => (
          <div className="track" key={t.id} style={{ height: LANE }}>
            <TrackHead track={t} selected={selection.trackId === t.id} onSelect={() => select({ trackId: t.id, clipId: '' })} />
            <div className="lane" style={{ width, backgroundSize: `${p.beatsPerBar * px}px 100%, ${px}px 100%` }}
              onClick={(e) => { if (e.target === e.currentTarget) select({ trackId: t.id, clipId: '' }); }}
              onDoubleClick={(e) => {
                if (e.target === e.currentTarget && t.kind !== 'audio') addMidiClip(t, beatAt(e.clientX, e.currentTarget));
              }}>
              {t.clips.map((c) => (
                <div key={c.id} className={`clip ${selection.clipId === c.id ? 'selected' : ''}`}
                  style={{ left: c.start * px, width: Math.max(8, clipBeats(c, p.bpm) * px), borderColor: t.color, background: `${t.color}33` }}
                  onPointerDown={(e) => clipDown(e, t, c, 'move')}
                  onDoubleClick={() => edit()}>
                  <ClipPreview clip={c} color={t.color} px={px} bpm={p.bpm} />
                  <span>{c.name}</span>
                  <i className="trim left" onPointerDown={(e) => clipDown(e, t, c, 'left')} />
                  <i className="trim right" onPointerDown={(e) => clipDown(e, t, c, 'right')} />
                </div>
              ))}
              {automation && <Automation track={t} px={px} snap={snap} width={width} />}
            </div>
          </div>
        ))}
      </div>
      <div className={`playhead ${recording ? 'rec' : ''}`} style={{ transform: `translateX(${position * px}px)` }} />
    </div>
  );
}

function TrackHead({ track: t, selected, onSelect }: { track: Track; selected: boolean; onSelect(): void }) {
  const toggle = (key: 'mute' | 'solo') => store.commit((p) => updateTrack(p, t.id, (tr) => ({ ...tr, [key]: !tr[key] })));
  return (
    <div className={`head ${selected ? 'selected' : ''}`} style={{ borderLeftColor: t.color }} onClick={onSelect}>
      <strong>{t.kind === 'drums' ? '🥁' : t.kind === 'instrument' ? '🎹' : '🎙️'} {t.name}</strong>
      <div>
        <button className={t.mute ? 'on' : ''} aria-pressed={t.mute} title="Couper" onClick={() => toggle('mute')}>M</button>
        <button className={t.solo ? 'on' : ''} aria-pressed={t.solo} title="Solo" onClick={() => toggle('solo')}>S</button>
      </div>
    </div>
  );
}

function ClipPreview({ clip: c, color, px, bpm }: { clip: Clip; color: string; px: number; bpm: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = Math.max(1, Math.min(4000, Math.round(clipBeats(c, bpm) * px)));
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    const H = 60;
    g.clearRect(0, 0, width, H);
    g.fillStyle = color;
    if (c.type === 'midi') {
      const pitches = c.notes.map((n) => n.pitch);
      const lo = Math.min(...pitches) - 2, hi = Math.max(...pitches) + 2;
      for (const n of c.notes) {
        g.fillRect((n.start / c.length) * width, H - 4 - ((n.pitch - lo) / (hi - lo)) * (H - 8), Math.max(2, (n.duration / c.length) * width - 1), 3);
      }
      return;
    }
    const buffer = engine.buffers.get(c.assetId);
    if (!buffer) return;
    const data = buffer.getChannelData(0);
    const from = c.offset * buffer.sampleRate, per = (c.duration * buffer.sampleRate) / width;
    for (let x = 0; x < width; x++) {
      let max = 0;
      const a = Math.floor(from + x * per), b = Math.min(data.length, Math.floor(from + (x + 1) * per));
      const step = Math.max(1, Math.floor((b - a) / 64));
      for (let i = a; i < b; i += step) max = Math.max(max, Math.abs(data[i]));
      const h = Math.max(1, Math.min(1, max * c.gain) * H);
      g.fillRect(x, (H - h) / 2, 1, h);
    }
  }, [c, color, width]);
  return <canvas ref={ref} width={width} height={60} />;
}

const AUTO_MAX = 1.5, PAD = 6;
const autoY = (v: number) => PAD + (1 - v / AUTO_MAX) * (LANE - 2 * PAD);

/** Courbe de volume : toucher pour créer un point, glisser pour le déplacer, double-clic pour l'enlever. */
function Automation({ track: t, px, snap, width }: { track: Track; px: number; snap: number; width: number }) {
  const points = t.automation ?? [];
  const write = (next: AutomationPoint[]) => store.live((p) => updateTrack(p, t.id, (tr) => ({ ...tr, automation: [...next].sort((a, b) => a.beat - b.beat) })));
  const at = (e: { clientX: number; clientY: number }, el: Element) => {
    const r = el.getBoundingClientRect();
    return {
      beat: Math.max(0, snapTo((e.clientX - r.left) / px, snap)),
      value: Math.max(0, Math.min(AUTO_MAX, (1 - (e.clientY - r.top - PAD) / (LANE - 2 * PAD)) * AUTO_MAX)),
    };
  };
  const line = points.length
    ? [`0,${autoY(points[0].value)}`, ...points.map((pt) => `${pt.beat * px},${autoY(pt.value)}`), `${width},${autoY(points[points.length - 1].value)}`].join(' ')
    : `0,${autoY(1)} ${width},${autoY(1)}`;
  return (
    <svg className="automation" width={width} height={LANE}
      onClick={(e) => {
        if ((e.target as Element).tagName === 'circle') return;
        store.checkpoint();
        write([...points, at(e, e.currentTarget)]);
      }}>
      <polyline points={line} />
      {points.map((pt, i) => (
        <circle key={i} cx={pt.beat * px} cy={autoY(pt.value)} r={8}
          onPointerDown={(e) => {
            e.stopPropagation();
            const svg = e.currentTarget.ownerSVGElement!;
            const lo = points[i - 1]?.beat ?? 0, hi = points[i + 1]?.beat ?? Infinity;
            let started = false;
            drag(e, (_x, _y, ev) => {
              if (!started) { store.checkpoint(); started = true; }
              const next = at(ev, svg);
              write(points.map((k, j) => (j === i ? { value: next.value, beat: Math.max(lo, Math.min(hi, next.beat)) } : k)));
            });
          }}
          onDoubleClick={() => { store.checkpoint(); write(points.filter((_, j) => j !== i)); }} />
      ))}
    </svg>
  );
}
