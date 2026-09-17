// desktop/src/App.tsx
import AdminGate from './auth/AdminGate';
import { AppProvider, useApp } from './context/AppContext';
import AdminView from './components/admin/AdminView';
import DocumentViewer from './components/DocumentViewer';

function DesktopDashboard() {
  const { viewingDoc, setViewingDoc } = useApp();
  return (
    <>
      <AdminView />
      {viewingDoc && <DocumentViewer doc={viewingDoc} onClose={() => setViewingDoc(null)} />}
    </>
  );
}

export default function App() {
  return (
    <AdminGate>
      <AppProvider>
        <DesktopDashboard />
      </AppProvider>
    </AdminGate>
  );
}
