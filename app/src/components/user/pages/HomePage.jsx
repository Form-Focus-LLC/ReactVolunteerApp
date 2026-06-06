// components/user/pages/HomePage.jsx
import { Droplets, Leaf, MapPin, Target, Users, Mail, HelpCircle, ChevronDown, Check } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import MapView from '../../Map';
import OverlayPanel from '../../OverlayPanel';
import Markdown from '../../shared/Markdown';
import AboutMe from '../AboutMe';

const faqs = [
  { q: 'What should I bring?', a: 'We provide gloves and bags. Bring water and sunscreen.' },
  { q: 'Age requirement?', a: 'Under 16 must be with an adult.' },
  { q: 'What if it rains?', a: 'Check email morning-of for updates.' },
];

export default function HomePage() {
  const {
    siteContent, overlayGroups, effectiveVisibleIds, toggleOverlayGroup,
    submitted, signupError, form, setForm, setSignupError, handleSignup,
    mailSubmitted, mailForm, setMailForm, handleMailingList,
    openFaq, setOpenFaq,
  } = useApp();

  return (
    <div className="grid lg:grid-cols-3 gap-6 items-start">
      {/* ── Left column: About Me ── */}
      <aside className="lg:col-span-1"><AboutMe /></aside>

      {/* ── Right column: main content ── */}
      <div className="lg:col-span-2 space-y-6">
        <div className="bg-gradient-to-r from-teal-600 via-cyan-600 to-emerald-600 text-white rounded-2xl p-8 text-center">
          <Droplets size={40} className="mx-auto mb-3 opacity-80" />
          <h1 className="text-3xl font-bold mb-2">Creek &amp; Watershed Clean-Up</h1>
          <p className="text-teal-100">Protecting our local waterways together</p>
        </div>

        {/* Mission (Markdown from Firestore) */}
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
          <h2 className="text-xl font-bold text-gray-800 mb-3 flex items-center gap-2"><Leaf className="text-emerald-600" size={24} /> Our Mission</h2>
          {siteContent.mission
            ? <Markdown>{siteContent.mission}</Markdown>
            : <p className="text-gray-400">Mission statement coming soon.</p>}
        </div>

        {/* ── Map (half) + Goals (half) in one row ── */}
        <div className="grid md:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
            <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-3"><MapPin className="text-teal-600" size={24} />Service Area</h2>
            <div className="relative w-full h-[320px]">
              <MapView center={[30.244, -97.712]} zoom={14} height="100%"
                overlayGroups={overlayGroups} visibleGroupIds={effectiveVisibleIds} />
              <OverlayPanel groups={overlayGroups} visibleIds={effectiveVisibleIds} onToggle={toggleOverlayGroup} />
            </div>
          </div>
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
            <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2 mb-3"><Target className="text-teal-600" size={24} />Our Goals</h2>
            {siteContent.goals
              ? <Markdown>{siteContent.goals}</Markdown>
              : <p className="text-gray-400">Goals coming soon.</p>}
          </div>
        </div>

        {/* Volunteer + Newsletter */}
        <div className="grid md:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
            <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2"><Users className="text-teal-600" size={24} />Volunteer</h2>
            {submitted
              ? <div className="bg-emerald-50 text-emerald-700 p-4 rounded-xl flex items-center gap-2"><Check size={20} />Thanks for signing up!</div>
              : <form onSubmit={handleSignup} className="space-y-3">
                  <input type="text" placeholder="Name" required value={form.name}
                    onChange={e => { setSignupError(''); setForm({ ...form, name: e.target.value }); }}
                    className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none" />
                  <input type="email" placeholder="Email" required value={form.email}
                    onChange={e => { setSignupError(''); setForm({ ...form, email: e.target.value }); }}
                    className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none" />
                  <input type="tel" placeholder="Phone (optional)" value={form.phone}
                    onChange={e => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-teal-500 outline-none" />
                  {signupError && <p className="text-red-500 text-sm bg-red-50 px-3 py-2 rounded-lg">{signupError}</p>}
                  <button type="submit" className="w-full bg-teal-500 text-white py-2 rounded-lg font-medium hover:bg-teal-600">Sign Up</button>
                </form>}
          </div>
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
            <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2"><Mail className="text-emerald-600" size={24} />Newsletter</h2>
            {mailSubmitted
              ? <div className="bg-emerald-50 text-emerald-700 p-4 rounded-xl flex items-center gap-2"><Check size={20} />Subscribed!</div>
              : <form onSubmit={handleMailingList} className="space-y-3">
                  <input type="email" placeholder="Email" required value={mailForm} onChange={e => setMailForm(e.target.value)}
                    className="w-full px-4 py-2 rounded-lg border border-gray-200 focus:border-emerald-500 outline-none" />
                  <button type="submit" className="w-full bg-emerald-500 text-white py-2 rounded-lg font-medium hover:bg-emerald-600">Subscribe</button>
                </form>}
          </div>
        </div>

        {/* FAQ */}
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
          <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2"><HelpCircle className="text-teal-600" size={24} />FAQ</h2>
          <div className="space-y-2">{faqs.map((f, i) => (
            <div key={i} className="border border-gray-100 rounded-xl">
              <button onClick={() => setOpenFaq(openFaq === i ? null : i)} className="w-full px-4 py-3 flex justify-between items-center hover:bg-gray-50">
                <span className="font-medium text-gray-700">{f.q}</span>
                <ChevronDown size={18} className={`text-gray-400 transition ${openFaq === i ? 'rotate-180' : ''}`} />
              </button>
              {openFaq === i && <div className="px-4 py-3 bg-gray-50 text-gray-600 border-t">{f.a}</div>}
            </div>
          ))}</div>
        </div>
      </div>
    </div>
  );
}