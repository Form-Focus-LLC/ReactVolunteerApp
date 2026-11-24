import { ArrowRight, Calendar, MapPin } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import StorageImage from '../shared/StorageImage';
import { coverImage } from '../../utils/eventImageList';

export default function EventCard({ event }: { event: Record<string, any> }) {
  const { goToEvent } = useApp();
  const cover = coverImage(event);
  const date = new Date(`${event.date}T12:00:00`);
  return <article className="overflow-hidden rounded-xl border border-gray-200 bg-white transition-colors hover:border-teal-600">
    <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
      {cover && <StorageImage path={cover.thumbnailPath || cover.storagePath} alt={cover.caption || `${event.title} cover photo`} className="h-28 w-full rounded-lg object-cover sm:w-36" wrapperClassName="h-28 w-full rounded-lg sm:w-36 sm:shrink-0" />}
      <div className="min-w-0 flex-1 space-y-2">
        <h3 className="text-lg font-semibold text-gray-800"><button type="button" onClick={() => goToEvent(event.id)} className="text-left hover:text-teal-700 hover:underline">{event.title}</button></h3>
        <p className="flex flex-wrap items-center gap-2 text-sm text-gray-600"><Calendar size={16} aria-hidden="true" />{Number.isNaN(date.getTime()) ? event.date : date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · {event.time} CT</p>
        <p className="flex items-start gap-2 text-sm text-gray-600"><MapPin size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{event.location}</p>
        {event.description && <p className="line-clamp-2 text-sm leading-6 text-gray-600">{event.description}</p>}
        {event.registration?.cancelled && <p className="text-sm font-semibold text-red-700">Event cancelled</p>}
      </div>
      <button type="button" onClick={() => goToEvent(event.id)} className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-teal-700 px-4 py-3 text-sm font-semibold text-teal-700 hover:bg-teal-50 sm:self-center">View event <ArrowRight size={16} aria-hidden="true" /></button>
    </div>
  </article>;
}
