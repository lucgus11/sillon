import { createRoot } from 'react-dom/client';
import './extensions';
import { App } from './ui/App';
import './ui/style.css';

createRoot(document.getElementById('root')!).render(<App />);
