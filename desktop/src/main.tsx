import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import '../index.css';
import { installDiagnosticContext } from '@app/utils/diagnosticContext';
import { logError } from '@app/utils/logError';

installDiagnosticContext();
window.addEventListener('error', event => void logError(event.error || event.message, 'desktop.window.onerror', { source: event.filename }));
window.addEventListener('unhandledrejection', event => void logError(event.reason, 'desktop.unhandledrejection', { source: 'desktop/src/main.tsx' }));

const root = document.getElementById('root');

if (!root) {
  throw new Error('Desktop renderer root element was not found.');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
