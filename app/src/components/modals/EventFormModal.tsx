import { useRef, useState, type FormEvent } from 'react';
import AccessibleDialog from '../shared/AccessibleDialog';
// components/modals/EventFormModal.jsx
import { X } from 'lucide-react';
import { useApp } from '@runtime/app-context';
import MapView from '../Map';
import AdminEventImages from '../admin/AdminEventImages';
import EventRegistrationFields from '../admin/EventRegistrationFields';

export default function EventFormModal() {
  const {
    editingEventId, setShowEventModal, saveEvent,
    eventForm, setEventForm, eventError, setEventError,
    eventNotice, setEventNotice, events,
    overlayGroups, effectiveVisibleIds,
  } = useApp();

  const [saving, setSaving] = useState(false);
  const pendingSave = useRef(false);
  async function submitEvent(event: FormEvent) {
    event.preventDefault();
    if (pendingSave.current) return;
    pendingSave.current = true;
    setSaving(true);
    try { await saveEvent(event); }
    finally { pendingSave.current = false; setSaving(false); }
  }

  const editingEvent = editingEventId ? events.find(item => item.id === editingEventId) : null;
  const hasCoordinates = Number.isFinite(eventForm.lat) && Number.isFinite(eventForm.lng);

  return (
    <AccessibleDialog label="Event details" onClose={() => setShowEventModal(false)}>
      <div className="bg-white rounded-2xl p-8 max-w-2xl w-full shadow-2xl my-8">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-bold text-gray-800">{editingEventId ? 'Edit Event' : 'New Event'}</h2>
          <button aria-label="Close dialog" onClick={() => setShowEventModal(false)} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
        </div>
        <form onSubmit={submitEvent} className="space-y-4">
          <h3 className="font-semibold text-gray-800">Basic info</h3>
          <label htmlFor="event-title" className="block text-sm">Title</label>
          <input id="event-title" type="text" placeholder="Title" required value={eventForm.title} onChange={e => setEventForm({ ...eventForm, title: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="text-sm">Start date<input type="date" required value={eventForm.date} onChange={e => setEventForm({ ...eventForm, date: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" /></label>
            <label className="text-sm">Start time (Central)<input type="time" required value={eventForm.time} onChange={e => setEventForm({ ...eventForm, time: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" /></label>
          </div>
          <label htmlFor="event-location" className="block text-sm">Location</label>
          <input id="event-location" type="text" placeholder="Location" required value={eventForm.location} onChange={e => setEventForm({ ...eventForm, location: e.target.value })} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <label htmlFor="event-description" className="block text-sm">Description</label>
          <textarea id="event-description" placeholder="Description" value={eventForm.description} onChange={e => setEventForm({ ...eventForm, description: e.target.value })} rows={2} className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-teal-500 outline-none" />
          <div>
            <p className="text-xs text-gray-500 mb-1">Choose a map location or enter its latitude and longitude below.</p>
            <MapView center={hasCoordinates ? [eventForm.lat, eventForm.lng] : [30.244, -97.712]} zoom={hasCoordinates ? 15 : 13} height="200px"
              pickMode={true} onPick={(latlng) => setEventForm({ ...eventForm, lat: latlng.lat, lng: latlng.lng })}
              pickedLocation={hasCoordinates ? { lat: eventForm.lat, lng: eventForm.lng } : null}
              overlayGroups={overlayGroups} visibleGroupIds={effectiveVisibleIds} />
            <div className="grid sm:grid-cols-2 gap-3 mt-3">
              <label className="text-sm">Latitude<input type="number" step="any" min={-90} max={90} required={eventForm.lng != null} value={eventForm.lat ?? ''}
                onChange={e => setEventForm({ ...eventForm, lat: e.target.value === '' ? null : Number(e.target.value) })} className="w-full border rounded-lg p-2" /></label>
              <label className="text-sm">Longitude<input type="number" step="any" min={-180} max={180} required={eventForm.lat != null} value={eventForm.lng ?? ''}
                onChange={e => setEventForm({ ...eventForm, lng: e.target.value === '' ? null : Number(e.target.value) })} className="w-full border rounded-lg p-2" /></label>
            </div>
            {hasCoordinates && (
              <p className="text-xs text-teal-600 mt-1 flex items-center gap-2">
                Pinned: {eventForm.lat.toFixed(5)}, {eventForm.lng.toFixed(5)}
                <button type="button" onClick={() => setEventForm({ ...eventForm, lat: null, lng: null })} className="text-red-400 hover:text-red-600">Clear</button>
              </p>
            )}
          </div>
          <EventRegistrationFields eventForm={eventForm} setEventForm={setEventForm} />
          {eventError && <p role="alert" className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">{eventError}</p>}
          {eventNotice && <p role="status" className="text-emerald-700 text-sm bg-emerald-50 px-4 py-2 rounded-lg">{eventNotice}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={() => { setShowEventModal(false); setEventError(''); setEventNotice(''); }} className="flex-1 py-3 border border-gray-200 rounded-xl hover:bg-gray-50">Close</button>
            <button type="submit" disabled={saving} className="flex-1 bg-teal-500 text-white py-3 rounded-xl font-semibold hover:bg-teal-600 disabled:opacity-50">{saving ? 'Saving event…' : 'Save Event'}</button>
          </div>
        </form>

        {editingEvent
          ? <AdminEventImages event={editingEvent} />
          : (
            <p className="mt-4 rounded-xl border border-dashed border-gray-200 px-4 py-3 text-sm text-gray-500">
              Save the event first, then add photos and captions here.
            </p>
          )}
      </div>
    </AccessibleDialog>
  );
}
