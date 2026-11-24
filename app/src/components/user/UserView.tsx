// components/user/UserView.jsx
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import HomePage from './pages/HomePage';
import EventsPage from './pages/EventsPage';
import EventDetailPage from './pages/EventDetailPage';
import PollsPage from './pages/PollsPage';
import PollDetailPage from './pages/PollDetailPage';
import ForumPage from './pages/ForumPage';
import DocumentsPage from './pages/DocumentsPage';
import ResourcesPage from './pages/ResourcesPage';
import FeedbackPage from './pages/FeedbackPage';
import ProfilePage from './pages/ProfilePage';
import PrivacyPage from './pages/PrivacyPage';
import CookiePage from './pages/CookiePage';
import DocumentViewer from '../DocumentViewer';
import AuthModal from '../modals/AuthModal';
import RsvpModal from '../modals/RsvpModal';
import NewPostModal from '../modals/NewPostModal';
import ReportContentModal from '../modals/ReportContentModal';
import AboutMe from './AboutMe';
import PublicHeader from './PublicHeader';
import AppLink from '../shared/AppLink';
import VerifyEmailBanner from './VerifyEmailBanner';
import { pathForPage } from '../../router/routes';
import { DEVELOPMENT_PREVIEW, LOCAL_EMAIL_TEST_MODE, PUBLIC_DOCUMENTS_ENABLED } from '../../features';
import { PRODUCTION_SITE_URL } from '@watershed/shared';
import { getFoundingDocument } from '../../foundingDocuments';

const EventMapModal = lazy(() => import('../modals/EventMapModal'));

export default function UserView() {
  const mainRef = useRef<HTMLElement>(null);
  const previousPath = useRef<string | null>(null);
  const {
    page, route,
    viewingDoc, closeDocument, showAuthModal, showRsvpModal, selectedEventMap, showNewPostModal,
    reportTarget,
  } = useApp();

  useEffect(() => {
    if (previousPath.current !== null && previousPath.current !== route.path && !viewingDoc) {
      if (route.params.foundingDocumentId) {
        // Keep the document title and Back link below the sticky navigation.
        mainRef.current?.focus({ preventScroll: true });
        if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
      } else mainRef.current?.focus();
    }
    previousPath.current = route.path;
  }, [route.path, route.params.foundingDocumentId, viewingDoc]);

  useEffect(() => {
    const siteName = 'Friends of Tillery Fields';
    const titles = {
      home: siteName,
      events: `Events | ${siteName}`,
      about: `About Me | ${siteName}`,
      eventDetail: `Event | ${siteName}`,
      polls: `Polls | ${siteName}`,
      pollDetail: `Poll | ${siteName}`,
      forum: `Forum | ${siteName}`,
      forumDetail: `Discussion | ${siteName}`,
      documents: `Documents | ${siteName}`,
      documentDetail: viewingDoc?.title ? `${viewingDoc.title} | ${siteName}` : `Document | ${siteName}`,
      resources: `${getFoundingDocument(route.params.foundingDocumentId)?.title || 'Resources'} | ${siteName}`,
      feedback: `Feedback | ${siteName}`,
      profile: `Profile | ${siteName}`,
      privacy: `Privacy Policy | ${siteName}`,
      cookies: `Cookie Policy | ${siteName}`,
    };
    document.title = titles[page] || siteName;
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical) canonical.href = `${PRODUCTION_SITE_URL}${route.path}`;
  }, [page, route.path, route.params.foundingDocumentId, viewingDoc?.title]);

  return (
    <div className="public-site-theme min-h-screen bg-gradient-to-br from-gray-100 via-amber-50 to-teal-50 text-gray-800">
      <a href="#main-content" className="skip-link">Skip to main content</a>
      <PublicHeader />

      {LOCAL_EMAIL_TEST_MODE && <p role="status" className="bg-amber-100 px-6 py-3 text-sm text-amber-950">Local test mode: disposable data, automatic email verification. Use fake emails and test passwords—not real credentials.</p>}
      {DEVELOPMENT_PREVIEW && <p role="status" className="bg-amber-100 px-6 py-3 text-sm text-amber-950">Development preview: test data only. Use an email address you control to verify your account.</p>}
      <VerifyEmailBanner />

      <main id="main-content" ref={mainRef} tabIndex={-1} className="p-4 sm:p-8 overflow-auto">
        <div>
          {page === 'home' && <HomePage />}
          {page === 'about' && <AboutMe />}
          {page === 'events' && <EventsPage />}
          {page === 'eventDetail' && <EventDetailPage />}
          {page === 'polls' && <PollsPage />}
          {page === 'pollDetail' && <PollDetailPage />}
          {(page === 'forum' || page === 'forumDetail') && <ForumPage />}
          {PUBLIC_DOCUMENTS_ENABLED && (page === 'documents' || page === 'documentDetail') && <DocumentsPage />}
          {page === 'resources' && <ResourcesPage />}
          {page === 'feedback' && <FeedbackPage />}
          {page === 'profile' && <ProfilePage />}
          {page === 'privacy' && <PrivacyPage />}
          {page === 'cookies' && <CookiePage />}
          {PUBLIC_DOCUMENTS_ENABLED && viewingDoc && <DocumentViewer doc={viewingDoc} onClose={closeDocument} />}
        </div>
      </main>

      <footer className="mx-4 mb-4 mt-2 border-t border-gray-200 pt-6 text-center text-sm text-gray-400 sm:mx-8 sm:mb-8">
        <div className="flex flex-wrap items-center justify-center gap-4">
          <AppLink to={pathForPage('about')} className="hover:text-teal-600">About Me</AppLink>
          <span aria-hidden="true">|</span>
          <AppLink to={pathForPage('privacy')} className="hover:text-teal-600">Privacy Policy</AppLink>
          <span aria-hidden="true">|</span>
          <AppLink to={pathForPage('cookies')} className="hover:text-teal-600">Cookie Policy</AppLink>
        </div>
        <p className="mt-2">
          Contact: <a className="break-all hover:text-teal-600" href="mailto:tilleryvolunteeradmin@gmail.com">tilleryvolunteeradmin@gmail.com</a>
        </p>
        <p className="mt-2">© {new Date().getFullYear()} Friends of Tillery Fields</p>
      </footer>

      {showAuthModal && <AuthModal />}
      {showRsvpModal && <RsvpModal />}
      {selectedEventMap && (
        <Suspense fallback={<div className="fixed inset-0 z-[3000] grid place-items-center bg-black/40 text-white" role="status">Loading map...</div>}>
          <EventMapModal />
        </Suspense>
      )}
      {showNewPostModal && <NewPostModal />}
      {reportTarget && <ReportContentModal />}
    </div>
  );
}
