import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import { App } from './ui/App';

// 2.4 C: ?gfxlab = graphics test page (thumbnails, tests); loaded only then
if (new URLSearchParams(location.search).has('gfxlab')) {
  void import('./graphics/lab').then((m) => m.mountLab());
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
