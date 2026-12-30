import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { DesktopContextMenuGuard } from './components/DesktopContextMenuGuard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastOverlayApp } from './components/ToastOverlayApp';
import './index.css';

const isToastWindow =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('window') === 'toast';

if (isToastWindow) {
  document.documentElement.classList.add('toast-window');
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <DesktopContextMenuGuard silentOnly={isToastWindow} />
    {isToastWindow ? <ToastOverlayApp /> : <App />}
  </ErrorBoundary>
);
