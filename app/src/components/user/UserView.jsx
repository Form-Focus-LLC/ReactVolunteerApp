// components/user/UserView.jsx
import { Droplets, PanelLeftClose, PanelLeft, Home, Calendar, MessageSquare, FileText, Leaf } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import HomePage from './pages/HomePage';
import CalendarPage from './pages/CalendarPage';
import ForumPage from './pages/ForumPage';
import DocumentsPage from './pages/DocumentsPage';
import PlantsPage from './pages/PlantsPage';
import ProfilePage from './pages/ProfilePage';
import PrivacyPage from './pages/PrivacyPage';
import CookiePage from './pages/CookiePage';
import DocumentViewer from '../DocumentViewer';
import AuthModal from '../modals/AuthModal';
import RsvpModal from '../modals/RsvpModal';
import NewPostModal from '../modals/NewPostModal';
import EventMapModal from '../modals/EventMapModal';

const navItems = [
  { id: 'home', icon: Home, label: 'Home' },
  { id: 'calendar', icon: Calendar, label: 'Events' },
  { id: 'forum', icon: MessageSquare, label: 'Forum' },
  { id: 'documents', icon: FileText, label: 'Documents' },
  { id: 'plants', icon: Leaf, label: 'Plant ID' },
];

export default function UserView() {
  const {
    sidebarOpen, setSidebarOpen, page, setPage, setSelectedPost,
    viewingDoc, setViewingDoc, showAuthModal, showRsvpModal, selectedEventMap, showNewPostModal,
  } = useApp();

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 via-cyan-50 to-emerald-50 flex">
      <button onClick={() => setSidebarOpen(!sidebarOpen)}
        className={`fixed top-4 ${sidebarOpen ? 'left-52' : 'left-4'} z-[2000] bg-teal-600 hover:bg-teal-700 text-white p-2.5 rounded-xl shadow-lg transition-all duration-300 flex items-center gap-2`}>
        {sidebarOpen ? <PanelLeftClose size={20} /> : <><PanelLeft size={20} /><span className="text-sm pr-1">Menu</span></>}
      </button>

      <div className={`${sidebarOpen ? 'w-64' : 'w-0'} bg-white border-r flex flex-col transition-all duration-300 overflow-hidden`}>
        <div className="flex items-center gap-2 p-4 pt-6 mb-4">
          <Droplets className="text-teal-600" size={28} />
          <span className="font-bold text-gray-800 whitespace-nowrap">WatershedCrew</span>
        </div>
        <nav className="space-y-1 flex-1 px-4">
          {navItems.map(n => (
            <button key={n.id} onClick={() => { setPage(n.id); setSelectedPost(null); }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left whitespace-nowrap ${page === n.id ? 'bg-teal-100 text-teal-700' : 'text-gray-600 hover:bg-gray-100'}`}>
              <n.icon size={20} />{n.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="flex-1 p-8 overflow-auto">
        <div className={`transition-all ${sidebarOpen ? '' : 'ml-16'}`}>
          {page === 'home' && <HomePage />}
          {page === 'calendar' && <CalendarPage />}
          {page === 'forum' && <ForumPage />}
          {page === 'documents' && <DocumentsPage />}
          {page === 'plants' && <PlantsPage />}
          {page === 'profile' && <ProfilePage />}
          {page === 'privacy' && <PrivacyPage />}
          {page === 'cookies' && <CookiePage />}
          {viewingDoc && <DocumentViewer doc={viewingDoc} onClose={() => setViewingDoc(null)} />}
          <footer className="mt-10 pt-6 border-t border-gray-200 text-center text-sm text-gray-400">
            <div className="flex items-center justify-center gap-4">
              <button onClick={() => { setPage('privacy'); setSelectedPost(null); }} className="hover:text-teal-600">Privacy Policy</button>
              <span>•</span>
              <button onClick={() => { setPage('cookies'); setSelectedPost(null); }} className="hover:text-teal-600">Cookie Policy</button>
            </div>
            <p className="mt-2">© {new Date().getFullYear()} WatershedCrew</p>
          </footer>
        </div>
      </div>

      {showAuthModal && <AuthModal />}
      {showRsvpModal && <RsvpModal />}
      {selectedEventMap && <EventMapModal />}
      {showNewPostModal && <NewPostModal />}
    </div>
  );
}