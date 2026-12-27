import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { renderProject } from '../audio/export';
import { bufferToWav } from '../audio/wav';
import { exportMidi } from '../midi/midi';
import { beatsToSec, clipBeats, newTrack, removeClip, splitClip, uid, updateTrack } from '../model/project';
import type { Clip, Project, TrackKind } from '../model/types';
import { download, packProject } from '../storage/db';
import { bounceTrack } from './clipTools';
import { AudioClipPanel, DrumGrid, PianoRoll } from './Editor';
import { useFrame } from './hooks';
import { importFiles } from './importFiles';
import { Keyboard, useInstrumentInput } from './Keyboard';
import { Mixer } from './Mixer';
import { LoopsPanel, LyricsPanel } from './Panels';
import { setSettings, startRecording, stopLive, stopRecording, useSession } from './session';
import { flush, fail, store } from './store';
import { Timeline, type Selection } from './Timeline';
import { Tuner } from './Tuner';

type Tab = 'mixer' | 'editor' | 'keyboard' | 'loops' | 'lyrics' | 'tuner' | 'settings' | '';

export function Studio({ project: p, saved, canUndo, canRedo }: { project: Project; saved: boolean; canUndo: boolean; canRedo: boolean }) {
  const [sel, setSel] = useState<Selection>({ trackId: p.tracks[0]?.id ?? '', clipId: '' });
  const [tab, setTab] = useState<Tab>(innerHeight > 620 ? 'mixer' : '');
  const [px, setPx] = useState(32);
  const [snap, setSnap] = useState(1);
  const [metro, setMetro] = useState(engine.metronome);
  const [busy, setBusy] = useState('');
  const [automation, setAutomation] = useState(false);
  const taps = useRef<number[]>([]);
  const { recording, settings, live } = useSession();
  const track = p.tracks.find((t) => t.id === sel.trackId) ?? p.tracks[0];
  const clip = track?.clips.find((c) => c.id === sel.clipId);
  const input = useInstrumentInput(track);
  const [, rerender] = useState(0);
  const playing = useFrame(() => engine.playing);

  const togglePlay = () => {
    if (recording) return void stopRecording();
    if (engine.playing) engine.pause(); else engine.start();
    rerender((n) => n + 1);
  };
  const stop = () => {
    if (recording) return void stopRecording();
    engine.pause(); engine.seek(p.loop.enabled ? p.loop.start : 0);
    rerender((n) => n + 1);
  };
  const record = () => (recording ? void stopRecording() : track && void startRecording(track));

  const tap = () => {
    const now = performance.now();
    if (now - (taps.current.at(-1) ?? 0) > 2000) taps.current = [];
    taps.current = [...taps.current.slice(-5), now];
    if (taps.current.length < 3) return;
    const ms = (now - taps.current[0]) / (taps.current.length - 1);
    const bpm = Math.max(40, Math.min(240, Math.round(60000 / ms)));
    store.commit((pr) => ({ ...pr, bpm }));
  };

  const addTrack = (kind: TrackKind) => {
    const t = newTrack(kind, p.tracks.length);
    store.commit((pr) => ({ ...pr, tracks: [...pr.tracks, t] }));
    setSel({ trackId: t.id, clipId: '' });
    if (kind !== 'audio') setTab('keyboard');
  };

  const deleteSelected = () => {
    if (clip) store.commit((pr) => removeClip(pr, clip.id));
  };
  const duplicate = () => {
    if (!clip) return;
    const copy: Clip = { ...structuredClone(clip), id: uid(), start: clip.start + clipBeats(clip, p.bpm) };
    store.commit((pr) => updateTrack(pr, track.id, (t) => ({ ...t, clips: [...t.clips, copy] })));
    setSel({ trackId: track.id, clipId: copy.id });
  };
  const split = () => {
    const parts = clip && splitClip(clip, engine.position, p.bpm);
    if (!parts) return fail(new Error('Place la tête de lecture à l’intérieur du clip sélectionné.'));
    store.commit((pr) => updateTrack(pr, track.id, (t) => ({ ...t, clips: t.clips.flatMap((c) => (c.id === clip!.id ? parts : [c])) })));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.matches('input:not([type=range]):not([type=checkbox]), select, textarea')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (!recording) e.shiftKey ? store.redo() : store.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!recording) store.redo(); }
      else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  useEffect(() => () => { void stopRecording(); stopLive(); engine.pause(); }, []);
  // coupe l'écoute en direct si sa piste disparaît
  useEffect(() => { if (live && !p.tracks.some((t) => t.id === live)) stopLive(); }, [live, p.tracks]);

  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    try { await job(); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const exports: Record<string, () => Promise<void>> = {
    mix: async () => download(bufferToWav(await renderProject(p, engine.buffers), 16), `${p.name}.wav`),
    stems: async () => {
      for (const t of p.tracks.filter((t) => t.clips.length)) {
        download(bufferToWav(await renderProject(p, engine.buffers, t.id), 24), `${p.name} - ${t.name}.wav`);
        await new Promise((r) => setTimeout(r, 400));
      }
    },
    midi: async () => download(exportMidi(p), `${p.name}.mid`),
    project: async () => { await flush(); download(await packProject(p), `${p.name}.sillon`); },
  };

  return (
    <div className="studio">
      <header className="topbar">
        <button onClick={() => void store.close()} disabled={recording} aria-label="Mes projets">←</button>
        <input className="title" aria-label="Nom du projet" value={p.name}
          onFocus={() => store.checkpoint()} onChange={(e) => store.live((pr) => ({ ...pr, name: e.target.value }))} />
        <span className="hint">{saved ? '✓ enregistré' : '…'}</span>
        <div className="transport">
          <button onClick={stop} aria-label="Stop">⏹</button>
          <button onClick={togglePlay} aria-label={playing ? 'Pause' : 'Lecture'} className={playing ? 'on' : ''}>{playing ? '⏸' : '▶'}</button>
          <button onClick={record} aria-label="Enregistrer" className={`record ${recording ? 'on' : ''}`}>●</button>
          <Clock project={p} />
        </div>
        <label>BPM <Bpm value={p.bpm} disabled={recording} /></label>
        <button disabled={recording} title="Touche en rythme pour régler le tempo" onClick={tap}>Tap</button>
        <label>Mesure <select value={p.beatsPerBar} onChange={(e) => store.commit((pr) => ({ ...pr, beatsPerBar: +e.target.value }))}>
          {[2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}/4</option>)}
        </select></label>
        <button className={metro ? 'on' : ''} aria-pressed={metro} onClick={() => { engine.metronome = !metro; setMetro(!metro); }}>Métronome</button>
        <button className={settings.countIn ? 'on' : ''} aria-pressed={settings.countIn} onClick={() => setSettings({ countIn: !settings.countIn })}>Décompte</button>
        <button className={p.loop.enabled ? 'on' : ''} aria-pressed={p.loop.enabled} title="Glisse sur la règle pour choisir la zone"
          onClick={() => store.commit((pr) => ({ ...pr, loop: { ...pr.loop, enabled: !pr.loop.enabled } }))}>Boucle</button>
        <button onClick={() => store.undo()} disabled={!canUndo || recording} aria-label="Annuler">↶</button>
        <button onClick={() => store.redo()} disabled={!canRedo || recording} aria-label="Rétablir">↷</button>
      </header>

      <div className="toolbar actions">
        <button onClick={() => addTrack('audio')}>+ Voix / audio</button>
        <button onClick={() => addTrack('instrument')}>+ Instrument</button>
        <button onClick={() => addTrack('drums')}>+ Batterie</button>
        <label className="btn">Importer
          <input type="file" multiple hidden accept="audio/*,.mid,.midi" onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            void importFiles(files, track?.id ?? '');
          }} />
        </label>
        <select value="" aria-label="Exporter" disabled={!!busy} onChange={(e) => { const k = e.target.value; void run('Export en cours…', exports[k]); }}>
          <option value="" disabled>{busy || 'Exporter…'}</option>
          <option value="mix">Mixage (WAV)</option>
          <option value="stems">Pistes séparées (WAV)</option>
          <option value="midi">MIDI (.mid)</option>
          <option value="project">Projet (.sillon)</option>
        </select>
        <span className="sep" />
        {clip && !recording && (
          <>
            <button onClick={split}>Couper</button>
            <button onClick={duplicate}>Dupliquer</button>
            <button className="danger" onClick={deleteSelected}>Supprimer le clip</button>
          </>
        )}
        {track && !clip && !recording && (
          <>
            {track.kind !== 'audio' && (
              <button onClick={() => {
                const id = uid();
                const start = Math.floor(engine.position / p.beatsPerBar) * p.beatsPerBar;
                store.commit((pr) => updateTrack(pr, track.id, (t) => ({ ...t, clips: [...t.clips, { id, type: 'midi', name: t.kind === 'drums' ? 'Motif' : 'Clip MIDI', start, length: p.beatsPerBar, notes: [] }] })));
                setSel({ trackId: track.id, clipId: id });
                setTab('editor');
              }}>+ Clip vide</button>
            )}
            <button onClick={() => {
              const name = prompt('Nom de la piste', track.name)?.trim();
              if (name) store.commit((pr) => updateTrack(pr, track.id, (t) => ({ ...t, name })));
            }}>Renommer la piste</button>
            <button disabled={!!busy || !track.clips.length} title="Transforme la piste et ses effets en audio"
              onClick={() => void run('Gel en cours…', () => bounceTrack(p, track))}>Geler en audio</button>
            {!!track.automation?.length && (
              <button onClick={() => store.commit((pr) => updateTrack(pr, track.id, (t) => ({ ...t, automation: [] })))}>Effacer l’automation</button>
            )}
            <button className="danger" onClick={() => {
              if (p.tracks.length > 1) store.commit((pr) => ({ ...pr, tracks: pr.tracks.filter((t) => t.id !== track.id) }));
            }} disabled={p.tracks.length < 2}>Supprimer la piste</button>
          </>
        )}
        <span className="sep" />
        <button className={automation ? 'on' : ''} aria-pressed={automation} onClick={() => setAutomation(!automation)}>Automation</button>
        <button onClick={() => {
          const beat = Math.round(engine.position);
          const name = prompt('Nom du repère', 'Refrain')?.trim();
          if (name) store.commit((pr) => ({ ...pr, markers: [...(pr.markers ?? []), { id: uid(), beat, name }] }));
        }}>+ Repère</button>
        <label>Zoom <input type="range" min={8} max={160} value={px} onChange={(e) => setPx(+e.target.value)} /></label>
        <label>Aimant <select value={snap} onChange={(e) => setSnap(+e.target.value)}>
          <option value={0}>Libre</option><option value={p.beatsPerBar}>Mesure</option><option value={1}>Temps</option><option value={0.25}>1/16</option>
        </select></label>
      </div>

      <Timeline project={p} selection={sel} select={setSel} edit={() => setTab('editor')} px={px} snap={snap} recording={recording} automation={automation && !recording} />

      <section className={`dock ${tab ? '' : 'closed'}`}>
        <nav>
          {([['mixer', 'Mixeur'], ['editor', 'Éditeur'], ['keyboard', 'Clavier'], ['loops', 'Boucles'], ['lyrics', 'Paroles'], ['tuner', 'Accordeur'], ['settings', 'Réglages']] as const).map(([id, label]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(tab === id ? '' : id)}>{label}</button>
          ))}
        </nav>
        {tab === 'mixer' && <Mixer project={p} />}
        {tab === 'keyboard' && track && <Keyboard track={track} input={input} />}
        {tab === 'editor' && (
          clip?.type === 'midi'
            ? track.kind === 'drums'
              ? <DrumGrid key={clip.id} track={track} clip={clip} beatsPerBar={p.beatsPerBar} />
              : <PianoRoll key={clip.id} track={track} clip={clip} beatsPerBar={p.beatsPerBar} />
            : clip?.type === 'audio'
              ? <AudioClipPanel key={clip.id} clip={clip} bpm={p.bpm} />
              : <p className="panel-pad hint">Sélectionne un clip. Sur une piste instrument ou batterie, « + Clip vide » en crée un.</p>
        )}
        {tab === 'loops' && <LoopsPanel project={p} selection={sel} select={setSel} />}
        {tab === 'lyrics' && <LyricsPanel project={p} />}
        {tab === 'tuner' && <Tuner />}
        {tab === 'settings' && <SettingsPanel />}
      </section>
    </div>
  );
}

function Clock({ project: p }: { project: Project }) {
  const beat = useFrame(() => engine.position);
  const sec = beatsToSec(beat, p.bpm);
  return (
    <output className="clock">
      {Math.floor(beat / p.beatsPerBar) + 1}.{Math.floor(beat % p.beatsPerBar) + 1}
      <small>{Math.floor(sec / 60)}:{(sec % 60).toFixed(1).padStart(4, '0')}</small>
    </output>
  );
}

function Bpm({ value, disabled }: { value: number; disabled: boolean }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const apply = () => {
    const v = Math.round(+text);
    if (v >= 40 && v <= 240 && v !== value) store.commit((p) => ({ ...p, bpm: v }));
    else setText(String(value));
  };
  return <input type="number" min={40} max={240} value={text} disabled={disabled}
    onChange={(e) => setText(e.target.value)} onBlur={apply} onKeyDown={(e) => e.key === 'Enter' && apply()} />;
}

function SettingsPanel() {
  const { settings } = useSession();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const load = () => navigator.mediaDevices?.enumerateDevices().then((d) => setDevices(d.filter((x) => x.kind === 'audioinput' && x.deviceId)));
  useEffect(() => void load(), []);
  return (
    <div className="panel-pad settings">
      <label className="field">Entrée audio
        <select value={settings.deviceId} onChange={(e) => setSettings({ deviceId: e.target.value })}>
          <option value="">Par défaut</option>
          {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Micro ${i + 1}`}</option>)}
        </select>
        <button onClick={() => navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); return load(); }).catch(() => fail(new Error('Accès au micro refusé.')))}>Détecter</button>
      </label>
      <label className="field">Calage des prises
        <input type="range" min={-100} max={400} step={5} value={settings.offsetMs} onChange={(e) => setSettings({ offsetMs: +e.target.value })} />
        <output>{settings.offsetMs} ms</output>
      </label>
      <p className="hint">Si ta voix arrive en retard sur la piste, augmente la valeur. Si elle arrive en avance, diminue-la.</p>
      <label><input type="checkbox" checked={settings.monitor} onChange={(e) => setSettings({ monitor: e.target.checked })} /> S’entendre pendant l’enregistrement (avec un casque uniquement, sinon larsen)</label>
    </div>
  );
}
