import { useState, useEffect } from 'react';
import { Calendar, MapPin, ChevronDown, ChevronUp, Image as ImageIcon, Vote } from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import StorageImage from '../../shared/StorageImage';
import EventGalleryModal from '../EventGalleryModal';
import EventComments from '../EventComments';
import type { EventImage } from '@watershed/shared';

export default function CalendarPage() {
  const {
    events,
    isRsvped,
    toggleRsvp,
    setSelectedEventMap,
    polls = [],
    setPage,
  } = useApp();

  // Route support: check if URL contains /events/:eventId
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  // Gallery modal state
  const [galleryEvent, setGalleryEvent] = useState<{ images: EventImage[]; title: string } | null>(null);

  // Accordion state for embedded comments: map of eventId -> boolean
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const match = window.location.pathname.match(/^\/events\/([^/]+)$/);
    if (match) {
      const id = match[1];
      setSelectedEventId(id);
      setExpandedComments(prev => ({ ...prev, [id]: true }));
      // Scroll to element after render
      setTimeout(() => {
        const el = document.getElementById(`event-${id}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
    }
  }, []);

  const toggleCommentsDropdown = (eventId: string) => {
    setExpandedComments(prev => {
      const nextState = !prev[eventId];
      if (nextState) {
        window.history.pushState(null, '', `/events/${eventId}`);
      }
      return { ...prev, [eventId]: nextState };
    });
  };

  const handleOpenGallery = (evt: any) => {
    const images: EventImage[] = Array.isArray(evt.images) ? evt.images : [];
    if (images.length > 0) {
      setGalleryEvent({ images, title: evt.title });
    }
  };

  const handleNavigateToPoll = (pollId: string) => {
    setPage('polls');
    window.history.pushState(null, '', `/polls/${pollId}`);
  };

  return (
    <div className="bg-white rounded-2xl p-6 sm:p-8 shadow-sm border border-gray-100">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
          <Calendar className="text-teal-600" />
          <span>Events</span>
        </h2>
      </div>

      {events.length === 0 ? (
        <p className="text-gray-400 text-center py-12">No upcoming events.</p>
      ) : (
        <div className="space-y-4" role="feed" aria-label="Upcoming Events">
          {events.map((evt: any) => {
            const images: EventImage[] = Array.isArray(evt.images) ? evt.images : [];
            const coverImage = images.find(img => img.isCover) || images[0];
            const isCommentsOpen = !!expandedComments[evt.id];
            const isSelected = selectedEventId === evt.id;

            // Check if there is a linked poll for this event
            const linkedPoll = polls.find((p: any) => p.eventId === evt.id && p.status === 'published');

            return (
              <article
                key={evt.id}
                id={`event-${evt.id}`}
                className={`border rounded-xl p-4 sm:p-5 hover:border-teal-200 transition-all bg-white ${
                  isSelected ? 'ring-2 ring-teal-500 border-teal-300 shadow-md' : 'border-gray-100 shadow-sm'
                }`}
                aria-label={`Event: ${evt.title}`}
              >
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  {/* Date Badge */}
                  <div className="bg-gradient-to-br from-teal-500 to-cyan-500 text-white rounded-xl p-3 text-center min-w-14 flex-shrink-0">
                    <div className="text-xs uppercase font-medium">
                      {new Date(evt.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short' })}
                    </div>
                    <div className="text-xl font-bold">
                      {new Date(evt.date + 'T12:00:00').getDate()}
                    </div>
                  </div>

                  {/* Cover Image Thumbnail */}
                  {coverImage && (
                    <div className="relative group w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden flex-shrink-0 border border-gray-200 shadow-inner">
                      <StorageImage
                        path={coverImage.thumbnailPath || coverImage.path}
                        alt={coverImage.caption || `${evt.title} cover`}
                        className="w-full h-full object-cover transition-transform group-hover:scale-105 cursor-pointer"
                        onClick={() => handleOpenGallery(evt)}
                      />
                      {/* Gallery Indicator if > 1 image */}
                      {images.length > 1 && (
                        <button
                          onClick={() => handleOpenGallery(evt)}
                          className="absolute bottom-1 right-1 bg-black/75 hover:bg-black text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md flex items-center gap-1 shadow"
                          aria-label={`View photo gallery (${images.length} photos)`}
                          title="Open photo gallery"
                        >
                          <ImageIcon size={10} />
                          <span>{images.length}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Event Details */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold text-gray-800 text-base">{evt.title}</h3>
                      {linkedPoll && (
                        <button
                          onClick={() => handleNavigateToPoll(linkedPoll.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 transition-colors"
                        >
                          <Vote size={12} />
                          <span>Poll: {linkedPoll.title}</span>
                        </button>
                      )}
                    </div>
                    <p className="text-gray-500 text-sm flex items-center gap-1 mt-0.5">
                      <MapPin size={13} className="text-teal-600 flex-shrink-0" />
                      <span>{evt.location} • {evt.time}</span>
                    </p>
                    {evt.description && (
                      <p className="text-gray-600 text-sm mt-1 whitespace-pre-wrap">{evt.description}</p>
                    )}

                    {/* View Gallery link if > 1 image */}
                    {images.length > 1 && (
                      <button
                        onClick={() => handleOpenGallery(evt)}
                        className="mt-2 text-xs font-semibold text-teal-600 hover:text-teal-700 flex items-center gap-1"
                        aria-label={`View photo gallery for ${evt.title}`}
                      >
                        <ImageIcon size={14} />
                        <span>View Photo Gallery ({images.length} photos)</span>
                      </button>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                    {evt.lat && (
                      <button
                        onClick={() => setSelectedEventMap(evt)}
                        className="p-2.5 text-teal-600 hover:bg-teal-50 rounded-lg transition-colors"
                        title="View Map"
                        aria-label="View map location"
                      >
                        <MapPin size={18} />
                      </button>
                    )}
                    <button
                      onClick={() => toggleRsvp(evt.id)}
                      className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
                        isRsvped(evt.id)
                          ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                          : 'bg-teal-100 text-teal-800 hover:bg-teal-200'
                      }`}
                      aria-pressed={isRsvped(evt.id)}
                    >
                      {isRsvped(evt.id) ? 'Going!' : 'RSVP'}
                    </button>
                  </div>
                </div>

                {/* Dropdown toggle button for embedded comments */}
                <div className="mt-3 pt-3 border-t border-gray-100 flex items-center justify-between">
                  <button
                    id={`event-comments-toggle-${evt.id}`}
                    onClick={() => toggleCommentsDropdown(evt.id)}
                    aria-expanded={isCommentsOpen}
                    aria-controls={`event-comments-panel-${evt.id}`}
                    className="flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-400 rounded-lg px-2 py-1 transition-colors"
                  >
                    <span>Discussion & Questions</span>
                    {isCommentsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                </div>

                {/* Embedded Event Comments Dropdown Panel */}
                {isCommentsOpen && (
                  <div
                    id={`event-comments-panel-${evt.id}`}
                    role="region"
                    aria-labelledby={`event-comments-toggle-${evt.id}`}
                  >
                    <EventComments eventId={evt.id} eventTitle={evt.title} />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Gallery Modal */}
      {galleryEvent && (
        <EventGalleryModal
          images={galleryEvent.images}
          eventTitle={galleryEvent.title}
          onClose={() => setGalleryEvent(null)}
        />
      )}
    </div>
  );
}
