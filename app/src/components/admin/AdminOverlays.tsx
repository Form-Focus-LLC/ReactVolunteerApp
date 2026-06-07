// components/admin/AdminOverlays.jsx
import { Layers, Upload, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import MapView from '../Map';
import OverlayPanel from '../OverlayPanel';

export default function AdminOverlays() {
  const {
    overlayGroups, setShowImportModal, effectiveVisibleIds,
    toggleOverlayGroup, deleteOverlayGroup,
  } = useApp();

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
        <div className="px-6 py-4 border-b flex items-center justify-between">
          <div className="flex items-center gap-3"><Layers className="text-teal-600" /><h2 className="text-xl font-bold text-gray-800">Map Overlays ({overlayGroups.length})</h2></div>
          <button onClick={() => setShowImportModal(true)} className="flex items-center gap-2 px-4 py-2 bg-teal-500 text-white rounded-lg text-sm hover:bg-teal-600"><Upload size={18} />Import GeoJSON</button>
        </div>
        <div className="px-6 py-3 bg-slate-50 border-b text-sm text-gray-500">
          Use the <strong>Overlay Builder</strong> to design map overlays, export as GeoJSON, then import here. Users can toggle overlay groups on and off from the map.
        </div>

        {overlayGroups.length > 0 && (
          <div className="px-6 pt-4">
            <div className="relative">
              <MapView center={[30.244, -97.712]} zoom={14} height="250px"
                overlayGroups={overlayGroups} visibleGroupIds={effectiveVisibleIds} />
              <OverlayPanel groups={overlayGroups} visibleIds={effectiveVisibleIds} onToggle={toggleOverlayGroup} />
            </div>
          </div>
        )}

        <div className="p-6 space-y-4">
          {overlayGroups.map(g => {
            const legendItems = g.geojson?.context?.legend?.items || [];
            return (
              <div key={g.id} className="border rounded-xl p-4 hover:border-teal-200">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-5 h-5 rounded-md border border-white shadow-sm" style={{ backgroundColor: g.color || '#3366ff' }} />
                    <div>
                      <h3 className="font-semibold text-gray-800">{g.name}</h3>
                      {g.description && <p className="text-gray-500 text-sm">{g.description}</p>}
                      <p className="text-gray-400 text-xs mt-1">
                        {g.geojson?.features?.length || 0} features • Added {g.createdAt?.toDate?.()?.toLocaleDateString() || '—'}
                      </p>
                    </div>
                  </div>
                  <button onClick={() => deleteOverlayGroup(g.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><Trash2 size={18} /></button>
                </div>
                {legendItems.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
                    {legendItems.map((it, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-xs text-gray-500">
                        <span className="w-3.5 h-2 rounded-sm"
                          style={{ backgroundColor: it.fill || 'transparent', border: `1.5px solid ${it.stroke || '#999'}` }} />
                        {it.title}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {overlayGroups.length === 0 && (
            <div className="text-center py-12 border-2 border-dashed rounded-xl">
              <Layers size={40} className="mx-auto text-gray-300 mb-3" />
              <p className="text-gray-400">No overlay groups yet.</p>
              <p className="text-gray-400 text-sm mt-1">Import GeoJSON from the Overlay Builder to get started.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}