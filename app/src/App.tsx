import { lazy, Suspense } from 'react';
import { Droplets } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import UserView from './components/user/UserView';
import ErrorBoundary from './components/ErrorBoundary';

const AdminView = lazy(() => import('./components/admin/AdminView'));
const DesktopSignIn = lazy(() => import('./components/DesktopSignIn'));
const AdminMfaEnrollment = lazy(() => import('./components/AdminMfaEnrollment'));

function LoadingScreen({ message = 'Loading...' }: { message?: string }) {
  return (
    <div className="public-site-theme min-h-screen bg-gradient-to-br from-gray-100 via-amber-50 to-teal-50 flex items-center justify-center" role="status">
      <div className="text-center"><Droplets size={48} className="text-teal-600 mx-auto mb-4 animate-pulse" /><p className="text-gray-500 text-lg">{message}</p></div>
    </div>
  );
}

function Shell() {
  const { authLoading, view, isAdmin, adminEnrollmentRequired } = useApp();
  if (authLoading) return <LoadingScreen />;
  if (adminEnrollmentRequired) {
    return <Suspense fallback={<LoadingScreen message="Loading account protection..." />}><AdminMfaEnrollment /></Suspense>;
  }
  if (view === 'user' || !isAdmin) return <UserView />;
  return <Suspense fallback={<LoadingScreen message="Loading admin tools..." />}><AdminView /></Suspense>;
}

export default function App() {
  if (window.location.pathname === '/desktop-sign-in') {
    return <Suspense fallback={<LoadingScreen />}><DesktopSignIn /></Suspense>;
  }
  return (
    <ErrorBoundary>
      <AppProvider><Shell /></AppProvider>
    </ErrorBoundary>
  );
}
