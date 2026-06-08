import { useState } from 'react';
import { Upload, Layers, Eye, Check, X, Trash2, Clock, CheckCircle, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import OverlayPreviewModal from './OverlayPreviewModal';

const statusColors = {
  pending: 'bg-amber-100 text-amber-700',
  approved: 'bg-emerald-100 text-emerald-700',
  rejected: 'bg-red-100 text-red-700',
};
const statusIcons = { pending: Clock, approved: CheckCircle, rejected: XCircle };

export default function AdminOverlays() {
  const {
    overlayGroups,
    overlayUploads,
    setShowImportModal,
    deleteOverlayGroup,
    approveOverlayUpload,
    rejectOverlayUpload,
    deleteOverlayUpload,
  } = useApp();

  const [previewData, setPreviewData] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectNote, setRejectNote] = useState('');
  const [actionLoading, setActionLoading] = useState(null);

  const pendingUploads = (overlayUploads || []).filter(u => u.status === 'pending');
  const processedUploads = (overlayUploads || []).filter(u => u.status !== 'pending');

  const handleApprove = async (id) => {
    setActionLoading(id);
    await approveOverlayUpload(id);
    setActionLoading(null);
  };

  const handleRejectConfirm = async () => {
    if (!rejectTarget) return;
    setActionLoading(rejectTarget);
    await rejectOverlayUpload(rejectTarget, rejectNote);
    setActionLoading(null);
    setRejectTarget(null);
    setRejectNote('');
  };

  const formatDate = (ts) => {
    if (!ts) return '—';
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">Map Overlays</h2>
          <p className="text-gray-500 mt-1">Review uploads from the overlay builder and manage active overlays</p>
        </div>
        <button
          onClick={() => setShowImportModal(true)}
          className="flex items-center gap-2 bg-teal-500 text-white px-5 py-2.5 rounded-xl font-semibold hover:bg-teal-600 transition-colors"
        >
          <Upload size={18} /> Manual Import
        </button>
      </div>

      {/* ── Pending Uploads ── */}
      {pendingUploads.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6">
          <h3 className="text-lg font-bold text-amber-800 flex items-center gap-2 mb-4">
            <Clock size={20} /> Pending Uploads ({pendingUploads.length})
          </h3>
          <div className="space-y-3">
            {pendingUploads.map(upload => (
              <div key={upload.id} className="bg-white rounded-xl p-4 border border-amber-100 shadow-sm">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-4 h-4 rounded flex-shrink-0" style={{ backgroundColor: upload.color || '#3366ff' }} />
                    <div className="min-w-0">
                      <h4 className="font-semibold text-gray-800 truncate">{upload.name}</h4>
                      {upload.description && <p className="text-xs text-gray-500 mt-0.5 truncate">{upload.description}</p>}
                      <p className="text-xs text-gray-400 mt-1">
                        {upload.featureCount} feature{upload.featureCount !== 1 ? 's' : ''} · by {upload.uploadedByEmail || 'unknown'} · {formatDate(upload.uploadedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0 ml-4">
                    <button onClick={() => setPreviewData(upload)} title="Preview"
                      className="p-2 rounded-lg hover:bg-gray-100 text-gray-500"><Eye size={18} /></button>
                    <button onClick={() => void handleApprove(upload.id)} title="Approve" disabled={actionLoading === upload.id}
                      className="p-2 rounded-lg hover:bg-emerald-100 text-emerald-600 disabled:opacity-50"><Check size={18} /></button>
                    <button onClick={() => { setRejectTarget(upload.id); setRejectNote(''); }} title="Reject"
                      className="p-2 rounded-lg hover:bg-red-100 text-red-500"><X size={18} /></button>
                    <button onClick={() => void deleteOverlayUpload(upload.id)} title="Delete"
                      className="p-2 rounded-lg hover:bg-red-100 text-red-400"><Trash2 size={16} /></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Active Overlays ── */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
          <Layers size={20} className="text-teal-600" />
          <h3 className="text-lg font-bold text-gray-800">Active Overlays ({overlayGroups.length})</h3>
        </div>
        {overlayGroups.length === 0 ? (
          <div className="px-6 py-12 text-center text-gray-400">
            <Layers size={40} className="mx-auto mb-3 opacity-30" />
            <p>No active overlays yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-50">
            {overlayGroups.map(g => (
              <div key={g.id} className="px-6 py-3 flex items-center justify-between hover:bg-gray-50">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-4 h-4 rounded flex-shrink-0" style={{ backgroundColor: g.color || '#3366ff' }} />
                  <div className="min-w-0">
                    <h4 className="font-medium text-gray-800 truncate">{g.name}</h4>
                    <p className="text-xs text-gray-400">
                      {g.geojson?.features?.length ?? g.featureCount ?? 0} features
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setPreviewData(g)} title="Preview"
                    className="p-2 rounded-lg hover:bg-gray-100 text-gray-500"><Eye size={18} /></button>
                  <button onClick={() => { if (window.confirm(`Delete overlay "${g.name}"?`)) deleteOverlayGroup(g.id); }} title="Delete"
                    className="p-2 rounded-lg hover:bg-red-100 text-red-400"><Trash2 size={16} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Upload History ── */}
      {processedUploads.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100">
            <h3 className="text-lg font-bold text-gray-800">Upload History ({processedUploads.length})</h3>
          </div>
          <div className="divide-y divide-gray-50">
            {processedUploads.map(u => {
              const StatusIcon = statusIcons[u.status] || Clock;
              return (
                <div key={u.id} className="px-6 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-3 h-3 rounded flex-shrink-0" style={{ backgroundColor: u.color || '#999' }} />
                    <span className="text-sm text-gray-700 truncate">{u.name}</span>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${statusColors[u.status] || ''}`}>
                      <StatusIcon size={12} /> {u.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-400">{formatDate(u.uploadedAt)}</span>
                    <button onClick={() => void deleteOverlayUpload(u.id)} title="Delete record"
                      className="p-1.5 rounded-lg hover:bg-red-100 text-red-400"><Trash2 size={14} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Reject Note Modal ── */}
      {rejectTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[2000] p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
            <h3 className="text-lg font-bold text-gray-800 mb-3">Reject Upload</h3>
            <textarea
              rows={3} maxLength={500} value={rejectNote} onChange={e => setRejectNote(e.target.value)}
              placeholder="Optional reason for rejection…"
              className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-red-400 outline-none text-sm"
            />
            <div className="mt-4 flex gap-3">
              <button onClick={() => setRejectTarget(null)} className="flex-1 py-2.5 border rounded-xl hover:bg-gray-50">Cancel</button>
              <button onClick={() => void handleRejectConfirm()} disabled={actionLoading === rejectTarget}
                className="flex-1 py-2.5 bg-red-500 text-white rounded-xl font-semibold hover:bg-red-600 disabled:opacity-50">
                {actionLoading === rejectTarget ? 'Rejecting…' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Preview Modal ── */}
      <OverlayPreviewModal overlay={previewData} onClose={() => setPreviewData(null)} />
    </div>
  );
}

// // components/admin/AdminOverlays.jsx
// import { Layers, Upload, Trash2 } from 'lucide-react';
// import { useApp } from '../../context/AppContext';
// import MapView from '../Map';
// import OverlayPanel from '../OverlayPanel';

// export default function AdminOverlays() {
//   const {
//     overlayGroups, setShowImportModal, effectiveVisibleIds,
//     toggleOverlayGroup, deleteOverlayGroup,
//   } = useApp();

//   return (
//     <div className="space-y-6">
//       <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
//         <div className="px-6 py-4 border-b flex items-center justify-between">
//           <div className="flex items-center gap-3"><Layers className="text-teal-600" /><h2 className="text-xl font-bold text-gray-800">Map Overlays ({overlayGroups.length})</h2></div>
//           <button onClick={() => setShowImportModal(true)} className="flex items-center gap-2 px-4 py-2 bg-teal-500 text-white rounded-lg text-sm hover:bg-teal-600"><Upload size={18} />Import GeoJSON</button>
//         </div>
//         <div className="px-6 py-3 bg-slate-50 border-b text-sm text-gray-500">
//           Use the <strong>Overlay Builder</strong> to design map overlays, export as GeoJSON, then import here. Users can toggle overlay groups on and off from the map.
//         </div>

//         {overlayGroups.length > 0 && (
//           <div className="px-6 pt-4">
//             <div className="relative">
//               <MapView center={[30.244, -97.712]} zoom={14} height="250px"
//                 overlayGroups={overlayGroups} visibleGroupIds={effectiveVisibleIds} />
//               <OverlayPanel groups={overlayGroups} visibleIds={effectiveVisibleIds} onToggle={toggleOverlayGroup} />
//             </div>
//           </div>
//         )}

//         <div className="p-6 space-y-4">
//           {overlayGroups.map(g => {
//             const legendItems = g.geojson?.context?.legend?.items || [];
//             return (
//               <div key={g.id} className="border rounded-xl p-4 hover:border-teal-200">
//                 <div className="flex items-start justify-between">
//                   <div className="flex items-center gap-3">
//                     <span className="w-5 h-5 rounded-md border border-white shadow-sm" style={{ backgroundColor: g.color || '#3366ff' }} />
//                     <div>
//                       <h3 className="font-semibold text-gray-800">{g.name}</h3>
//                       {g.description && <p className="text-gray-500 text-sm">{g.description}</p>}
//                       <p className="text-gray-400 text-xs mt-1">
//                         {g.geojson?.features?.length || 0} features • Added {g.createdAt?.toDate?.()?.toLocaleDateString() || '—'}
//                       </p>
//                     </div>
//                   </div>
//                   <button onClick={() => deleteOverlayGroup(g.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg"><Trash2 size={18} /></button>
//                 </div>
//                 {legendItems.length > 0 && (
//                   <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
//                     {legendItems.map((it, i) => (
//                       <div key={i} className="flex items-center gap-1.5 text-xs text-gray-500">
//                         <span className="w-3.5 h-2 rounded-sm"
//                           style={{ backgroundColor: it.fill || 'transparent', border: `1.5px solid ${it.stroke || '#999'}` }} />
//                         {it.title}
//                       </div>
//                     ))}
//                   </div>
//                 )}
//               </div>
//             );
//           })}
//           {overlayGroups.length === 0 && (
//             <div className="text-center py-12 border-2 border-dashed rounded-xl">
//               <Layers size={40} className="mx-auto text-gray-300 mb-3" />
//               <p className="text-gray-400">No overlay groups yet.</p>
//               <p className="text-gray-400 text-sm mt-1">Import GeoJSON from the Overlay Builder to get started.</p>
//             </div>
//           )}
//         </div>
//       </div>
//     </div>
//   );
// }