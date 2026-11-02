import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import { logError } from './utils/logError';
import { installDiagnosticContext } from './utils/diagnosticContext';

// Catch async/global errors React boundaries can't see
installDiagnosticContext();
window.addEventListener('error', e => logError(e.error || e.message, 'window.onerror', { source: e.filename }));
window.addEventListener('unhandledrejection', e => logError(e.reason, 'unhandledrejection', { source: 'app/src/main.tsx' }));

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
