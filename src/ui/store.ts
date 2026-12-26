import { useSyncExternalStore } from 'react';
import { engine } from '../audio/engine';
import type { Project } from '../model/types';
import { saveProject } from '../storage/db';

interface State { project: Project | null; past: Project[]; future: Project[]; saved: boolean; error: string }

let state: State = { project: null, past: [], future: [], saved: true, error: '' };
const listeners = new Set<() => void>();
let timer = 0;

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function fail(e: unknown) {
  console.error(e);
  set({ error: e instanceof Error ? e.message : String(e) });
}

export async function flush() {
  clearTimeout(timer);
  if (!state.project || state.saved) return;
  const p = state.project;
  try {
    await saveProject(p);
    if (state.project === p) set({ saved: true });
  } catch (e) { fail(new Error(`Sauvegarde impossible : ${e instanceof Error ? e.message : e}`)); }
}

function apply(project: Project, patch: Partial<State> = {}) {
  engine.setProject(project);
  set({ ...patch, project, saved: false });
  clearTimeout(timer);
  timer = window.setTimeout(flush, 600);
}

export const store = {
  get: () => state,
  open(project: Project) { engine.setProject(project); set({ project, past: [], future: [], saved: true, error: '' }); },
  async close() { await flush(); set({ project: null, past: [], future: [] }); },
  /** Mémorise l'état courant : à appeler une fois avant un glissement. */
  checkpoint() {
    if (state.project) set({ past: [...state.past.slice(-99), state.project], future: [] });
  },
  /** Modification sans entrée d'historique (glissements, curseurs). */
  live(fn: (p: Project) => Project) {
    if (state.project) apply({ ...fn(state.project), updatedAt: Date.now() });
  },
  commit(fn: (p: Project) => Project) { store.checkpoint(); store.live(fn); },
  undo() {
    const prev = state.past.at(-1);
    if (prev && state.project) apply(prev, { past: state.past.slice(0, -1), future: [state.project, ...state.future] });
  },
  redo() {
    const next = state.future[0];
    if (next && state.project) apply(next, { past: [...state.past, state.project], future: state.future.slice(1) });
  },
  clearError() { set({ error: '' }); },
};

export const useStore = () =>
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), store.get);

addEventListener('pagehide', () => void flush());
document.addEventListener('visibilitychange', () => { if (document.hidden) void flush(); });
