// components/admin/AdminEvents.jsx
import { Calendar, Plus, Edit2, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export default function AdminEvents() {
  const { events, openNewEvent, openEditEvent, deleteEvent } = useApp();

  return (
    <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
      <div className="px-6 py-4 border-b flex items-center justify-between">
        <div className="flex items-center gap-3"><Calendar className="text-teal-600" /><h2 className="text-xl font-bold text-gray-800">Events</h2></div>
        <button onClick={openNewEvent} className="flex items-center gap-2 px-4 py-2 bg-teal-500 text-white rounded-lg text-sm hover:bg-teal-600"><Plus size={18} />New Event</button>
      </div>
      <div className="p-6 space-y-4">{events.map(e=>(
        <div key={e.id} className="border rounded-xl p-4 hover:border-teal-200 flex items-start justify-between">
          <div className="flex gap-4">
            <div className="bg-gradient-to-br from-teal-500 to-cyan-500 text-white rounded-xl p-3 text-center min-w-14">
              <div className="text-xs">{new Date(e.date+'T12:00:00').toLocaleDateString('en-US',{month:'short'})}</div>
              <div className="text-xl font-bold">{new Date(e.date+'T12:00:00').getDate()}</div>
            </div>
            <div><h3 className="font-semibold text-gray-800">{e.title}</h3><p className="text-gray-500 text-sm">{e.location} • {e.time}</p>{e.description&&<p className="text-gray-400 text-sm">{e.description}</p>}</div>
          </div>
          <div className="flex gap-2">
            <button onClick={()=>openEditEvent(e)} className="text-teal-600 hover:bg-teal-50 p-2 rounded-lg"><Edit2 size={18}/></button>
            <button onClick={()=>deleteEvent(e.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><Trash2 size={18}/></button>
          </div>
        </div>
      ))}
      {events.length===0 && <p className="text-gray-400 text-center py-8">No events yet.</p>}
      </div>
    </div>
  );
}