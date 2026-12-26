import { useEffect, useState } from 'react';
import { newProject } from '../model/project';
import type { Project } from '../model/types';
import { deleteProject, listProjects, saveProject, unpackProject } from '../storage/db';
import { openProject } from './open';
import { fail } from './store';

export function Home() {
  const [projects, setProjects] = useState<Project[]>([]);
  const refresh = () => listProjects().then(setProjects, fail);
  useEffect(() => void refresh(), []);

  const create = async () => {
    const p = newProject(`Morceau ${projects.length + 1}`);
    await saveProject(p);
    await openProject(p);
  };

  return (
    <main className="home">
      <header>
        <img src="/icons/icon.svg" alt="" width={56} height={56} />
        <div><h1>Sillon</h1><p>Ton studio, dans le navigateur, même hors ligne.</p></div>
      </header>
      <div className="row">
        <button className="primary" onClick={() => create().catch(fail)}>+ Nouveau projet</button>
        <label className="btn">
          Ouvrir un fichier .sillon
          <input type="file" accept=".sillon,application/zip" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) unpackProject(f).then(openProject).catch(fail);
          }} />
        </label>
      </div>
      <ul className="projects">
        {projects.map((p) => (
          <li key={p.id}>
            <button className="open" onClick={() => openProject(p).catch(fail)}>
              <strong>{p.name}</strong>
              <span>{p.tracks.length} piste(s) · {p.bpm} BPM · {new Date(p.updatedAt).toLocaleString('fr-BE')}</span>
            </button>
            <button className="danger" onClick={() => {
              if (confirm(`Supprimer définitivement « ${p.name} » ?`)) deleteProject(p.id).then(refresh, fail);
            }}>Supprimer</button>
          </li>
        ))}
      </ul>
      <p className="hint">Les projets sont enregistrés sur cet appareil. Exporte un fichier .sillon pour les sauvegarder ou les transférer.</p>
      <p className="hint">Version {__APP_VERSION__}</p>
    </main>
  );
}
