import { useState } from 'react';
import {
  MapContainer, TileLayer, Marker, Popup,
  Polyline, Polygon, Rectangle, useMapEvents
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin, Minus, Square, Hexagon, X } from 'lucide-react';

// ── Fix Leaflet's broken default icons in Vite ────────────────────────────────
import markerIconUrl from 'leaflet/dist/images/marker-icon.png';
import markerIcon2xUrl from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadowUrl from 'leaflet/dist/images/marker-shadow.png';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconUrl: markerIconUrl,
  iconRetinaUrl: markerIcon2xUrl,
  shadowUrl: markerShadowUrl,
});

// ── Colored dot icon for overlays / event markers ─────────────────────────────
function colorIcon(color) {
  return L.divIcon({
    className: '',
    html: `<div style="
      background:${color};width:14px;height:14px;border-radius:50%;
      border:2px solid white;box-shadow:0 1px 4px rgba(0,0,0,0.4)
    "></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
    popupAnchor: [0, -8],
  });
}

// ── Picked-location pin (event form) ──────────────────────────────────────────
const PIN_ICON = L.divIcon({
  className: '',
  html: `<div style="
    width:0;height:0;
    border-left:9px solid transparent;border-right:9px solid transparent;
    border-top:18px solid #0f766e;
    filter:drop-shadow(0 2px 2px rgba(0,0,0,0.3));
  "></div>`,
  iconSize: [18, 18],
  iconAnchor: [9, 18],
  popupAnchor: [0, -20],
});

// ── Drawing tools config ──────────────────────────────────────────────────────
const TOOLS = [
  { id: 'marker',    label: 'Pin',      Icon: MapPin  },
  { id: 'polyline',  label: 'Line',     Icon: Minus   },
  { id: 'polygon',   label: 'Area',     Icon: Hexagon },
  { id: 'rectangle', label: 'Box',      Icon: Square  },
];

const PALETTE = [
  '#3b82f6', '#10b981', '#ef4444', '#f59e0b',
  '#8b5cf6', '#ec4899', '#0ea5e9', '#000000',
];

// ── Inner component — must live inside <MapContainer> to use useMapEvents ─────
function MapController({ drawMode, pickMode, onMapClick, onDblClick }) {
  useMapEvents({
    click(e) { onMapClick?.(e.latlng); },
    dblclick(e) {
      e.originalEvent?.preventDefault();
      onDblClick?.(e.latlng);
    },
  });
  return null;
}

// ── Main exported component ───────────────────────────────────────────────────
//
// Props:
//   center        [lat, lng]           — initial map center
//   zoom          number               — initial zoom level
//   height        string               — CSS height of the map div
//   markers       [{lat,lng,label,color}]  — static pins (e.g. event locations)
//   overlays      [{id,type,coords,color,label}] — shapes from Firestore
//   pickMode      bool                 — single-click drops a pin and calls onPick
//   onPick        (latlng)=>void       — called in pickMode on click
//   pickedLocation {lat,lng}|null      — controlled picked pin
//   drawingTools  bool                 — show drawing toolbar (admin only)
//   isAdmin       bool
//   onSaveOverlay (overlay)=>void      — called when a shape is completed
//   onDeleteOverlay (id)=>void         — called when admin deletes a shape

export default function Map({
  center = [30.244, -97.712],  // Tillery St area, Austin TX — update to your watershed
  zoom = 14,
  height = '400px',
  markers = [],
  overlays = [],
  pickMode = false,
  onPick,
  pickedLocation = null,
  drawingTools = false,
  isAdmin = false,
  onSaveOverlay,
  onDeleteOverlay,
}) {
  const [drawMode, setDrawMode]       = useState(null);
  const [activeColor, setActiveColor] = useState('#3b82f6');
  const [activeLabel, setActiveLabel] = useState('');
  const [currentPts, setCurrentPts]   = useState([]);  // in-progress line/polygon points
  const [rectCorner1, setRectCorner1] = useState(null);

  // ── Handle every map click ──────────────────────────────────────────────────
  const handleClick = (latlng) => {
    if (pickMode) {
      onPick?.(latlng);
      return;
    }
    if (!drawMode) return;

    if (drawMode === 'marker') {
      onSaveOverlay?.({ type: 'marker', coords: [[latlng.lat, latlng.lng]], color: activeColor, label: activeLabel });
      return;
    }

    if (drawMode === 'rectangle') {
      if (!rectCorner1) {
        setRectCorner1(latlng);
      } else {
        onSaveOverlay?.({
          type: 'rectangle',
          coords: [[rectCorner1.lat, rectCorner1.lng], [latlng.lat, latlng.lng]],
          color: activeColor,
          label: activeLabel,
        });
        setRectCorner1(null);
      }
      return;
    }

    // polyline / polygon — keep accumulating points
    setCurrentPts(prev => [...prev, [latlng.lat, latlng.lng]]);
  };

  // ── Double-click finishes a line or area ────────────────────────────────────
  const handleDblClick = () => {
    if (drawMode === 'polyline' && currentPts.length >= 2) {
      onSaveOverlay?.({ type: 'polyline', coords: currentPts, color: activeColor, label: activeLabel });
      setCurrentPts([]);
    }
    if (drawMode === 'polygon' && currentPts.length >= 3) {
      onSaveOverlay?.({ type: 'polygon', coords: currentPts, color: activeColor, label: activeLabel });
      setCurrentPts([]);
    }
  };

  const cancelDraw = () => {
    setCurrentPts([]);
    setRectCorner1(null);
    setDrawMode(null);
  };

  const selectTool = (id) => {
    setCurrentPts([]);
    setRectCorner1(null);
    setDrawMode(prev => (prev === id ? null : id));
  };

  // ── Cursor style when drawing ───────────────────────────────────────────────
  const cursorStyle = (drawMode || pickMode) ? 'cursor-crosshair' : '';

  return (
    <div className={`relative rounded-xl overflow-hidden border border-gray-200 ${cursorStyle}`} style={{ height }}>

      {/* ── Drawing Toolbar ─────────────────────────────────────────────────── */}
      {drawingTools && isAdmin && (
        <div className="absolute top-2 left-2 z-[1000] bg-white rounded-xl shadow-lg p-2 flex flex-col gap-1 min-w-[110px]">
          {TOOLS.map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => selectTool(id)}
              title={label}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                drawMode === id
                  ? 'bg-teal-500 text-white'
                  : 'hover:bg-gray-100 text-gray-700'
              }`}
            >
              <Icon size={15} /> {label}
            </button>
          ))}

          {/* Color + label sub-panel — only when a tool is active */}
          {drawMode && (
            <div className="border-t border-gray-100 mt-1 pt-2 flex flex-col gap-2 px-1">
              <div className="flex flex-wrap gap-1">
                {PALETTE.map(c => (
                  <button
                    key={c}
                    onClick={() => setActiveColor(c)}
                    style={{ background: c }}
                    className={`w-5 h-5 rounded-full border-2 transition-transform ${
                      activeColor === c ? 'border-gray-800 scale-125' : 'border-white'
                    }`}
                  />
                ))}
              </div>
              <input
                type="text"
                placeholder="Label (optional)"
                value={activeLabel}
                onChange={e => setActiveLabel(e.target.value)}
                className="w-full px-2 py-1 text-xs border border-gray-200 rounded-lg outline-none focus:border-teal-400"
              />

              {/* In-progress hint */}
              {(drawMode === 'polyline' || drawMode === 'polygon') && currentPts.length > 0 && (
                <p className="text-xs text-gray-400">{currentPts.length} pts · dbl-click to finish</p>
              )}
              {drawMode === 'rectangle' && (
                <p className="text-xs text-gray-400">{rectCorner1 ? 'Click 2nd corner' : 'Click 1st corner'}</p>
              )}

              <button
                onClick={cancelDraw}
                className="flex items-center gap-1 text-xs text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg px-1 py-1"
              >
                <X size={11} /> Cancel
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Leaflet Map ──────────────────────────────────────────────────────── */}
      <MapContainer
        center={center}
        zoom={zoom}
        style={{ width: '100%', height: '100%' }}
        doubleClickZoom={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapController
          drawMode={drawMode}
          pickMode={pickMode}
          onMapClick={handleClick}
          onDblClick={handleDblClick}
        />

        {/* Picked location pin (event form) */}
        {pickedLocation && (
          <Marker position={[pickedLocation.lat, pickedLocation.lng]} icon={PIN_ICON}>
            <Popup>Event location</Popup>
          </Marker>
        )}

        {/* Event / static markers */}
        {markers.map((m, i) => (
          <Marker
            key={i}
            position={[m.lat, m.lng]}
            icon={m.color ? colorIcon(m.color) : undefined}
          >
            {m.label && <Popup>{m.label}</Popup>}
          </Marker>
        ))}

        {/* Saved overlays from Firestore */}
        {overlays.map(o => {
          const adminControls = isAdmin && onDeleteOverlay
            ? <button onClick={() => onDeleteOverlay(o.id)} className="text-red-500 text-xs mt-1 hover:underline">Delete</button>
            : null;

          if (o.type === 'marker') return (
            <Marker key={o.id} position={o.coords[0]} icon={colorIcon(o.color || '#3b82f6')}>
              <Popup>
                {o.label && <p className="font-medium text-sm">{o.label}</p>}
                {adminControls}
              </Popup>
            </Marker>
          );

          if (o.type === 'polyline') return (
            <Polyline key={o.id} positions={o.coords} color={o.color || '#3b82f6'} weight={3}>
              <Popup>
                {o.label && <p className="font-medium text-sm">{o.label}</p>}
                {adminControls}
              </Popup>
            </Polyline>
          );

          if (o.type === 'polygon') return (
            <Polygon key={o.id} positions={o.coords} color={o.color || '#10b981'} fillOpacity={0.2} weight={2}>
              <Popup>
                {o.label && <p className="font-medium text-sm">{o.label}</p>}
                {adminControls}
              </Popup>
            </Polygon>
          );

          if (o.type === 'rectangle') return (
            <Rectangle key={o.id} bounds={o.coords} color={o.color || '#f59e0b'} fillOpacity={0.15} weight={2}>
              <Popup>
                {o.label && <p className="font-medium text-sm">{o.label}</p>}
                {adminControls}
              </Popup>
            </Rectangle>
          );

          return null;
        })}

        {/* In-progress drawing preview */}
        {currentPts.length >= 2 && drawMode === 'polyline' && (
          <Polyline positions={currentPts} color={activeColor} dashArray="6 4" weight={2} opacity={0.7} />
        )}
        {currentPts.length >= 3 && drawMode === 'polygon' && (
          <Polygon positions={currentPts} color={activeColor} fillOpacity={0.1} dashArray="6 4" weight={2} opacity={0.7} />
        )}
      </MapContainer>
    </div>
  );
}
