import { logError } from '../../../utils/logError';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, BarChart3, Calendar, Clock, MapPin, Users } from 'lucide-react';
import { guestRegistrationWindow } from '@watershed/shared';
import { useApp } from '../../../context/AppContext';
import EventImageGallery from '../../events/EventImageGallery';
import EventComments from '../../events/EventComments';
import { eventImages } from '../../../utils/eventImageList';
import PollCard from '../../polls/PollCard';
import { fetchPolls, type PollView } from '../../../services/polls';
import GuestEventSignup from '../../events/GuestEventSignup';

function EventDetails({ event }: { event: Record<string, any> }) {
  const { setSelectedEventMap, toggleRsvp, isRsvped } = useApp();
  const [choosing, setChoosing] = useState(false);
  const [localForm, setLocalForm] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const images = eventImages(event);
  const config = event.registration;
  const date = new Date(`${event.date}T12:00:00`);
  const cancelled = !!config?.cancelled || event.deleting;
  const unavailable = config?.guestEnabled ? guestRegistrationWindow(event) : null;
  useEffect(() => {
    if (localForm) { formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); formRef.current?.focus({ preventScroll: true }); }
  }, [localForm]);
  return <div className="space-y-6">
    <header className="space-y-2">
      <p className="text-sm font-medium text-teal-700">Friends of Tillery Fields · Volunteer event</p>
      <h1 className="max-w-4xl text-3xl font-semibold leading-tight tracking-tight text-gray-900 sm:text-4xl">{event.title}</h1>
    </header>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
      <div className="min-w-0 space-y-6">
        {images.length > 0 && <EventImageGallery images={images} eventTitle={event.title} coverImageId={event.coverImageId} />}
        <section aria-labelledby="event-about-heading" className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
          <h2 id="event-about-heading" className="mb-4 text-2xl font-semibold text-gray-800">About this event</h2>
          <p className="whitespace-pre-wrap leading-7 text-gray-700">{event.description || 'More event details will be shared here.'}</p>
          {config?.addressNotes && <div className="mt-6 border-t border-gray-100 pt-5"><h3 className="font-semibold text-gray-800">Getting there</h3><p className="mt-2 whitespace-pre-wrap leading-6 text-gray-600">{config.addressNotes}</p></div>}
        </section>
        {localForm && <div ref={formRef} tabIndex={-1} className="scroll-mt-36 outline-none"><GuestEventSignup event={event} /></div>}
      </div>
      <aside aria-label="Event registration" className="row-start-1 rounded-2xl border border-gray-200 bg-white p-6 lg:sticky lg:top-28 lg:col-start-2 lg:row-start-auto">
        <h2 className="text-lg font-semibold text-gray-800">Event details</h2>
        <dl className="mt-5 space-y-5 text-sm leading-6 text-gray-700">
          <div className="flex gap-3"><Calendar className="mt-1 shrink-0 text-teal-700" size={19} aria-hidden="true" /><div><dt className="sr-only">Date</dt><dd>{Number.isNaN(date.getTime()) ? event.date : date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</dd></div></div>
          <div className="flex gap-3"><Clock className="mt-1 shrink-0 text-teal-700" size={19} aria-hidden="true" /><div><dt className="sr-only">Time</dt><dd>{event.time}{config?.endTime ? ` – ${config.endTime}` : ''}<span className="block text-gray-500">Central Time</span></dd></div></div>
          <div className="flex gap-3"><MapPin className="mt-1 shrink-0 text-teal-700" size={19} aria-hidden="true" /><div><dt className="sr-only">Location</dt><dd>{event.location}{event.lat && <button type="button" onClick={() => setSelectedEventMap(event)} className="block text-teal-700 underline underline-offset-2">View map</button>}</dd></div></div>
          {config?.participantsNeeded && <div className="flex gap-3"><Users className="mt-1 shrink-0 text-teal-700" size={19} aria-hidden="true" /><div><dt className="sr-only">Guest capacity</dt><dd>{config.participantsNeeded} local volunteer places</dd></div></div>}
        </dl>
        <p className={`mt-5 text-sm ${cancelled ? 'text-red-700' : 'text-gray-600'}`}>{cancelled ? 'This event has been cancelled.' : config?.guestEnabled ? unavailable || 'Local registration is open.' : 'Choose a registration option below.'}</p>
        <button type="button" disabled={cancelled} aria-expanded={choosing} aria-controls="event-registration-options" onClick={() => setChoosing(value => !value)} className="mt-5 w-full rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white hover:bg-teal-800 disabled:opacity-50">Register for this event</button>
        {choosing && <div id="event-registration-options" className="mt-5 space-y-4 border-t border-gray-100 pt-5">
          <h3 className="font-semibold text-gray-800">How would you like to register?</h3>
          {config?.givePulseUrl ? <a href={config.givePulseUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-2 rounded-xl border border-teal-700 px-4 py-3 font-medium text-teal-700">Register on GivePulse (preferred) <ArrowUpRight size={18} aria-hidden="true" /><span className="sr-only">(opens in a new tab)</span></a> : <p className="text-sm text-gray-500">A GivePulse event link hasn’t been added yet.</p>}
          {config?.guestEnabled ? <><button type="button" disabled={!!unavailable} onClick={() => { setLocalForm(true); if (localForm) { formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); formRef.current?.focus({ preventScroll: true }); } }} className="w-full rounded-xl bg-teal-50 px-4 py-3 text-left font-semibold text-teal-800 disabled:opacity-50">Register here</button><p className="text-xs leading-5 text-gray-500">No account or email verification. A parent or guardian can add minors.</p></> : <button type="button" aria-pressed={isRsvped(event.id)} onClick={() => toggleRsvp(event.id)} className="w-full rounded-xl bg-teal-50 px-4 py-3 text-left font-semibold text-teal-800">{isRsvped(event.id) ? 'Going!' : 'RSVP with a site account'}</button>}
          <p className="text-xs text-gray-500">Please register through one option.</p>
        </div>}
      </aside>
    </div>
    <EventComments eventId={event.id} alwaysOpen />
  </div>;
}

export default function EventDetailPage() {
  const { events, route, setPage } = useApp();
  const eventId = route?.params?.eventId;
  const event = events.find(item => item.id === eventId);
  const [linkedPolls, setLinkedPolls] = useState<PollView[]>([]);
  useEffect(() => {
    let active = true;
    if (!eventId) return () => { active = false; };
    fetchPolls().then(polls => { if (active) setLinkedPolls(polls.filter(poll => poll.eventId === eventId)); })
      .catch(failure => { void logError(failure, 'EventDetailPage-action', { operation: 'EventDetailPage.action', source: 'app/src/components/user/pages/EventDetailPage.tsx' }); if (active) setLinkedPolls([]); });
    return () => { active = false; };
  }, [eventId]);
  return <div className="space-y-6">
    <button type="button" onClick={() => setPage('events')} className="flex items-center gap-2 text-sm font-medium text-teal-700 hover:underline"><ArrowLeft size={17} aria-hidden="true" />All events</button>
    {event ? <EventDetails key={event.id} event={event} /> : <p className="rounded-2xl bg-white p-12 text-center text-gray-500">That event is no longer available. It may have been removed.</p>}
    {linkedPolls.length > 0 && <section aria-label="Polls for this event" className="space-y-3"><h2 className="flex items-center gap-2 text-lg font-semibold text-gray-800"><BarChart3 size={18} className="text-teal-600" aria-hidden="true" />Polls for this event</h2>{linkedPolls.map(poll => <PollCard key={poll.id} poll={poll} onChange={updated => setLinkedPolls(prev => prev.map(item => item.id === updated.id ? updated : item))} />)}</section>}
  </div>;
}
