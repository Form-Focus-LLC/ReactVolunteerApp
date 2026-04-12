import { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

function esc(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

function dashArray(style, w) {
  if (style === 'dashed') return `${w * 3},${w * 2}`;
  if (style === 'dotted') return `${w},${w * 2}`;
  return null;
}

/* ── SVG fill-pattern injection ─────────────────────────────────── */

function ensureDefs(map) {
  const svg = map.getContainer().querySelector('.leaflet-overlay-pane svg');
  if (!svg) return null;
  let defs = svg.querySelector('defs');
  if (!defs) {
    defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    svg.insertBefore(defs, svg.firstChild);
  }
  return defs;
}

function patternId(pattern, fill, sz) {
  return `pat_${pattern}_${fill.replace('#', '')}_${sz}`;
}

function injectPattern(defs, pattern, fill, sz) {
  const id = patternId(pattern, fill, sz);
  if (defs.querySelector('#' + id)) return id;
  const ns = 'http://www.w3.org/2000/svg';
  const p = document.createElementNS(ns, 'pattern');
  p.setAttribute('id', id);
  p.setAttribute('patternUnits', 'userSpaceOnUse');
  p.setAttribute('width', sz);
  p.setAttribute('height', sz);

  const line = (x1, y1, x2, y2) => {
    const n = document.createElementNS(ns, 'line');
    n.setAttribute('x1', x1); n.setAttribute('y1', y1);
    n.setAttribute('x2', x2); n.setAttribute('y2', y2);
    n.setAttribute('stroke', fill); n.setAttribute('stroke-width', '2');
    return n;
  };
  const dot = (cx, cy, r) => {
    const n = document.createElementNS(ns, 'circle');
    n.setAttribute('cx', cx); n.setAttribute('cy', cy);
    n.setAttribute('r', r); n.setAttribute('fill', fill);
    return n;
  };

  const builders = {
    horizontal:        () => p.appendChild(line(0, sz/2, sz, sz/2)),
    vertical:          () => p.appendChild(line(sz/2, 0, sz/2, sz)),
    'diagonal-right':  () => p.appendChild(line(0, 0, sz, sz)),
    'diagonal-left':   () => p.appendChild(line(sz, 0, 0, sz)),
    crosshatch:        () => { p.appendChild(line(0,0,sz,sz)); p.appendChild(line(sz,0,0,sz)); },
    grid:              () => { p.appendChild(line(sz/2,0,sz/2,sz)); p.appendChild(line(0,sz/2,sz,sz/2)); },
    dots:              () => p.appendChild(dot(sz/2, sz/2, sz/5)),
  };
  (builders[pattern] || (() => {}))();
  defs.appendChild(p);
  return id;
}

function applyPatternsToMap(map, patternQueue) {
  if (!patternQueue.length) return;
  const defs = ensureDefs(map);
  if (!defs) return;
  patternQueue.forEach(({ layer, props }) => {
    const fill   = props.fill || props.fillHex || '#3388ff';
    const sz     = props.patternSize || 12;
    const pat    = props.fillPattern;
    const id     = injectPattern(defs, pat, fill, sz);
    const path   = layer._path || layer.getElement?.();
    if (path) {
      path.setAttribute('fill', `url(#${id})`);
      path.setAttribute('fill-opacity', String(props.fillOpacity ?? 0.3));
    }
  });
}

/* ── Tiny inline SVG icons for the panel ────────────────────────── */

const LayersIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round">
    <polygon points="12 2 2 7 12 12 22 7 12 2" />
    <polyline points="2 17 12 22 22 17" />
    <polyline points="2 12 12 17 22 12" />
  </svg>
);
const EyeOn = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />
  </svg>
);
const EyeOff = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round">
    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0
      015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0
      01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </svg>
);

/* ── Component ──────────────────────────────────────────────────── */

export default function Map({
  center = [30.244, -97.712],
  zoom = 14,
  height = '400px',
  markers = [],
  overlayGroups = [],          // { id, name, description, color, geojson }
  pickMode = false,
  onPick,
  pickedLocation = null,
}) {
  const containerRef        = useRef(null);
  const mapRef              = useRef(null);
  const svgRef              = useRef(null);
  const markerLayerRef      = useRef([]);
  const pickedRef           = useRef(null);
  const groupLayersRef      = useRef({});   // id → L.layerGroup
  const patternQueueRef     = useRef([]);
  const [panelOpen, setPanelOpen]   = useState(false);
  const [visibility, setVisibility] = useState({});   // id → boolean

  /* ── init map ──────────────────────────────────────────────────── */
  useEffect(() => {
    if (mapRef.current) return;
    const map = L.map(containerRef.current, {
      center, zoom,
      zoomControl: true,
      doubleClickZoom: !pickMode,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap', maxZoom: 19,
    }).addTo(map);
    svgRef.current = L.svg({ padding: 0.5 });
    mapRef.current = map;
    if (pickMode) map.on('click', e => onPick?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    return () => { map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── keep centre / zoom in sync ────────────────────────────────── */
  useEffect(() => { mapRef.current?.setView(center, zoom); }, [center[0], center[1], zoom]);

  /* ── static markers ────────────────────────────────────────────── */
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    markerLayerRef.current.forEach(m => map.removeLayer(m));
    markerLayerRef.current = [];
    markers.forEach(m => {
      const icon = L.divIcon({
        className: '',
        html: `<div style="width:32px;height:32px;background:${m.color||'#0f766e'};
          border:3px solid #fff;border-radius:50%;box-shadow:0 2px 8px rgba(0,0,0,.3);
          display:flex;align-items:center;justify-content:center">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3">
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg></div>`,
        iconSize: [32, 32], iconAnchor: [16, 16],
      });
      const mk = L.marker([m.lat, m.lng], { icon }).addTo(map);
      if (m.label) mk.bindPopup(`<strong>${esc(m.label)}</strong>`);
      markerLayerRef.current.push(mk);
    });
  }, [markers]);

  /* ── picked location marker ────────────────────────────────────── */
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    if (pickedRef.current) { map.removeLayer(pickedRef.current); pickedRef.current = null; }
    if (pickedLocation) {
      const icon = L.divIcon({
        className: '',
        html: `<div style="width:24px;height:24px;background:#0f766e;border:3px solid #fff;
          border-radius:50%;box-shadow:0 2px 8px rgba(0,0,0,.3)"></div>`,
        iconSize: [24, 24], iconAnchor: [12, 12],
      });
      pickedRef.current = L.marker([pickedLocation.lat, pickedLocation.lng], { icon }).addTo(map);
    }
  }, [pickedLocation]);

  /* ── render overlay groups ─────────────────────────────────────── */
  useEffect(() => {
    const map = mapRef.current; if (!map) return;

    // tear down old groups
    Object.values(groupLayersRef.current).forEach(lg => map.removeLayer(lg));
    groupLayersRef.current = {};
    patternQueueRef.current = [];

    overlayGroups.forEach(group => {
      if (!group.geojson?.features?.length) return;
      const vis = visibility[group.id] !== false;
      const lg  = L.layerGroup();

      group.geojson.features.forEach(feature => {
        const p = feature.properties || {};
        const g = feature.geometry;
        if (!g) return;

        const stroke   = p.stroke || p.strokeHex || '#3388ff';
        const fill     = p.fill   || p.fillHex   || '#3388ff';
        const weight   = p.strokeWidth || 3;
        const opacity  = p.fillOpacity ?? 0.3;
        const sStyle   = p.strokeStyle || 'solid';
        const pat      = p.fillPattern || 'solid';
        const hasPat   = pat !== 'solid' && pat !== 'none';

        const pathOpts = {
          color: stroke, weight,
          fillColor:   pat === 'none' ? 'transparent' : fill,
          fillOpacity: pat === 'none' ? 0 : (hasPat ? 0.12 : opacity),
          dashArray:   dashArray(sStyle, weight),
          renderer:    hasPat ? svgRef.current : undefined,
        };

        try {
          if (p.type === 'text' && g.type === 'Point') {
            const [lng, lat] = g.coordinates;
            const icon = L.divIcon({
              className: '',
              html: `<div style="font-size:${p.textSize||16}px;color:${p.textColor||'#fff'};
                background:${p.textBg||'#ff4d6d'};padding:5px 10px;border-radius:6px;
                font-weight:700;white-space:nowrap;
                text-shadow:0 1px 3px rgba(0,0,0,.28)">${esc(p.text||'')}</div>`,
              iconAnchor: [0, 0],
            });
            L.marker([lat, lng], { icon, interactive: false }).addTo(lg);

          } else if (p.type === 'image' && g.type === 'Point') {
            const [lng, lat] = g.coordinates;
            const title = p.imageTitle || p.legendTitle || 'Image Point';
            const icon = L.divIcon({
              className: '',
              html: `<div style="display:grid;place-items:center;width:30px;height:30px;
                border-radius:50%;background:#2b3b6f;border:2px solid #fff;color:#fff;
                font-size:14px;box-shadow:0 2px 6px rgba(0,0,0,.3)">📷</div>`,
              iconSize: [30, 30], iconAnchor: [15, 15],
            });
            const mk = L.marker([lat, lng], { icon }).addTo(lg);
            mk.bindPopup(`<strong>${esc(title)}</strong>${p.imageRef ? `<br><small>${esc(p.imageRef)}</small>` : ''}`);

          } else if (g.type === 'Point') {
            const [lng, lat] = g.coordinates;
            const mk = L.marker([lat, lng]).addTo(lg);
            if (p.legendTitle) mk.bindPopup(`<strong>${esc(p.legendTitle)}</strong>`);

          } else if (g.type === 'LineString') {
            L.polyline(g.coordinates.map(([ln, la]) => [la, ln]), pathOpts).addTo(lg);

          } else if (g.type === 'Polygon') {
            if (p.circleRadius && p.circleCenter) {
              const [lng, lat] = p.circleCenter;
              L.circle([lat, lng], { ...pathOpts, radius: p.circleRadius }).addTo(lg);
            } else {
              const ring = g.coordinates[0].map(([ln, la]) => [la, ln]);
              if (ring.length > 1 && ring[0][0] === ring[ring.length-1][0]
                  && ring[0][1] === ring[ring.length-1][1]) ring.pop();
              const layer = L.polygon(ring, pathOpts).addTo(lg);
              if (hasPat) patternQueueRef.current.push({ layer, props: p });
            }
          }
        } catch (err) { console.warn('Overlay render error', err); }
      });

      groupLayersRef.current[group.id] = lg;
      if (vis) lg.addTo(map);
    });

    // apply SVG fill patterns after Leaflet renders the paths
    requestAnimationFrame(() => {
      applyPatternsToMap(map, patternQueueRef.current);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayGroups, visibility]);

  /* ── reapply patterns after zoom / pan (SVG paths get recreated) ── */
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    const re = () => requestAnimationFrame(() =>
      applyPatternsToMap(map, patternQueueRef.current));
    map.on('zoomend moveend', re);
    return () => map.off('zoomend moveend', re);
  }, []);

  /* ── toggle helpers ────────────────────────────────────────────── */
  const toggle = useCallback(id => {
    setVisibility(prev => {
      const on = prev[id] === false;       // was hidden → now show
      const map = mapRef.current;
      const lg  = groupLayersRef.current[id];
      if (map && lg) { on ? lg.addTo(map) : map.removeLayer(lg); }
      if (on) requestAnimationFrame(() =>
        applyPatternsToMap(map, patternQueueRef.current));
      return { ...prev, [id]: on };
    });
  }, []);

  const toggleAll = useCallback(on => {
    const next = {};
    const map = mapRef.current;
    overlayGroups.forEach(g => {
      next[g.id] = on;
      const lg = groupLayersRef.current[g.id];
      if (map && lg) { on ? lg.addTo(map) : map.removeLayer(lg); }
    });
    setVisibility(next);
    if (on) requestAnimationFrame(() =>
      applyPatternsToMap(map, patternQueueRef.current));
  }, [overlayGroups]);

  /* ── derive swatch colour from first feature ───────────────────── */
  const swatch = g => {
    if (g.color) return g.color;
    const f = g.geojson?.features?.[0]?.properties;
    return f?.stroke || f?.strokeHex || f?.fill || f?.fillHex || '#3388ff';
  };

  /* ── collect visible legend entries ─────────────────────────────── */
  const legendItems = overlayGroups
    .filter(g => visibility[g.id] !== false)
    .flatMap(g => (g.geojson?.features || [])
      .filter(f => f.properties?.legendTitle)
      .map(f => f.properties));

  const hasGroups = overlayGroups.length > 0;

  /* ── render ────────────────────────────────────────────────────── */
  return (
    <div className="relative rounded-xl overflow-hidden" style={{ height }}>
      <div ref={containerRef} className="w-full h-full" />

      {hasGroups && (
        <div className="absolute top-2.5 right-2.5 z-[1000] w-64 select-none">

          {/* trigger button */}
          <button onClick={() => setPanelOpen(v => !v)}
            className={`flex items-center gap-2 px-3 py-2 bg-white shadow-lg border border-gray-200
              text-sm font-semibold text-gray-700 cursor-pointer w-full hover:bg-gray-50
              ${panelOpen ? 'rounded-t-xl border-b-0' : 'rounded-xl'}`}>
            <LayersIcon />
            <span>Layers</span>
            <span className="ml-auto bg-teal-100 text-teal-700 text-xs px-2 py-0.5 rounded-full">
              {overlayGroups.filter(g => visibility[g.id] !== false).length}/{overlayGroups.length}
            </span>
          </button>

          {panelOpen && (
            <div className="bg-white rounded-b-xl border border-gray-200 border-t-0 shadow-lg
              max-h-72 overflow-y-auto">

              {/* show / hide all */}
              <div className="flex gap-1.5 px-2.5 py-2 border-b border-gray-100">
                <button onClick={() => toggleAll(true)}
                  className="flex-1 text-[11px] font-semibold py-1 rounded-md
                    bg-emerald-50 text-emerald-600 border border-emerald-200 hover:bg-emerald-100">
                  Show All
                </button>
                <button onClick={() => toggleAll(false)}
                  className="flex-1 text-[11px] font-semibold py-1 rounded-md
                    bg-red-50 text-red-500 border border-red-200 hover:bg-red-100">
                  Hide All
                </button>
              </div>

              {/* group rows */}
              <div className="p-1.5 space-y-0.5">
                {overlayGroups.map(g => {
                  const on = visibility[g.id] !== false;
                  const c  = swatch(g);
                  const n  = g.geojson?.features?.length || 0;
                  return (
                    <button key={g.id} onClick={() => toggle(g.id)}
                      className={`flex items-center gap-2.5 w-full px-2.5 py-2 rounded-lg
                        text-left transition-all
                        ${on ? 'bg-gray-50 hover:bg-gray-100' : 'opacity-45 hover:opacity-70'}`}>
                      <span className="w-3.5 h-3.5 rounded flex-shrink-0 border-2 border-white"
                        style={{ background: c, boxShadow: `0 0 0 1px ${c}50` }} />
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs font-semibold text-gray-700 truncate">
                          {g.name}
                        </span>
                        {g.description && (
                          <span className="block text-[10px] text-gray-400 truncate leading-tight">
                            {g.description}
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] text-gray-400">{n}</span>
                      <span className={on ? 'text-teal-500' : 'text-gray-300'}>
                        {on ? <EyeOn /> : <EyeOff />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* legend */}
              {legendItems.length > 0 && (
                <div className="border-t border-gray-100 px-2.5 py-2">
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">
                    Legend
                  </p>
                  {legendItems.map((p, i) => (
                    <div key={i} className="flex items-center gap-2 py-0.5">
                      <span className="w-5 h-2.5 rounded-sm flex-shrink-0 border"
                        style={{
                          background: p.type === 'polyline' ? 'transparent'
                            : (p.fill || p.fillHex || '#3388ff'),
                          borderColor: p.stroke || p.strokeHex || '#3388ff',
                          borderWidth: p.type === 'polyline' ? '2px 0 0 0' : '1px',
                        }} />
                      <span className="text-[11px] text-gray-500 truncate">
                        {p.legendTitle}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
