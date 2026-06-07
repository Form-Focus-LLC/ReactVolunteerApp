// components/user/pages/CalendarPage.jsx
import { Calendar, MapPin } from 'lucide-react';
import { useApp } from '../../../context/AppContext';

export default function CalendarPage() {
  const { events, isRsvped, toggleRsvp, setSelectedEventMap } = useApp();

  return (
    <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
      <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2 mb-6"><Calendar className="text-teal-600" />Events</h2>
      {events.length === 0
        ? <p className="text-gray-400 text-center py-12">No upcoming events.</p>
        : <div className="space-y-4">{events.map(evt => (
          <div key={evt.id} className="border border-gray-100 rounded-xl p-4 hover:border-teal-200 flex items-center gap-4">
            <div className="bg-gradient-to-br from-teal-500 to-cyan-500 text-white rounded-xl p-3 text-center min-w-14">
              <div className="text-xs">{new Date(evt.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short' })}</div>
              <div className="text-xl font-bold">{new Date(evt.date + 'T12:00:00').getDate()}</div>
            </div>
            <div className="flex-1">
              <h3 className="font-semibold text-gray-800">{evt.title}</h3>
              <p className="text-gray-500 text-sm flex items-center gap-1"><MapPin size={12} />{evt.location} • {evt.time}</p>
              {evt.description && <p className="text-gray-400 text-sm mt-1">{evt.description}</p>}
            </div>
            {evt.lat && <button onClick={() => setSelectedEventMap(evt)} className="px-3 py-2 text-teal-600 hover:bg-teal-50 rounded-lg"><MapPin size={16} /></button>}
            <button onClick={() => toggleRsvp(evt.id)} className={`px-4 py-2 rounded-lg text-sm font-medium ${isRsvped(evt.id) ? 'bg-emerald-500 text-white' : 'bg-teal-100 text-teal-700 hover:bg-teal-200'}`}>
              {isRsvped(evt.id) ? 'Going!' : 'RSVP'}
            </button>
          </div>
        ))}</div>}
    </div>
  );
}