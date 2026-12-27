import { strFromU8, strToU8, unzip, zip, type Unzipped, type Zippable } from 'fflate';
import { openDB, type DBSchema } from 'idb';
import { uid } from '../model/project';
import type { Asset, Project } from '../model/types';

interface Schema extends DBSchema {
  projects: { key: string; value: Project };
  assets: { key: string; value: Asset; indexes: { byProject: string } };
}

const db = openDB<Schema>('sillon', 1, {
  upgrade(d) {
    d.createObjectStore('projects', { keyPath: 'id' });
    d.createObjectStore('assets', { keyPath: 'id' }).createIndex('byProject', 'projectId');
  },
});

export const listProjects = async () => (await (await db).getAll('projects')).sort((a, b) => b.updatedAt - a.updatedAt);
export const saveProject = async (p: Project) => void (await (await db).put('projects', p));
export const saveAsset = async (a: Asset) => void (await (await db).put('assets', a));
export const getAssets = async (projectId: string) => (await db).getAllFromIndex('assets', 'byProject', projectId);

export async function deleteProject(id: string) {
  const tx = (await db).transaction(['projects', 'assets'], 'readwrite');
  await tx.objectStore('projects').delete(id);
  for (const key of await tx.objectStore('assets').index('byProject').getAllKeys(id)) await tx.objectStore('assets').delete(key);
  await tx.done;
}

/** Fichier .sillon = archive zip (project.json + fichiers audio). */
export async function packProject(p: Project): Promise<Blob> {
  const used = new Set(p.tracks.flatMap((t) => [
    ...t.clips.flatMap((c) => (c.type === 'audio' ? [c.assetId] : [])),
    ...(t.sample ? [t.sample.assetId] : []),
  ]));
  const assets = (await getAssets(p.id)).filter((a) => used.has(a.id));
  const files: Zippable = {
    'project.json': strToU8(JSON.stringify({ project: p, assets: assets.map((a) => ({ id: a.id, name: a.name, type: a.blob.type })) })),
  };
  for (const a of assets) files[`audio/${a.id}`] = [new Uint8Array(await a.blob.arrayBuffer()), { level: 0 }];
  const data = await new Promise<Uint8Array>((res, rej) => zip(files, (e, d) => (e ? rej(e) : res(d))));
  return new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

/** Importe toujours comme un nouveau projet : n'écrase jamais l'existant. */
export async function unpackProject(file: Blob): Promise<Project> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Unzipped>((res, rej) => unzip(bytes, (e, d) => (e ? rej(new Error('Fichier projet illisible.')) : res(d))));
  if (!files['project.json']) throw new Error("Ce n'est pas un projet Sillon.");
  const meta = JSON.parse(strFromU8(files['project.json'])) as { project: Project; assets: { id: string; name: string; type: string }[] };
  if (meta.project?.version !== 1 || !Array.isArray(meta.project.tracks)) throw new Error('Version de projet non prise en charge.');
  const project: Project = { ...meta.project, id: uid(), updatedAt: Date.now() };
  const ids = new Map<string, string>();
  for (const a of meta.assets) {
    const data = files[`audio/${a.id}`];
    if (!data) continue;
    ids.set(a.id, uid());
    await saveAsset({ id: ids.get(a.id)!, projectId: project.id, name: a.name, blob: new Blob([data as Uint8Array<ArrayBuffer>], { type: a.type }) });
  }
  project.tracks = project.tracks.map((t) => ({
    ...t, sample: t.sample && { ...t.sample, assetId: ids.get(t.sample.assetId) ?? t.sample.assetId },
    clips: t.clips.map((c) => (c.type === 'audio' ? { ...c, assetId: ids.get(c.assetId) ?? c.assetId } : c)),
  }));
  await saveProject(project);
  return project;
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]+/g, '-');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
