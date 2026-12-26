import { engine } from '../audio/engine';
import type { Project } from '../model/types';
import { getAssets } from '../storage/db';
import { fail, store } from './store';

export async function openProject(p: Project) {
  engine.buffers.clear();
  for (const a of await getAssets(p.id)) {
    try { engine.buffers.set(a.id, await engine.decode(a.blob)); }
    catch { fail(new Error(`Fichier audio illisible : ${a.name}`)); }
  }
  void navigator.storage?.persist?.(); // limite l'effacement automatique par le navigateur
  engine.pause();
  engine.seek(0);
  store.open(p);
}
