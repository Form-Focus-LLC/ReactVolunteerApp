// components/user/pages/HomePage.jsx
import { lazy, Suspense } from 'react';
import { Droplets, Leaf, MapPin, Target, Users, HelpCircle, ChevronDown, Check } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import OverlayPanel from '../../OverlayPanel';
import Markdown from '../../shared/Markdown';
import HomeActivity from '../HomeActivity';
import PublicUpdatesFeed from '../PublicUpdatesFeed';
import { resolveSiteContent } from '../../../siteContent';

const MapView = lazy(() => import('../../Map'));

const faqs = [
  {
    q: 'What is the purpose of this group?',
    a: ['This group organizes volunteers to help beautify and enrich Tillery Fields and the surrounding community.'],
  },
  {
    q: 'What is the purpose of this site?',
    a: [
      'This site gives community members a place to share ideas and concerns about Tillery Fields. What projects would you like to work on? How could the fields serve our communities better? What issues could this group address?',
      'You can make your voice heard through polls, the community forum, and direct email to admin.',
    ],
  },
  {
    q: 'How do I use the polls?',
    a: [
      'Administrators create polls at the community’s request or when the group needs ranked input. Polls can help choose projects, schedule volunteer gatherings, and answer similar questions.',
      'A poll may be open to everyone or limited to people with accounts. Depending on the poll, results may appear immediately, be published later, or be withheld.',
    ],
  },
  {
    q: 'How can I use the forum?',
    a: [
      'You need an account to use the forum. Accounts help us moderate discussions and keep the site secure. After creating an account, you can choose to post anonymously.',
    ],
  },
  {
    q: 'What resources does this group have?',
    a: [
      'This group is an official volunteer organization through Keep Austin Beautiful and Adopt A Creek. The Founding documents section in Resources contains the Adopt A Creek Agreement, which explains the group’s responsibilities, and the Restoration Plan, which lists approved goals.',
      'The Restoration Plan is a starting point and can be updated with community input.',
      'On volunteer days, the city provides needed equipment, protective clothing, and services such as trash pickup through these programs. additionally, representatives from the city will be present to teach, guide, and assist volunteers.',
    ],
  },
];

export default function HomePage() {
  const {
    siteContent, overlayGroups, effectiveVisibleIds, toggleOverlayGroup,
    submitted, signupNotice, newsletterRetryEmail, newsletterRetryBusy,
    signupError, form, setForm, setSignupError, handleSignup, handleNewsletterRetry,
    openFaq, setOpenFaq, publishedOverlayGroups
  } = useApp();
  const content = resolveSiteContent(siteContent);

  return (
    <div className="mx-auto grid max-w-[1600px] items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:grid-rows-[max-content_minmax(0,1fr)]">
      <div className="min-w-0 space-y-6">
        <div className="bg-gradient-to-r from-slate-800 via-teal-700 to-amber-700 text-white rounded-2xl p-8 text-center shadow-sm">
          <Droplets size={40} className="mx-auto mb-3 opacity-80" />
          <h1 className="text-3xl font-bold">Friends of Tillery Fields</h1>
        </div>

        {/* Mission (Markdown from Firestore) */}
        <section aria-labelledby="home-mission-heading" className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
          <h2 id="home-mission-heading" className="text-xl font-bold text-gray-800 mb-3 flex items-center gap-2"><Leaf className="text-emerald-600" size={24} /> Our Mission</h2>
          <Markdown>{content.mission}</Markdown>
        </section>
      </div>
      <HomeActivity />
      <div className="min-w-0 space-y-6 xl:col-start-1 xl:row-start-2">
        {/* ── Map (half) + Goals (half) in one row ── */}
        <div className="grid md:grid-cols-2 gap-6">
          <section aria-labelledby="home-area-heading" className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
            <h2 id="home-area-heading" className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-3"><MapPin className="text-teal-600" size={24} />Service Area</h2>
            <div className="relative w-full h-[320px]">
              <Suspense fallback={<div className="h-full rounded-xl bg-teal-50 grid place-items-center text-sm text-teal-700" role="status">Loading service-area map...</div>}>
                <MapView center={[30.244, -97.712]} zoom={14} height="100%"
                  overlayGroups={overlayGroups} visibleGroupIds={effectiveVisibleIds} />
              </Suspense>
              <OverlayPanel groups={publishedOverlayGroups} visibleIds={effectiveVisibleIds} onToggle={toggleOverlayGroup} />
            </div>
          </section>
          <section aria-labelledby="home-goals-heading" className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
            <h2 id="home-goals-heading" className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-3"><Target className="text-teal-600" size={24} />Our Goals</h2>
            <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-4">
              <h3 className="font-semibold text-emerald-900 mb-2">Restoration plan priorities</h3>
              <Markdown className="text-sm text-emerald-900 prose-p:text-emerald-900 prose-li:my-1 prose-ul:my-0">
                {content.goals}
              </Markdown>
            </div>
          </section>
        </div>

        <PublicUpdatesFeed />

        <div className="grid items-start gap-6 md:grid-cols-2">
        <section aria-labelledby="home-join-heading" className="min-w-0 rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
          <h2 id="home-join-heading" className="mb-4 text-xl font-bold text-gray-800">Join the effort</h2>
          <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-gray-800"><Users className="text-teal-600" size={20} />Volunteer</h3>
          {submitted
            ? <div role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-emerald-700">
                <p className="flex items-center gap-2"><Check size={20} />{signupNotice}</p>
                {newsletterRetryEmail && <button type="button" disabled={newsletterRetryBusy} onClick={handleNewsletterRetry}
                  className="mt-3 rounded-lg border border-emerald-700 px-4 py-2 text-sm font-medium hover:bg-emerald-100 disabled:opacity-50">
                  Retry newsletter signup
                </button>}
              </div>
            : <form onSubmit={handleSignup} className="space-y-4">
                <div className="grid gap-3">
                  <label className="sr-only" htmlFor="volunteer-name">Volunteer name</label>
                  <input id="volunteer-name" type="text" autoComplete="name" placeholder="Name" required value={form.name}
                    onChange={e => { setSignupError(''); setForm({ ...form, name: e.target.value }); }}
                    className="w-full rounded-lg border border-gray-200 px-4 py-2 outline-none focus:border-teal-500" />
                  <label className="sr-only" htmlFor="volunteer-email">Volunteer email</label>
                  <input id="volunteer-email" type="email" autoComplete="email" placeholder="Email" required value={form.email}
                    onChange={e => { setSignupError(''); setForm({ ...form, email: e.target.value }); }}
                    className="w-full rounded-lg border border-gray-200 px-4 py-2 outline-none focus:border-teal-500" />
                  <label className="sr-only" htmlFor="volunteer-phone">Volunteer phone, optional</label>
                  <input id="volunteer-phone" type="tel" autoComplete="tel" placeholder="Phone (optional)" value={form.phone}
                    onChange={e => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 px-4 py-2 outline-none focus:border-teal-500" />
                </div>
                <label className="flex items-start gap-3 text-sm text-gray-700">
                  <input type="checkbox" checked={form.newsletterOptIn}
                    onChange={e => setForm({ ...form, newsletterOptIn: e.target.checked })}
                    className="mt-0.5 h-4 w-4 accent-emerald-700" />
                  <span>Email me Friends of Tillery Fields newsletters. I can unsubscribe at any time.</span>
                </label>
                {signupError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{signupError}</p>}
                <button type="submit" className="rounded-lg bg-teal-500 px-6 py-2 font-medium text-white hover:bg-teal-600">Sign Up</button>
              </form>}
        </section>

        <section aria-labelledby="home-faq-heading" className="min-w-0 rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
          <h2 id="home-faq-heading" className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2"><HelpCircle className="text-teal-600" size={24} />FAQ</h2>
          <div className="space-y-2">{faqs.map((f, i) => (
            <div key={i} className="border border-gray-100 rounded-xl">
              <button type="button" aria-expanded={openFaq === i} aria-controls={`faq-answer-${i}`} onClick={() => setOpenFaq(openFaq === i ? null : i)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-gray-50">
                <span className="font-medium text-gray-700">{f.q}</span>
                <ChevronDown size={18} className={`shrink-0 text-gray-400 transition ${openFaq === i ? 'rotate-180' : ''}`} />
              </button>
              <div id={`faq-answer-${i}`} hidden={openFaq !== i} className="space-y-3 border-t bg-gray-50 px-4 py-3 text-gray-600">
                {f.a.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
              </div>
            </div>
          ))}</div>
        </section>
        </div>
      </div>
    </div>
  );
}
