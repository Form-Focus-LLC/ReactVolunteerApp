import { useEffect, useState } from 'react';
import { Home, Calendar, MessageSquare, FileText, BookOpen, BarChart3, MessageCircle, Menu, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { PUBLIC_DOCUMENTS_ENABLED } from '../../features';
import { pathForPage } from '../../router/routes';
import AccessibleDialog from '../shared/AccessibleDialog';
import AccountMenu from '../shared/AccountMenu';
import AppLink from '../shared/AppLink';

const navItems = [
  { id: 'home', icon: Home, label: 'Home' },
  { id: 'events', icon: Calendar, label: 'Events' },
  { id: 'polls', icon: BarChart3, label: 'Polls' },
  { id: 'forum', icon: MessageSquare, label: 'Forum' },
  ...(PUBLIC_DOCUMENTS_ENABLED ? [{ id: 'documents', icon: FileText, label: 'Documents' }] : []),
  { id: 'resources', icon: BookOpen, label: 'Resources' },
  { id: 'feedback', icon: MessageCircle, label: 'Feedback' },
];

export default function PublicHeader() {
  const { page, route, setAccountMenuOpen } = useApp();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => { setDrawerOpen(false); }, [route.path]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => { if (desktop.matches) setDrawerOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  const links = (inDrawer = false) => navItems.map(({ id, icon: Icon, label }) => {
    const active = page === id || page === `${id.replace(/s$/, '')}Detail`;
    return (
      <AppLink key={id} to={pathForPage(id)} onClick={inDrawer ? () => setDrawerOpen(false) : undefined}
        aria-current={active ? 'page' : undefined}
        className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap ${inDrawer ? 'w-full' : ''} ${active ? 'bg-teal-100 text-teal-700' : 'text-gray-600 hover:bg-gray-100'}`}>
        <Icon size={18} aria-hidden="true" />{label}
      </AppLink>
    );
  });

  return (
    <>
      <header className="sticky top-0 z-[1800] border-b border-gray-200 bg-white/95 shadow-sm backdrop-blur">
        <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-1.5 sm:px-6 lg:px-8">
          <button type="button" aria-label="Open navigation" aria-expanded={drawerOpen} aria-controls="mobile-navigation"
            onClick={() => { setAccountMenuOpen(false); setDrawerOpen(true); }}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-teal-800 hover:bg-teal-50 lg:hidden">
            <Menu size={24} aria-hidden="true" />
          </button>
          <nav aria-label="Primary navigation" className="hidden min-w-0 flex-1 items-center justify-center gap-1 lg:flex">
            {links()}
          </nav>
          <div className="ml-auto shrink-0">
            <AccountMenu embedded />
          </div>
        </div>
      </header>
      {drawerOpen && (
        <AccessibleDialog label="Site navigation" placement="left" onClose={() => setDrawerOpen(false)}>
          <div id="mobile-navigation" className="flex h-full min-h-0 w-full flex-col bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-4 py-2">
              <h2 className="font-semibold text-gray-800">Navigation</h2>
              <button type="button" aria-label="Close navigation" onClick={() => setDrawerOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100">
                <X size={22} aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Primary navigation" className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
              {links(true)}
            </nav>
          </div>
        </AccessibleDialog>
      )}
    </>
  );
}
