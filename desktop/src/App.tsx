// desktop/src/App.tsx
import AdminGate from './auth/AdminGate';
import { AppProvider } from './context/AppContext';
import AdminView from './components/admin/AdminView';

export default function App() {
  return (
    <AdminGate>
      <AppProvider>
        <AdminView />
      </AppProvider>
    </AdminGate>
  );
}