import { useRegisterSW } from 'virtual:pwa-register/react';
import { Home } from './Home';
import { useSession } from './session';
import { store, useStore } from './store';
import { Studio } from './Studio';

export function App() {
  const { project, past, future, saved, error } = useStore();
  const { recording } = useSession();
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW();
  return (
    <>
      {project
        ? <Studio key={project.id} project={project} saved={saved} canUndo={!!past.length} canRedo={!!future.length} />
        : <Home />}
      {error && <div className="toast" role="alert"><span>{error}</span><button onClick={store.clearError}>OK</button></div>}
      {needRefresh && !recording && !project && (
        <div className="toast"><span>Nouvelle version disponible.</span><button onClick={() => void updateServiceWorker(true)}>Mettre à jour</button></div>
      )}
    </>
  );
}
