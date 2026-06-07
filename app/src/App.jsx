import { Droplets } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import AccountMenu from './components/shared/AccountMenu';
import UserView from './components/user/UserView';
import AdminView from './components/admin/AdminView';
import ErrorBoundary from './components/ErrorBoundary';

function Shell() {
  const { authLoading, view, isAdmin } = useApp();
  if (authLoading) return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 to-emerald-50 flex items-center justify-center">
      <div className="text-center"><Droplets size={48} className="text-teal-600 mx-auto mb-4 animate-pulse" /><p className="text-gray-500 text-lg">Loading...</p></div>
    </div>
  );
  return (
    <div>
      <AccountMenu />
      {view === 'user' || !isAdmin ? <UserView /> : <AdminView />}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider><Shell /></AppProvider>
    </ErrorBoundary>
  );
}
