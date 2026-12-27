export type Id = string;

/** Note MIDI ; positions en temps (noires) depuis le début du clip. */
export interface Note { id: Id; pitch: number; start: number; duration: number; velocity: number }

interface ClipBase { id: Id; name: string; /** position dans le morceau, en temps */ start: number }

export interface AudioClip extends ClipBase {
  type: 'audio';
  assetId: Id;
  /** début de lecture dans le fichier source, en secondes */
  offset: number;
  /** durée jouée, en secondes (indépendante du tempo) */
  duration: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
}

export interface MidiClip extends ClipBase { type: 'midi'; /** en temps */ length: number; notes: Note[] }

export type Clip = AudioClip | MidiClip;

export interface EffectInstance { id: Id; type: string; enabled: boolean; params: Record<string, number> }

export type TrackKind = 'audio' | 'instrument' | 'drums';

export interface AutomationPoint { /** position en temps */ beat: number; /** multiplicateur de volume 0..1.5 */ value: number }
export interface Marker { id: Id; beat: number; name: string }

export interface Track {
  id: Id;
  name: string;
  kind: TrackKind;
  color: string;
  volume: number; // 0..1.5 (gain linéaire)
  pan: number; // -1..1
  mute: boolean;
  solo: boolean;
  instrument: string; // identifiant du registre (pistes instrument)
  effects: EffectInstance[];
  clips: Clip[];
  automation?: AutomationPoint[];
  /** son du sampler */
  sample?: { assetId: Id; name: string };
}

export interface Project {
  id: Id;
  name: string;
  version: 1;
  createdAt: number;
  updatedAt: number;
  bpm: number;
  beatsPerBar: number;
  masterVolume: number;
  loop: { enabled: boolean; start: number; end: number };
  tracks: Track[];
  masterEffects?: EffectInstance[];
  markers?: Marker[];
  lyrics?: string;
}

/** Fichier audio conservé à part du projet (importé ou enregistré). */
export interface Asset { id: Id; projectId: Id; name: string; blob: Blob }
