import { useMemo } from 'react';
import { X } from 'lucide-react';
import Map from '../Map';
import { sanitizeGeoJSON } from '../../utils/geojson';

interface OverlayPreviewModalProps {
  overlay: { id: string; name: string; color: string; geojson: any; description?: string } | null;
  onClose: () => void;
}

export default function OverlayPreviewModal({ overlay, onClose }: OverlayPreviewModalProps) {
  const safeGroup = useMemo(() => {
    if (!overlay) return null;
    try {
      const raw = typeof overlay.geojson === 'string' ? JSON.parse(overlay.geojson) : overlay.geojson;
      const sanitized = sanitizeGeoJSON(raw);
      return { id: overlay.id, name: overlay.name, color: overlay.color, geojson: sanitized };
    } catch {
      return null;
    }
  }, [overlay]);

  if (!overlay) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[2000] p-4">
      <div className="bg-white rounded-2xl p-6 max-w-3xl w-full shadow-2xl">
        <div className="flex justify-between items-center mb-4">
          <div>
            <h2 className="text-xl font-bold text-gray-800">Preview: {overlay.name}</h2>
            {overlay.description && (
              <p className="text-sm text-gray-500 mt-1">{overlay.description}</p>
            )}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={24} /></button>
        </div>
        {safeGroup ? (
          <Map
            overlayGroups={[safeGroup]}
            visibleGroupIds={[safeGroup.id]}
            height="420px"
          />
        ) : (
          <div className="h-[420px] flex items-center justify-center bg-gray-100 rounded-xl">
            <p className="text-gray-400">Could not parse overlay GeoJSON for preview.</p>
          </div>
        )}
        <div className="mt-4 flex justify-end">
          <button onClick={onClose} className="px-6 py-2 bg-gray-100 rounded-xl hover:bg-gray-200 text-gray-700 font-medium">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}