import { engine } from '../audio/engine';
import { createEffect, PRESET_GROUPS, PRESETS } from '../extensions/presets';
import { effects } from '../extensions/registry';
import { updateTrack } from '../model/project';
import type { EffectInstance, Project, Track } from '../model/types';
import { useFrame } from './hooks';
import { toggleLive, useSession } from './session';
import { store } from './store';

function Meter({ node }: { node: () => AnalyserNode | undefined }) {
  const level = useFrame(() => {
    const a = node();
    if (!a) return 0;
    const data = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    return Math.min(1, Math.sqrt(peak));
  });
  return <div className="meter"><div style={{ width: `${level * 100}%` }} /></div>;
}

const slide = (fn: (p: Project) => Project) => ({ onPointerDown: () => store.checkpoint(), apply: () => store.live(fn) });

function Fader({ label, value, min, max, step, text, set }: { label: string; value: number; min: number; max: number; step: number; text: string; set(p: Project, v: number): Project }) {
  return (
    <label className="field">{label}
      <input type="range" min={min} max={max} step={step} value={value}
        onPointerDown={slide((p) => p).onPointerDown}
        onKeyDown={() => store.checkpoint()}
        onChange={(e) => store.live((p) => set(p, +e.target.value))} />
      <output>{text}</output>
    </label>
  );
}

function LiveButton({ trackId }: { trackId: string }) {
  const { live } = useSession();
  const on = live === trackId;
  return (
    <>
    <button className={on ? 'on' : ''} aria-pressed={on} title="Entendre le micro ou l’instrument à travers les effets (casque obligatoire)"
      onClick={() => void toggleLive(trackId)}>
      {on ? 'Arrêter l’écoute' : '🎧 Jouer en direct'}
    </button>
    {on && <span className="hint">Garde le casque branché, sinon le son siffle (larsen).</span>}
    </>
  );
}

type FxUpdate = (fn: (e: EffectInstance[]) => EffectInstance[]) => (p: Project) => Project;

function Effects({ list, setFx, track: t }: { list: EffectInstance[]; setFx: FxUpdate; track?: Track }) {
  return (
    <div className="effects">
      {t?.kind === 'audio' && <LiveButton trackId={t.id} />}
      {t?.kind === 'audio' && (
        <select value="" aria-label="Préréglage" onChange={(ev) => {
          const preset = PRESETS[+ev.target.value];
          if (list.length && !confirm('Remplacer les effets de cette piste ?')) return;
          store.commit(setFx(() => preset.chain.map(([type, values]) => createEffect(type, values))));
        }}>
          <option value="" disabled>Préréglages…</option>
          {PRESET_GROUPS.map((g) => (
            <optgroup key={g} label={g}>
              {PRESETS.map((x, i) => ((x.group ?? 'Voix') === g ? <option key={x.name} value={i}>{x.name}</option> : null))}
            </optgroup>
          ))}
        </select>
      )}
      {list.map((e) => {
        const plugin = effects.get(e.type);
        if (!plugin) return null;
        return (
          <fieldset key={e.id}>
            <legend>
              <label><input type="checkbox" checked={e.enabled}
                onChange={() => store.commit(setFx((l) => l.map((x) => (x.id === e.id ? { ...x, enabled: !x.enabled } : x))))} /> {plugin.name}</label>
              <button onClick={() => store.commit(setFx((l) => l.filter((x) => x.id !== e.id)))} aria-label="Retirer">✕</button>
            </legend>
            {plugin.params.map((par) => {
              const set = (p: Project, v: number) => setFx((l) => l.map((x) => (x.id === e.id ? { ...x, params: { ...x.params, [par.id]: v } } : x)))(p);
              return par.options ? (
                <label className="field" key={par.id}>{par.label}
                  <select value={e.params[par.id]} onChange={(ev) => store.commit((p) => set(p, +ev.target.value))}>
                    {par.options.map((o, i) => <option key={o} value={i}>{o}</option>)}
                  </select>
                </label>
              ) : (
                <Fader key={par.id} label={par.label} value={e.params[par.id]} min={par.min} max={par.max} step={par.step} text={`${e.params[par.id]} ${par.unit ?? ''}`} set={set} />
              );
            })}
          </fieldset>
        );
      })}
      <select value="" aria-label="Ajouter un effet" onChange={(ev) => {
        const type = ev.target.value;
        store.commit(setFx((l) => [...l, createEffect(type)]));
      }}>
        <option value="" disabled>+ Effet</option>
        {[...effects.values()].filter((x) => t || !x.latency).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
    </div>
  );
}

export function Mixer({ project: p }: { project: Project }) {
  return (
    <div className="mixer">
      {p.tracks.map((t) => (
        <section className="strip" key={t.id} style={{ borderTopColor: t.color }}>
          <strong>{t.name}</strong>
          <Meter node={() => engine.mixer?.strips.get(t.id)?.analyser} />
          <Fader label="Volume" value={t.volume} min={0} max={1.5} step={0.01} text={`${Math.round(t.volume * 100)} %`}
            set={(pr, v) => updateTrack(pr, t.id, (tr) => ({ ...tr, volume: v }))} />
          <Fader label="Pan" value={t.pan} min={-1} max={1} step={0.05} text={t.pan === 0 ? 'Centre' : `${t.pan < 0 ? 'G' : 'D'} ${Math.round(Math.abs(t.pan) * 100)}`}
            set={(pr, v) => updateTrack(pr, t.id, (tr) => ({ ...tr, pan: v }))} />
          <Effects track={t} list={t.effects} setFx={(fn) => (pr) => updateTrack(pr, t.id, (tr) => ({ ...tr, effects: fn(tr.effects) }))} />
        </section>
      ))}
      <section className="strip master">
        <strong>Général</strong>
        <Meter node={() => engine.mixer?.analyser} />
        <Fader label="Volume" value={p.masterVolume} min={0} max={1.5} step={0.01} text={`${Math.round(p.masterVolume * 100)} %`}
          set={(pr, v) => ({ ...pr, masterVolume: v })} />
        <Effects list={p.masterEffects ?? []} setFx={(fn) => (pr) => ({ ...pr, masterEffects: fn(pr.masterEffects ?? []) })} />
      </section>
    </div>
  );
}
