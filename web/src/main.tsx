import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/600.css';
import '@fontsource/pixelify-sans/700.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { session } from './game/session';
import { store } from './game/store';

declare global {
  interface Window {
    __pixembly?: { session: typeof session; store: typeof store };
  }
}

// Production builds expose it too when the URL has ?test, for the screen tests.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('test')) {
  window.__pixembly = { session, store };
}

void session.boot();

// No StrictMode: its double effect run would build a second WebGL renderer on the same canvas.
createRoot(document.getElementById('root')!).render(<App />);
