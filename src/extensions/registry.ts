/**
 * Points d'extension de Sillon.
 *  - effets      : étape 2 (voix) et étape 3 (guitare / basse)
 *  - outils      : futurs traitements automatiques (séparation, mastering, idées...)
 * Ajouter un élément = écrire un module puis l'enregistrer dans ./index.ts.
 */
import type { Clip, Project } from '../model/types';

export interface EffectParam { id: string; label: string; min: number; max: number; step: number; default: number; unit?: string }

export interface EffectNode {
  input: AudioNode;
  output: AudioNode;
  set(param: string, value: number): void;
  dispose?(): void;
}

export interface EffectPlugin {
  id: string;
  name: string;
  params: EffectParam[];
  /** Doit fonctionner avec un AudioContext comme avec un OfflineAudioContext (export). */
  create(ctx: BaseAudioContext): EffectNode;
}

export interface ToolContext {
  project: Project;
  clip?: Clip;
  getAudio(assetId: string): Promise<AudioBuffer>;
  addAudio(name: string, buffer: AudioBuffer): Promise<string>;
  update(fn: (p: Project) => Project): void;
  progress(ratio: number): void;
  signal: AbortSignal;
}

export interface ToolPlugin {
  id: string;
  name: string;
  appliesTo: 'clip' | 'project';
  run(context: ToolContext): Promise<void>;
}

export const effects = new Map<string, EffectPlugin>();
export const tools = new Map<string, ToolPlugin>();
export const registerEffect = (p: EffectPlugin) => void effects.set(p.id, p);
export const registerTool = (p: ToolPlugin) => void tools.set(p.id, p);
