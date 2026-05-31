import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

const esc = s => { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; };
const hasPat = p => p && p !== 'solid' && p !== 'none';
const toDash = (ss, w) => ss === 'dashed' ? `${w * 3},${w * 2}` : ss === 'dotted' ? `${w},${w * 2}` : null;

const safeColor = c =>
  (typeof c === 'string' && /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{1,20}|rgba?\([\d.,\s%]+\))$/.test(c.trim())) ? c.trim() : '';

const safeNum = (n, d) => (Number.isFinite(+n) ? +n : d);

const isSafeImageUrl = (u) => {
  if (typeof u !== 'string') return false;
  try {
    const url = new URL(u);
    return url.protocol === 'https:';
  } catch { return false; }
};

function ensurePattern(svg, pattern, fill, size) {
  let defs = svg.querySelector('defs');
  if (!defs) { defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs'); svg.insertBefore(defs, svg.firstChild); }
  const id = `pat_${pattern}_${fill.replace('#', '')}_${size}`;
  if (defs.querySelector(`#${id}`)) return id;
  const ns = 'http://www.w3.org/2000/svg';
  const p = document.createElementNS(ns, 'pattern');
  p.setAttribute('id', id); p.setAttribute('patternUnits', 'userSpaceOnUse');
  p.setAttribute('width', String(size)); p.setAttribute('height', String(size));
  const ln = (x1, y1, x2, y2) => { const l = document.createElementNS(ns, 'line'); [['x1', x1], ['y1', y1], ['x2', x2], ['y2', y2], ['stroke', fill], ['stroke-width', '2']].forEach(([k, v]) => l.setAttribute(k, String(v))); return l; };
  const dt = (cx, cy, r) => { const c = document.createElementNS(ns, 'circle'); [['cx', cx], ['cy', cy], ['r', r], ['fill', fill]].forEach(([k, v]) => c.setAttribute(k, String(v))); return c; };
  const s = size;
  ({ horizontal: () => p.appendChild(ln(0, s / 2, s, s / 2)), vertical: () => p.appendChild(ln(s / 2, 0, s / 2, s)), 'diagonal-right': () => p.appendChild(ln(0, 0, s, s)), 'diagonal-left': () => p.appendChild(ln(s, 0, 0, s)), crosshatch: () => { p.appendChild(ln(0, 0, s, s)); p.appendChild(ln(s, 0, 0, s)); }, grid: () => { p.appendChild(ln(s / 2, 0, s / 2, s)); p.appendChild(ln(0, s / 2, s, s / 2)); }, dots: () => p.appendChild(dt(s / 2, s / 2, s / 5)) }[pattern] || (() => { }))();
  defs.appendChild(p);
  return id;
}

function featureToLayer(feature, svgR) {
  const p = feature.properties || {}, g = feature.geometry;
  if (!g) return null;
  const stroke = p.stroke || p.strokeHex || '#ff4d6d';
  const fill = p.fill || p.fillHex || '#3366ff';
  const weight = p.strokeWidth || 3;
  const op = p.fillOpacity ?? 0.3;
  const ss = p.strokeStyle || 'solid';
  const pat = p.fillPattern || 'solid';

  if (p.type === 'text' && g.type === 'Point') {
    const [lng, lat] = g.coordinates;
    const color = safeColor(p.textColor) || '#fff';
    const bg    = safeColor(p.textBg)    || '#ff4d6d';
    const size  = safeNum(p.textSize, 16);
    return L.marker([lat, lng], {
      interactive: false, icon: L.divIcon({
        className: 'ol-text-wrap',
        html: `<div class="ol-map-text" data-base-size="${size}" data-base-zoom="${p.textBaseZoom ?? 14}" style="font-size:${size}px;color:${color};background:${bg};display:inline-block;padding:5px 10px;border-radius:6px;font-weight:700;white-space:nowrap;text-shadow:0 1px 3px rgba(0,0,0,.28)">${esc(p.text || '')}</div>`, iconAnchor: [0, 0]
      })
    });
  }
   if (p.type === 'image' && g.type === 'Point') {
    const [lng, lat] = g.coordinates;
    const m = L.marker([lat, lng], {
      icon: L.divIcon({
        className: 'ol-img-wrap',
        html: `<div style="display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#2b3b6f;border:2px solid #fff;color:#fff;font-size:14px;box-shadow:0 2px 6px rgba(0,0,0,.3)">📷</div>`,
        iconAnchor: [14, 14]
      })
    });
    const title = esc(p.imageTitle || p.legendTitle || 'Image');
    const ref = p.imageRef || '';
    const body = isSafeImageUrl(ref)
      ? `<a href="${esc(ref)}" target="_blank" rel="noreferrer">
           <img src="${esc(ref)}" alt="${title}"
             style="max-width:240px;max-height:200px;border-radius:8px;display:block;margin-top:6px" />
         </a>`
      : (ref ? `<br><small>${esc(ref)}</small>` : '');
    m.bindPopup(`<b>${title}</b>${body}`, { maxWidth: 280 });
    return m;
  }
  if (p.type === 'marker' || (!p.type && g.type === 'Point')) {
    const [lng, lat] = g.coordinates;
    const m = L.marker([lat, lng]);
    if (p.legendTitle) m.bindPopup(`<b>${esc(p.legendTitle)}</b>`);
    return m;
  }
  if (p.circleRadius != null && p.circleCenter) {
    const [lng, lat] = p.circleCenter;
    return L.circle([lat, lng], { radius: p.circleRadius, color: stroke, weight, fillColor: pat === 'none' ? 'transparent' : fill, fillOpacity: pat === 'none' ? 0 : (hasPat(pat) ? 0.08 : op), dashArray: toDash(ss, weight), renderer: svgR });
  }
  if (g.type === 'LineString')
    return L.polyline(g.coordinates.map(([lng, lat]) => [lat, lng]), { color: stroke, weight, dashArray: toDash(ss, weight), renderer: svgR });
  if (g.type === 'Polygon')
    return L.polygon(g.coordinates[0].map(([lng, lat]) => [lat, lng]), { color: stroke, weight, fillColor: pat === 'none' ? 'transparent' : fill, fillOpacity: pat === 'none' ? 0 : (hasPat(pat) ? 0.08 : op), dashArray: toDash(ss, weight), renderer: svgR });
  return null;
}

function applyPatterns(el, groups) {
  const svg = el?.querySelector('.leaflet-overlay-pane svg');
  if (!svg) return;
  Object.values(groups).forEach(({ features }) => {
    features.forEach(({ layer, feature }) => {
      const p = feature.properties || {};
      if (!hasPat(p.fillPattern) || !layer._path) return;
      const id = ensurePattern(svg, p.fillPattern, p.fill || p.fillHex || '#3366ff', p.patternSize || 12);
      layer._path.setAttribute('fill', `url(#${id})`);
      layer._path.setAttribute('fill-opacity', String(p.fillOpacity ?? 0.3));
    });
  });
}

function scaleTexts(el, z) {
  el?.querySelectorAll('.ol-map-text').forEach(t => {
    const b = parseFloat(t.dataset.baseSize) || 16;
    const bz = parseFloat(t.dataset.baseZoom) || 14;
    t.style.fontSize = Math.max(4, Math.round(b * Math.pow(2, z - bz))) + 'px';
  });
}

export default function Map({
  center = [30.244, -97.712], zoom = 14, height = '400px',
  markers = [], overlayGroups = [], visibleGroupIds = [],
  pickMode = false, onPick, pickedLocation,
}) {
  const cRef = useRef(null);
  const mRef = useRef(null);
  const svgR = useRef(null);
  const gRef = useRef({});
  const mkRef = useRef([]);
  const pkRef = useRef(null);
  const ptRef = useRef(null);

  useEffect(() => {
    if (!cRef.current || mRef.current) return;
    const m = L.map(cRef.current, { center, zoom, zoomControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://openstreetmap.org/copyright">OSM</a>', maxZoom: 19
    }).addTo(m);
    svgR.current = L.svg({ padding: .5 });
    mRef.current = m;
    const refresh = () => {
      scaleTexts(m.getContainer(), m.getZoom());
      clearTimeout(ptRef.current);
      ptRef.current = setTimeout(() => applyPatterns(m.getContainer(), gRef.current), 80);
    };
    m.on('zoomend', refresh);
    m.on('moveend', refresh);
    return () => { m.remove(); mRef.current = null; gRef.current = {}; };
  }, []);

  useEffect(() => { mRef.current?.setView(center, zoom); }, [center?.[0], center?.[1], zoom]);

  useEffect(() => {
    const m = mRef.current; if (!m || !pickMode) return;
    const fn = e => onPick?.(e.latlng);
    m.on('click', fn); return () => m.off('click', fn);
  }, [pickMode, onPick]);

  useEffect(() => {
    const m = mRef.current; if (!m) return;
    if (pkRef.current) { m.removeLayer(pkRef.current); pkRef.current = null; }
    if (pickedLocation?.lat != null) pkRef.current = L.marker([pickedLocation.lat, pickedLocation.lng]).addTo(m);
  }, [pickedLocation?.lat, pickedLocation?.lng]);

  useEffect(() => {
    const m = mRef.current; if (!m) return;
    mkRef.current.forEach(k => m.removeLayer(k)); mkRef.current = [];
    (markers || []).forEach(mk => {
      const marker = mk.color
        ? L.marker([mk.lat, mk.lng], { icon: L.divIcon({ className: 'ol-pin', html: `<div style="width:22px;height:22px;background:${mk.color};border:3px solid #fff;border-radius:50%;box-shadow:0 2px 6px rgba(0,0,0,.3)"></div>`, iconAnchor: [11, 11] }) })
        : L.marker([mk.lat, mk.lng]);
      // if (mk.label) marker.bindPopup(`<b>${mk.label}</b>`);
      if (mk.label) marker.bindPopup(`<b>${esc(mk.label)}</b>`);
      marker.addTo(m); mkRef.current.push(marker);
    });
  }, [JSON.stringify(markers)]);

  const gKey = overlayGroups.map(g => g.id).join(',');
  const vKey = visibleGroupIds.join(',');
  
  useEffect(() => {
    const m = mRef.current; if (!m) return;
    const svg = svgR.current;
    const visSet = new Set(visibleGroupIds);
    const ex = gRef.current;
    const cur = new Set(overlayGroups.map(g => g.id));

    Object.keys(ex).forEach(id => { if (!cur.has(id)) { m.removeLayer(ex[id].layer); delete ex[id]; } });

    overlayGroups.forEach(group => {
      if (ex[group.id]) return;
      const lg = L.layerGroup(), features = [];
      (group.geojson?.features || []).forEach(f => {
        try {
          const layer = featureToLayer(f, svg);
          if (layer) { lg.addLayer(layer); features.push({ layer, feature: f }); }
        } catch (err) { console.warn('overlay feature error', err); }
      });
      ex[group.id] = { layer: lg, features };
    });

    Object.entries(ex).forEach(([id, { layer }]) => {
      if (visSet.has(id)) { if (!m.hasLayer(layer)) layer.addTo(m); }
      else { if (m.hasLayer(layer)) m.removeLayer(layer); }
    });

    requestAnimationFrame(() => {
      applyPatterns(m.getContainer(), ex);
      scaleTexts(m.getContainer(), m.getZoom());
    });
  }, [gKey, vKey]);

  return (
    <>
      <style>{`.ol-text-wrap,.ol-img-wrap,.ol-pin{background:transparent!important;border:none!important}`}</style>
      <div ref={cRef} style={{ height, width: '100%', borderRadius: '12px', overflow: 'hidden' }} />
    </>
  );
}

