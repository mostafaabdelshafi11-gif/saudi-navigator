'use strict';
{
// ---------- الخدمات (كلها مجانية مبنية على OpenStreetMap، ويمكن تبديلها من هنا) ----------
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const PHOTON = 'https://photon.komoot.io/api/', NOMINATIM = 'https://nominatim.openstreetmap.org/';
const OSRM = 'https://router.project-osrm.org/route/v1/driving/', VALHALLA = 'https://valhalla1.openstreetmap.de/route';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
let tt; const toast = (t, ms = 4500) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, ms); };
async function json(url, opt = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), ...opt });
  if (!r.ok) throw new Error(r.status); return r.json();
}

// ---------- حساب المسافات ----------
const R = Math.PI / 180, M = 111320;
const dist = (a, b) => Math.hypot((b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * R), b[1] - a[1]) * M;
const bearing = (a, b) => (Math.atan2((b[0] - a[0]) * Math.cos(a[1] * R), b[1] - a[1]) / R + 360) % 360;
const km = m => m < 950 ? Math.max(0, Math.round(m / 10) * 10) + ' م' : (m < 9950 ? (m / 1000).toFixed(1) : Math.round(m / 1000)) + ' كم';
const mins = s => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + ' د' : Math.floor(m / 60) + ' س' + (m % 60 ? ' ' + m % 60 + ' د' : ''); };
function decode(s) { // polyline6
  const out = []; let i = 0, y = 0, x = 0;
  const n = () => { let r = 0, k = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << k; k += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { y += n(); x += n(); out.push([x / 1e6, y / 1e6]); }
  return out;
}

// ---------- الخريطة ----------
maplibregl.setRTLTextPlugin(new URL('rtl.js', location.href).href, true);
const last = store.get('view', { c: [46.68, 24.71], z: 10 });
const isNight = () => { const h = new Date().getHours(); return h >= 18 || h < 6; };
let night = isNight(); document.documentElement.classList.toggle('night', night);
const map = new maplibregl.Map({ container: 'map', style: STYLE, center: last.c, zoom: last.z, maxPitch: 80, attributionControl: false, pixelRatio: Math.min(devicePixelRatio, 2), fadeDuration: 100, maxTileCacheSize: 40 });
map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'المسارات: OSRM، الأماكن: Overture Maps، البحث: Photon' }), 'bottom-right');
window.map = map;
setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 6000);
let mapErr = false;
map.on('error', e => { if (!mapErr && !map.isStyleLoaded()) { mapErr = true; toast('تعذّر تحميل الخريطة. تأكد من الإنترنت.'); } });
map.on('webglcontextrestored', () => map.setStyle(STYLE, { diff: false })); // آيفون قد يوقف الرسم ثم يعيده
map.on('moveend', () => { if (!nav) store.set('view', { c: map.getCenter().toArray(), z: map.getZoom() }); });
const line = coords => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });
const fc = features => ({ type: 'FeatureCollection', features });

function darken(layers) { // ألوان الليل فوق نفس الخريطة
  const set = (l, k, v) => { try { map.setPaintProperty(l.id, k, v); } catch {} };
  for (const l of layers) {
    const src = l['source-layer'], id = l.id;
    if (l.type === 'background') set(l, 'background-color', '#14262c');
    else if (l.type === 'raster') map.setLayoutProperty(id, 'visibility', 'none');
    else if (l.type === 'fill') { set(l, 'fill-pattern', undefined); set(l, 'fill-color', src === 'water' ? '#0b3a4c' : src === 'building' ? '#25434b' : /wood|grass|park/.test(id) || src === 'park' ? '#17352f' : '#182e34'); }
    else if (l.type === 'fill-extrusion') set(l, 'fill-extrusion-color', '#3a5b64');
    else if (l.type === 'line') set(l, 'line-color', src === 'waterway' ? '#0b3a4c' : src !== 'transportation' ? '#4b666e' : /casing/.test(id) ? '#0a171b' : /motorway/.test(id) ? '#a58a4f' : /trunk|primary|secondary|tertiary|link/.test(id) ? '#6c8a95' : /rail/.test(id) ? '#2c444b' : '#46626c');
    else if (l.type === 'symbol') { set(l, 'text-color', '#dbe8e8'); set(l, 'text-halo-color', '#0d1d22'); set(l, 'text-halo-width', 1.4); }
  }
}
map.on('style.load', () => {
  const layers = map.getStyle().layers;
  if (night) darken(layers);
  for (const l of layers) { // الأسماء بالعربي أولاً
    const tf = l.type === 'symbol' && l.layout?.['text-field'];
    if (tf && JSON.stringify(tf).includes('name')) map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ar'], ['get', 'name']]);
  }
  for (const l of layers) if (l.type === 'symbol' && l['source-layer'] === 'transportation_name') {
    map.setLayoutProperty(l.id, 'text-pitch-alignment', 'viewport'); map.setLayoutProperty(l.id, 'symbol-spacing', /shield/.test(l.id) ? 900 : 700);
  }
  if (map.getLayer('building-3d')) map.setPaintProperty('building-3d', 'fill-extrusion-opacity', .92);
  roads(layers);
  // المسار فوق كل الطرق والجسور، وتحت المباني والأسماء
  const lastRoad = layers.findLastIndex(l => l.type === 'line' && l['source-layer'] === 'transportation');
  const label = layers[lastRoad + 1]?.id;
  if (map.getStyle().sources.openmaptiles?.type === 'vector' && !layers.some(l => l.type === 'fill-extrusion'))
    map.addLayer({ id: 'b3', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 15,
      paint: { 'fill-extrusion-color': night ? '#25454b' : '#d9d5cc', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': .8 } }, label);
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  for (const id of ['other', 'route']) map.addSource(id, { type: 'geojson', data: fc([]) });
  const wd = (a, m) => ['interpolate', ['exponential', 2], ['zoom'], 8, a, 15.5, a + 2, 20, m / .067];
  map.addLayer({ id: 'other', type: 'line', source: 'other', layout: round, paint: { 'line-color': '#8aa0b4', 'line-width': wd(4, 4.5) } }, label);
  map.addLayer({ id: 'casing', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#0b3fa8', 'line-width': wd(7, 6) } }, label);
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#2f7bff', 'line-width': wd(5, 4.6) } }, label);
  if (map.getStyle().sources.openmaptiles?.type === 'vector') { // أرقام المخارج على الطرق السريعة
    const font = layers.find(l => l.layout?.['text-font'])?.layout['text-font'];
    map.addLayer({ id: 'exits', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', minzoom: 13, filter: ['all', ['==', ['get', 'subclass'], 'junction'], ['has', 'ref']],
      layout: { 'text-field': ['concat', 'مخرج ', ['get', 'ref']], 'text-size': 15, ...(font && { 'text-font': font }) }, paint: { 'text-color': '#fff', 'text-halo-color': '#0a6b3d', 'text-halo-width': 4 } });
  }
  map.setSky(night ? { 'sky-color': '#071a2c', 'horizon-color': '#1d3b4a', 'fog-color': '#142c33', 'sky-horizon-blend': .6, 'horizon-fog-blend': .6, 'fog-ground-blend': .75 }
    : { 'sky-color': '#5fb0e8', 'horizon-color': '#e6f1f5', 'fog-color': '#eeeade', 'sky-horizon-blend': .6, 'horizon-fog-blend': .6, 'fog-ground-blend': .75 });
  map.addLayer(Structures.layer, layers.slice(lastRoad + 1).find(l => l.type === 'symbol')?.id);
  map.setCenterClampedToGround(false); sKey = '';
  // الأماكن: نقاط ملونة وأسماء
  for (const id of ['poi_r20', 'poi_r7']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  const col = ['match', ['get', 'g'], ...Object.entries(Places.GROUPS).flatMap(([k, g]) => [k, g[1]]), '#5a7073'], font = layers.find(l => l.layout?.['text-font'])?.layout['text-font'];
  map.addSource('places', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'pdot', type: 'circle', source: 'places', minzoom: 14, filter: ['any', ['==', ['get', 'hit'], 1], ['>=', ['zoom'], ['step', ['get', 'c'], 17, 60, 16, 77, 15, 90, 14]]],
    paint: { 'circle-color': col, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 3, 18, 7], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'pname', type: 'symbol', source: 'places', minzoom: 14.5, filter: ['any', ['==', ['get', 'hit'], 1], ['>=', ['zoom'], ['step', ['get', 'c'], 17, 60, 16, 77, 15, 90, 14]]],
    layout: { 'text-field': ['get', 'n'], 'text-size': 13, 'text-anchor': 'top', 'text-offset': [0, .6], 'text-max-width': 9, 'symbol-sort-key': ['-', 0, ['get', 'c']], ...(font && { 'text-font': font }) },
    paint: { 'text-color': night ? '#eef6f5' : col, 'text-halo-color': night ? '#0d1d22' : '#fff', 'text-halo-width': 1.5 } });
  drawRoutes(); drawPlaces(); navLayers();
});
// عرض الطرق بالأمتار تقريباً عند التقريب، حتى تتناسب مع المباني والكباري
const metres = (m, far = 1) => ['interpolate', ['exponential', 2], ['zoom'], 6, .4 * far, 12, 1.6 * far, 15, Math.max(1.5, m / 2.15), 20, m / .067];
function roads(layers) {
  for (const l of layers) {
    if (l.type !== 'line' || l['source-layer'] !== 'transportation' || /path|rail/.test(l.id)) continue;
    const m = /link/.test(l.id) ? 5.5 : /motorway/.test(l.id) ? 11.5 : /trunk/.test(l.id) ? 10 : /secondary/.test(l.id) ? 8 : /service/.test(l.id) ? 4.2 : 6, cas = /casing/.test(l.id), far = /motorway|trunk/.test(l.id) && !/link/.test(l.id) ? 1.6 : 1;
    if (!/service|minor|street/.test(l.id) || cas) map.setPaintProperty(l.id, 'line-width', metres(m + (cas ? 1.4 : 0), cas ? far * 1.35 : far));
    else map.setPaintProperty(l.id, 'line-width', ['interpolate', ['exponential', 2], ['zoom'], 13.5, 0, 15, m / 2.15, 20, m / .067]);
    if (/^tunnel/.test(l.id)) { map.setPaintProperty(l.id, 'line-color', cas ? (night ? '#90a4aa' : '#4c575c') : (night ? '#22353b' : '#8d999e')); if (cas) map.setPaintProperty(l.id, 'line-dasharray', [.5, .35]); }
    if (/^bridge/.test(l.id)) { map.setPaintProperty(l.id, 'line-opacity', ['interpolate', ['linear'], ['zoom'], 14.6, 1, 15.2, cas ? 0 : .25]); map.setPaintProperty(l.id, 'line-color', ['interpolate', ['linear'], ['zoom'], 14.6, map.getPaintProperty(l.id, 'line-color'), 15.2, '#3a4246']); }
  }
  // خطوط المسارات على الطرق الكبيرة
  const big = ['all', ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false], ['!=', ['get', 'ramp'], 1], ['match', ['get', 'brunnel'], ['bridge', 'tunnel'], false, true]], end = layers.findLastIndex(l => l.type === 'line' && l['source-layer'] === 'transportation');
  if (map.getSource('openmaptiles')) for (const [i, o] of [-1.8, 1.8].entries()) map.addLayer({ id: 'lane' + i, type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 16.5, filter: big,
    paint: { 'line-color': '#fff', 'line-opacity': night ? .45 : .9, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 16, .3, 20, 4.5], 'line-offset': ['interpolate', ['exponential', 2], ['zoom'], 16, o / 1.07, 20, o / .067], 'line-dasharray': [12, 14] } }, layers[end + 1]?.id);
}
// ---------- الكباري والأنفاق ----------
let sKey = '', sAt = 0, fresh = false, base = [];
map.on('sourcedata', e => { if (e.sourceId === 'openmaptiles' && e.tile) fresh = true; });
function structures() {
  if (document.hidden || !map.getLayer('build') || !map.getSource('openmaptiles') || map.getZoom() < 14.5) return;
  const c = nav?.pos != null ? along(nav.r, nav.pos).p : map.getCenter().toArray(), key = [Math.round(c[0] * 300), Math.round(c[1] * 300), night].join();
  if (key !== sKey || (fresh && performance.now() - sAt > 1800)) { sKey = key; fresh = false; sAt = performance.now(); base = Structures.build(map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' }), c, night); Structures.layer.set('base', base); if (nav) profile(); else Structures.layer.set('route', []); }
  else if (nav && Math.abs(nav.pos - (nav.profAt ?? -1e9)) > 150) profile();
}
setInterval(structures, 500);
const STEP = 4;
function profile() { // أين يصعد مسارك كوبري وأين يدخل نفقاً، لمسافة 1.2 كم قدامك
  const n = nav, i0 = Math.max(0, Math.floor((n.pos - 120) / STEP)), i1 = Math.floor(Math.min(n.r.len, n.pos + 1200) / STEP), near = []; n.profAt = n.pos;
  for (let i = i0; i <= i1; i++) { if (n.prof.get(i)?.kind === 'cut' || n.prof.get(i)?.up) n.prof.delete(i); const q = along(n.r, i * STEP), x = Structures.at(q.p, q.h); if (x) n.prof.set(i, { p: q.p, ...x, h: x.kind === 'tunnel' ? -Structures.DEEP : x.h }); }
  for (let i = i0; i <= i1; i++) if (!n.prof.has(i)) { const a = n.prof.get(i - 1), b = [1, 2, 3, 4].map(k => n.prof.get(i + k)).find(Boolean); if (a && b && a.kind === b.kind) n.prof.set(i, { p: along(n.r, i * STEP).p, kind: a.kind, h: (a.h + b.h) / 2 }); } // سد الفجوات
  // احتياط: إذا لم نجد مطلعاً للكوبري في الخريطة نضيفه على مسارك حتى لا تقفز الكاميرا
  const up = Math.round(Structures.RAMP / STEP);
  for (let i = i0; i <= i1; i++) { const x = n.prof.get(i); if (x?.kind === 'bridge' && !x.up && x.h > 1.5) for (const e of [-1, 1]) if (!n.prof.get(i + e) && (i + e) * STEP > 0) for (let k = 1; k <= up; k++) {
    const m = i + e * k, was = n.prof.get(m); if (m < 0 || m * STEP > n.r.len || was) break; const u = 1 - k / up; n.prof.set(m, { p: along(n.r, m * STEP).p, kind: 'bridge', up: true, h: x.h * u * u * (3 - 2 * u) });
  } }
  const K = Math.round(Structures.RAMP / STEP); // النزول قبل النفق والطلوع بعده
  for (let i = i0; i <= i1; i++) if (n.prof.get(i)?.kind === 'tunnel') for (const e of [-1, 1]) if (!/tunnel|cut/.test(n.prof.get(i + e)?.kind || '')) for (let k = 1; k <= K; k++) {
    const m = i + e * k, was = n.prof.get(m); if (m < 0 || m * STEP > n.r.len || was?.kind === 'tunnel' || was?.kind === 'bridge') break;
    const u = 1 - k / K, h = -Structures.DEEP * u * u * (3 - 2 * u); if (!was || was.h > h) n.prof.set(m, { p: along(n.r, m * STEP).p, kind: 'cut', h });
  }
  for (let i = i0; i <= i1; i++) near.push(n.prof.get(i) || { kind: '', p: n.r.pts[0] });
  Structures.layer.set('route', Structures.route(near, night));
}
const roadHeight = n => { if (n.free) return 0; const f = n.pos / STEP, i = Math.floor(f), a = n.prof.get(i)?.h || 0, b = n.prof.get(i + 1)?.h || 0; return a + (b - a) * (f - i); };
function ahead(n) { // أقرب كوبري أو نفق على مسارك
  const i = Math.round(n.pos / STEP), now = n.prof.get(i); if (now && now.kind !== 'cut') return { ...now, d: 0 };
  for (let k = 1; k <= 125; k++) { const x = n.prof.get(i + k); if (x && x.kind !== 'cut') { let e = k; while (n.prof.get(i + e)?.kind === x.kind) e++; if ((e - k) * STEP >= 40) return { ...x, d: k * STEP, id: i + k }; k = e; } }
}
let hits = null, pn = 0, shownPlaces = [];
async function drawPlaces() { // أماكن الجزء الظاهر من الخريطة فقط
  if (!map.getSource('places')) return; const id = ++pn;
  let ps = hits || [];
  if (!hits && !nav && map.getZoom() >= 14) { const b = map.getBounds(), c = map.getCenter(), dx = Math.min(.06, b.getEast() - c.lng), dy = Math.min(.06, b.getNorth() - c.lat), w = [c.lng - dx * 1.3, c.lat - dy * 1.3, c.lng + dx * 1.3, c.lat + dy * 1.3];
    ps = (await Places.box(...w)).filter(p => p.p[0] > w[0] && p.p[0] < w[2] && p.p[1] > w[1] && p.p[1] < w[3]); }
  if (id !== pn || !map.getSource('places')) return; shownPlaces = nav ? [] : ps;
  map.getSource('places').setData(fc(shownPlaces.map((p, i) => ({ type: 'Feature', properties: { i, n: p.name, g: p.g, c: p.c, hit: hits ? 1 : 0 }, geometry: { type: 'Point', coordinates: p.p } }))));
}
map.on('moveend', () => { if (!nav && !hits) drawPlaces(); });
function navLayers() { // أثناء السواقة نخفف الخريطة: بدون محلات ولا أسماء ممرات
  const v = nav ? 'none' : 'visible';
  for (const id of ['pdot', 'pname', 'poi_r1', 'highway-name-path', 'road_one_way_arrow', 'road_one_way_arrow_opposite']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v);
}
setInterval(() => { if (isNight() !== night) { night = !night; document.documentElement.classList.toggle('night', night); map.setStyle(STYLE, { diff: false }); } }, 60000);

const layout = () => { const b = [$('sheet'), $('bar')].find(x => !x.hidden); document.documentElement.style.setProperty('--sheet', (b ? b.offsetHeight : 24) + 'px'); };
const ro = new ResizeObserver(layout); ro.observe($('sheet')); ro.observe($('bar'));

// ---------- الموقع ----------
let me = null, watch = null, follow = false, onFirst = [];
const meEl = el('div', 'me'); meEl.innerHTML = '<svg viewBox="0 0 24 24" stroke-width="1.6"><path d="M12 3l7 17-7-4-7 4z"/></svg>';
const meMark = new maplibregl.Marker({ element: meEl, rotationAlignment: 'map', pitchAlignment: 'map' });
const pin = new maplibregl.Marker({ color: '#d8412f' });
function locate() {
  return new Promise((ok, no) => {
    if (me) return ok(me);
    if (!window.isSecureContext || !navigator.geolocation) return no(new Error('الموقع يحتاج فتح التطبيق من رابط https.'));
    onFirst.push({ ok, no });
    if (watch == null) watch = navigator.geolocation.watchPosition(p => fix({ ts: p.timestamp, p: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, v: p.coords.speed, h: p.coords.heading }), e => {
      const m = e.code === 1 ? 'اسمح للتطبيق باستخدام موقعك من إعدادات المتصفح.' : 'لم نستطع تحديد موقعك. تأكد من تشغيل الـGPS.';
      if (e.code === 1) { navigator.geolocation.clearWatch(watch); watch = null; }
      if (onFirst.length) onFirst.splice(0).forEach(f => f.no(new Error(m))); else if (e.code === 1 || Date.now() - (lastFix?.at || 0) > 12000) toast(m);
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  });
}
let anim;
function moveMe(p, h) { // حركة ناعمة بين قراءات الـGPS
  const a = meMark.getLngLat()?.toArray() || p, t0 = performance.now(); cancelAnimationFrame(anim);
  meMark.setRotation(h ?? meMark.getRotation());
  const f = t => { const k = dist(a, p) > 300 ? 1 : Math.min(1, (t - t0) / 950); meMark.setLngLat([a[0] + (p[0] - a[0]) * k, a[1] + (p[1] - a[1]) * k]); if (k < 1) anim = requestAnimationFrame(f); };
  if (!meMark.getLngLat()) meMark.setLngLat(p).addTo(map); f(t0);
}
let lastFix = null;
let odd = 0;
function fix(g) {
  const now = Date.now();
  // آيفون يرسل أحياناً قراءة قديمة محفوظة: نتجاهلها حتى لا يرجع السهم لمكان سابق
  g.age = Math.max(0, Math.min(3, (now - (g.ts || now)) / 1000));
  if (lastFix && ((g.ts && now - g.ts > 6000) || (g.ts && lastFix.ts && g.ts <= lastFix.ts))) return;
  // قفزة مستحيلة (أسرع من 250 كم/س): لا نصدقها إلا إذا تكررت
  if (lastFix && now - lastFix.at < 15000 && dist(lastFix.p, g.p) > 70 * (now - lastFix.at) / 1000 + 40 + Math.min(g.acc, 60) && ++odd < 4) return;
  odd = 0; if (g.v != null && g.v < 0) g.v = null;
  if (g.v == null && lastFix) { const s = (now - lastFix.at) / 1000; g.v = s > .5 && s < 10 && g.acc < 30 ? dist(lastFix.p, g.p) / s : null; }
  if (g.h == null || Number.isNaN(g.h)) g.h = lastFix && dist(lastFix.p, g.p) > 4 ? bearing(lastFix.p, g.p) : lastFix?.h ?? null;
  g.at = now; lastFix = g; me = g;
  onFirst.splice(0).forEach(f => f.ok(g));
  if (nav) navFix(g); else { moveMe(g.p, g.h); if (follow) map.easeTo({ center: g.p, duration: 950, easing: t => t }); }
}
$('loc').onclick = async () => {
  try { const g = await locate(); follow = true; if (!nav) map.flyTo({ center: g.p, zoom: Math.max(15.5, map.getZoom()), duration: 1200 }); }
  catch (e) { toast(e.message); }
};
let back; // أثناء السواقة ترجع الكاميرا لك بعد 8 ثوان من آخر لمسة
for (const t of ['dragstart', 'rotatestart', 'pitchstart', 'zoomstart']) map.on(t, e => { if (e.originalEvent) { follow = false; clearTimeout(back); back = setTimeout(() => { if (nav) follow = true; }, 8000); } });
$('d3').onclick = () => { if (nav) { street = !street; store.set('street', street); $('d3').setAttribute('aria-pressed', street); follow = true; return; } const on = map.getPitch() < 20; $('d3').setAttribute('aria-pressed', on); map.easeTo({ pitch: on ? 60 : 0, bearing: on ? map.getBearing() : 0, zoom: on ? Math.max(16, map.getZoom()) : map.getZoom(), duration: 700 }); };

// ---------- البحث ----------
let photon = true, saved = store.get('saved', {}), recent = store.get('recent', []), qn = 0, qt;
const showRes = (rows, msg) => {
  $('res').hidden = false; $('res').scrollTop = 0; $('res').replaceChildren(...rows.map(p => {
    const b = el('button'); b.type = 'button'; b.append(el('b', '', p.label || p.name), el('small', '', [me && km(dist(me.p, p.p)), p.sub].filter(Boolean).join('، '))); b.onclick = () => choose(p); return b;
  })); if (msg) $('res').append(el('p', '', msg));
};
const quick = () => { const r = [saved.home && { ...saved.home, label: 'البيت', sub: saved.home.name }, saved.work && { ...saved.work, label: 'العمل', sub: saved.work.name }, ...recent].filter(Boolean); r.length ? showRes(r) : $('res').hidden = true; };
async function backup(s, o) { // بحث احتياطي، عند ضغط زر البحث فقط حسب شروط الخدمة
  const d = await json(`${NOMINATIM}search?format=jsonv2&limit=8&accept-language=ar&viewbox=${o[0] - 1},${o[1] + 1},${o[0] + 1},${o[1] - 1}&q=${encodeURIComponent(s)}`);
  return d.map(x => ({ name: x.name || x.display_name.split(',')[0], sub: x.display_name.split(', ').slice(1).join('، '), p: [+x.lon, +x.lat] })).sort((a, b) => dist(o, a.p) - dist(o, b.p));
}
async function search(submit) {
  const s = $('q').value.trim(), id = ++qn; $('clr').hidden = !s; if (!s) return quick();
  const c = s.match(/^(-?\d+(?:\.\d+)?)[,،\s]+(-?\d+(?:\.\d+)?)$/); // إحداثيات منسوخة
  if (c && Math.abs(c[1]) <= 90 && Math.abs(c[2]) <= 180) return showRes([{ name: 'موقع محدد', sub: s, p: [+c[2], +c[1]] }]);
  if (s.length < 2) return;
  const o = me?.p || map.getCenter().toArray();
  try {
    const mine = await Places.find(s, o, dist); if (id !== qn) return;
    if (mine.length) showRes(mine);
    let more = [];
    if (photon) try {
      const d = await json(`${PHOTON}?q=${encodeURIComponent(s)}&limit=6&lat=${o[1].toFixed(3)}&lon=${o[0].toFixed(3)}`, { signal: AbortSignal.timeout(4000) });
      more = d.features.map(f => { const a = f.properties; return { name: a.name || [a.street, a.housenumber].filter(Boolean).join(' ') || a.city || 'مكان', sub: [...new Set([a.name && a.street, a.district, a.city, a.country])].filter(Boolean).join('، '), p: f.geometry.coordinates }; });
    } catch { photon = false; }
    if (submit && !more.length) try { more = await backup(s, o); } catch (e) { if (!mine.length) throw e; }
    if (id !== qn) return;
    const rows = [...mine, ...more.filter(m => !mine.some(p => p.name === m.name && dist(p.p, m.p) < 150))];
    if (!rows.length && !submit) return showRes([], 'اضغط زر البحث للبحث في كل المدن.');
    showRes(rows, rows.length ? '' : 'لا توجد نتيجة. جرّب اسم الحي أو الشارع، أو اضغط مطولاً على المكان في الخريطة.');
  } catch { if (id === qn) showRes([], 'البحث لا يعمل الآن. تأكد من الإنترنت وحاول مرة ثانية.'); }
}
$('q').oninput = () => { clearTimeout(qt); $('clr').hidden = !$('q').value; qt = setTimeout(() => search(false), 450); };
$('q').onfocus = () => { if (!$('q').value) quick(); };
$('f').onsubmit = e => { e.preventDefault(); clearTimeout(qt); search(true); $('q').blur(); };
$('chips').append(...Places.CHIPS.map(k => { const b = el('button', '', Places.GROUPS[k][0]); b.style.setProperty('--c', Places.GROUPS[k][1]); b.onclick = () => nearby(k); return b; }));
async function nearby(k) { // أقرب الأماكن من نوع معين
  const c = map.getCenter().toArray(), o = me && dist(me.p, c) < 15000 ? me.p : c, id = ++qn;
  if (dest) closeSheet(); $('q').value = Places.GROUPS[k][0]; $('clr').hidden = false; showRes([], 'جارٍ البحث');
  const ps = await Places.near(k, o, dist); if (id !== qn) return;
  if (!ps.length) return showRes([], 'لا يوجد في هذه المنطقة. حرّك الخريطة لمدينة ثانية وجرّب.');
  hits = ps; drawPlaces(); showRes(ps); follow = false;
  const b = new maplibregl.LngLatBounds(o, o); ps.slice(0, 12).forEach(p => b.extend(p.p));
  map.fitBounds(b, { padding: { top: innerHeight * .55, bottom: 60, left: 40, right: 60 }, maxZoom: 16, duration: 900 });
}
$('clr').onclick = () => { hits = null; drawPlaces(); $('q').value = ''; $('clr').hidden = true; qn++; quick(); $('q').focus(); };

// ---------- الوجهة ----------
let dest = null, routes = [], pick = 0, req = 0;
function choose(p, from = '') {
  dest = { name: p.name, sub: p.sub, p: p.p }; routes = []; req++; drawRoutes(); follow = false;
  $('res').hidden = true; $('q').blur(); $('q').value = p.name; $('clr').hidden = false; clearTimeout(qt); qn++;
  pin.setLngLat(p.p).addTo(map);
  if (!from) { recent = [dest, ...recent.filter(r => dist(r.p, dest.p) > 30)].slice(0, 8); store.set('recent', recent); map.flyTo({ center: p.p, zoom: Math.max(14, map.getZoom()), duration: 1200 }); }
  placeSheet();
}
function closeSheet() { dest = null; routes = []; req++; drawRoutes(); pin.remove(); $('sheet').hidden = true; $('q').value = ''; $('clr').hidden = true; hits = null; drawPlaces(); layout(); }
const btn = (cls, t, fn) => { const b = el('button', cls, t); b.onclick = fn; return b; };
const sheet = (...kids) => { const x = btn('x', '×', closeSheet); x.setAttribute('aria-label', 'إغلاق'); $('sheet').replaceChildren(x, ...kids); $('sheet').hidden = false; layout(); };
const row = (...k) => { const r = el('div', 'row'); r.append(...k); return r; };
const keep = (k, t) => btn('alt', t, () => { saved[k] = dest; store.set('saved', saved); toast(k === 'home' ? 'حفظناه كعنوان البيت' : 'حفظناه كعنوان العمل'); });
const google = () => { const a = el('a', 'alt', 'Google Maps'); a.href = `https://www.google.com/maps/dir/?api=1&destination=${dest.p[1]},${dest.p[0]}&travelmode=driving`; a.target = '_blank'; a.rel = 'noopener'; return a; };
function placeSheet() {
  sheet(el('h2', '', dest.name), el('p', 'dim', dest.sub || ''), row(btn('go', 'الاتجاهات', plan)), row(keep('home', 'حفظ كبيت'), keep('work', 'حفظ كعمل'), google()));
}
async function drop(e) { // ضغطة مطولة أو زر أيمن
  if (nav) return; const p = e.lngLat.toArray(); navigator.vibrate?.(20);
  choose({ name: 'موقع محدد', sub: p[1].toFixed(5) + ', ' + p[0].toFixed(5), p }, 'map'); const d = dest;
  try { const r = await json(`${NOMINATIM}reverse?format=jsonv2&lat=${p[1]}&lon=${p[0]}&accept-language=ar`); if (dest === d && r.display_name && !routes.length) { d.name = r.name || r.address?.road || 'موقع محدد'; d.sub = r.display_name; $('q').value = d.name; placeSheet(); } } catch {}
}
let hold; map.on('contextmenu', drop);
map.on('touchstart', e => { clearTimeout(hold); if (e.originalEvent.touches.length === 1) hold = setTimeout(() => drop(e), 600); });
for (const t of ['touchend', 'touchmove', 'touchcancel', 'movestart']) map.on(t, () => clearTimeout(hold));
map.on('click', e => {
  if (nav) return; $('res').hidden = true; $('q').blur(); if (!map.getLayer('pdot')) return;
  const { x, y } = e.point, f = map.queryRenderedFeatures([[x - 12, y - 12], [x + 12, y + 12]], { layers: ['pdot', 'pname'] })[0], p = f && shownPlaces[f.properties.i];
  if (p) choose(p);
});

// ---------- المسار ----------
function build(r) { // يحوّل رد الخدمة إلى نقاط ومناورات بمسافاتها
  const pts = [], steps = [];
  for (const s of r.legs.flatMap(l => l.steps)) {
    const g = decode(s.geometry), at = Math.max(0, pts.length - 1);
    for (const p of g) if (!pts.length || dist(pts[pts.length - 1], p) > .05) pts.push(p);
    steps.push({ i: at, type: s.maneuver.type, mod: s.maneuver.modifier || '', exit: s.maneuver.exit, name: s.name || s.ref || '', to: s.destinations || '', time: s.duration, len: s.distance, lanes: s.intersections?.[0]?.lanes || [] });
  }
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  steps.forEach(s => s.at = cum[Math.min(s.i, cum.length - 1)]); steps[steps.length - 1].at = cum[cum.length - 1];
  const big = steps.filter(s => s.name).sort((a, b) => b.len - a.len)[0];
  return { pts, cum, steps, len: cum[cum.length - 1], time: r.duration, via: big ? 'عبر ' + big.name : '' };
}
async function fetchRoutes(a, b, h) {
  const xy = p => p[0].toFixed(6) + ',' + p[1].toFixed(6);
  const brg = h != null ? `&bearings=${Math.round(h) % 360},60;` : '';
  const ask = async x => { const d = await json(`${OSRM}${xy(a)};${xy(b)}?steps=true&alternatives=true&overview=false&geometries=polyline6${x}`); if (d.code !== 'Ok') throw new Error(d.code); return d.routes.map(build); };
  try { return await ask(brg); } catch (e) {
    if (brg) try { return await ask(''); } catch {}
    const q = { locations: [a, b].map(p => ({ lon: p[0], lat: p[1] })), costing: 'auto', format: 'osrm', shape_format: 'polyline6' };
    const d = await json(VALHALLA + '?json=' + encodeURIComponent(JSON.stringify(q))); return d.routes.map(build);
  }
}
function drawRoutes() {
  if (!map.getSource('route')) return;
  map.getSource('route').setData(fc(routes[pick] ? [line(routes[pick].pts)] : []));
  map.getSource('other').setData(fc(nav ? [] : routes.filter((_, i) => i !== pick).map(r => line(r.pts))));
}
async function plan() {
  const id = ++req, d = dest;
  sheet(el('h2', '', dest.name), el('p', 'dim', me ? 'جارٍ حساب أفضل طريق' : 'جارٍ تحديد موقعك'));
  try {
    const g = await locate(); if (id !== req) return;
    let r; try { r = await fetchRoutes(g.p, d.p); } catch { throw new Error('لم نجد طريقاً بالسيارة لهذا المكان، أو أن الخدمة مشغولة. حاول مرة ثانية.'); }
    if (id !== req) return; routes = r; pick = 0; routeSheet(); fit();
  } catch (e) { if (id === req) { placeSheet(); toast(e.message, 6000); } }
}
function fit() {
  const b = new maplibregl.LngLatBounds(); routes.forEach(r => r.pts.forEach(p => b.extend(p)));
  map.fitBounds(b, { padding: { top: 100, bottom: Math.min(innerHeight * .55, $('sheet').offsetHeight + 40), left: 50, right: 50 }, pitch: 0, bearing: 0, duration: 1000 });
}
function routeSheet() {
  drawRoutes();
  sheet(el('h2', '', 'إلى ' + dest.name), ...routes.map((r, i) => { const b = btn('rt', '', () => { pick = i; routeSheet(); }), l = el('span'); l.append(el('b', '', mins(r.time)), el('div', 'dim', r.via)); b.append(l, el('span', '', km(r.len))); b.setAttribute('aria-pressed', i === pick); return b; }),
    row(btn('go', 'ابدأ', () => begin(false)), btn('alt', 'معاينة', () => begin(true)), google()), el('p', 'dim', 'الوقت تقديري ولا يشمل الزحام.'));
}

// ---------- التوجيه ----------
const SIDE = { right: 'يميناً', left: 'يساراً', 'slight right': 'يميناً قليلاً', 'slight left': 'يساراً قليلاً', 'sharp right': 'يميناً بقوة', 'sharp left': 'يساراً بقوة' };
const NTH = ['', 'الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن'];
function say(s) {
  const { type: t, mod: m } = s, on = s.name ? ' إلى ' + s.name : '', lane = m.includes('right') ? 'اليمين' : m.includes('left') ? 'اليسار' : 'الوسط';
  if (t === 'arrive') return 'الوصول إلى وجهتك' + (m === 'right' ? ' على اليمين' : m === 'left' ? ' على اليسار' : '');
  if (t === 'depart') return 'انطلق' + (s.name ? ' على ' + s.name : '');
  if (/roundabout|rotary/.test(t)) return 'في الدوار خذ المخرج ' + (NTH[s.exit] || s.exit || 'المناسب') + on;
  if (m === 'uturn') return 'استدر للخلف' + on;
  if (t === 'merge') return 'اندمج مع الطريق' + on;
  if (t === 'on ramp') return 'ادخل الطريق من ' + lane + on;
  if (t === 'off ramp') return 'خذ المخرج من ' + lane + (s.to ? ' باتجاه ' + s.to : on);
  if (t === 'fork') return 'عند التفرع الزم ' + lane + on;
  return (SIDE[m] ? 'انعطف ' + SIDE[m] : 'استمر مستقيماً') + on;
}
const real = s => !['depart', 'new name', 'notification', 'exit roundabout', 'exit rotary'].includes(s.type) && !(s.type === 'continue' && s.mod === 'straight');
const ARROW = s => s.type === 'arrive' ? 'M12 21s-7-6.5-7-11a7 7 0 0114 0c0 4.500-7 11-7 11zM12 8v4' : /roundabout|rotary/.test(s.type) ? 'M12 21v-5M12 16a4 4 0 114-4h5M18 9l3 3-3 3' : s.mod === 'uturn' ? 'M17 20V9a5 5 0 00-10 0v8M3.500 13.500L7 17l3.500-3.500'
  : /slight right/.test(s.mod) || (s.type === 'fork' && /right/.test(s.mod)) ? 'M8 21v-7l9-9M10 5h7v7' : /slight left/.test(s.mod) || (s.type === 'fork' && /left/.test(s.mod)) ? 'M16 21v-7L7 5M14 5H7v7'
  : /right/.test(s.mod) ? 'M7 21v-9a3 3 0 013-3h9M15 5l4 4-4 4' : /left/.test(s.mod) ? 'M17 21v-9a3 3 0 00-3-3H5M9 5L5 9l4 4' : 'M12 21V4M6 10l6-6 6 6';
let nav = null, voice = store.get('voice', true), lock = null;
function speak(t, wait) {
  if (!voice || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(t), v = speechSynthesis.getVoices().find(v => v.lang.startsWith('ar'));
  u.lang = v?.lang || 'ar-SA'; if (v) u.voice = v; if (!wait) speechSynthesis.cancel(); speechSynthesis.speak(u);
}
const spoken = m => m >= 950 ? (Math.round(m / 100) / 10) + ' كيلومتر' : Math.max(50, Math.round(m / 50) * 50) + ' متر';
async function awake() { try { if (nav && !document.hidden) lock = await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', awake);
function begin(sim) {
  const r = routes[pick]; nav = { r, s: 0, off: 0, said: {}, prof: new Map(), h: 0, vel: 0, lag: 0, sim, t: 0, v: 0, at: performance.now() }; hits = null; follow = true; req++; drawRoutes(); drawPlaces(); navLayers(); startMotion();
  meMark.setPitchAlignment('viewport'); meEl.classList.add('big'); $('sheet').hidden = $('find').hidden = true; for (const i of ['turn', 'bar', 'spd', 'mute']) $(i).hidden = false; $('d3').setAttribute('aria-pressed', street);
  layout(); awake(); speak(sim ? 'معاينة الطريق' : say(r.steps[0]));
  if (sim) { nav.timer = setInterval(() => { const n = nav; n.t = Math.min(n.r.len, n.t + 16); const q = along(n.r, n.t); navFix({ p: q.p, acc: 5, v: 16, h: q.h }); }, 1000); navFix({ p: r.pts[0], acc: 5, v: 0, h: null }); }
  else navFix(me);
}
function stop(msg) {
  if (!nav) return; if (!nav.sim) store.set('trip', null); clearInterval(nav.timer); const sim = nav.sim; meMark.setPitchAlignment('map'); meEl.classList.remove('big'); nav = null; cancelAnimationFrame(raf); sKey = ''; document.body.classList.remove('tun'); $('road').hidden = true; meMark.setOffset([0, 0]); map.jumpTo({ elevation: 0 }); navLayers(); drawPlaces(); lock?.release?.().catch(() => {}); lock = null; follow = false;
  for (const i of ['turn', 'bar', 'spd', 'mute']) $(i).hidden = true; $('find').hidden = false;
  map.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 700 }); $('d3').setAttribute('aria-pressed', false);
  if (sim) { if (me) moveMe(me.p, me.h); else meMark.remove(); routeSheet(); fit(); } else closeSheet();
  if (msg) toast(msg, 7000); else window.speechSynthesis?.cancel();
}
$('end').onclick = () => stop();
$('mute').onclick = () => { voice = !voice; store.set('voice', voice); setMute(); if (!voice) window.speechSynthesis?.cancel(); };
const setMute = () => { $('mute').setAttribute('aria-pressed', voice); $('wave').setAttribute('d', voice ? 'M16.5 8.5a5 5 0 010 7M19 6a9 9 0 010 12' : 'M17 9.500l5 5M22 9.500l-5 5'); }; setMute();
function along(r, s) {
  let lo = 1, hi = r.pts.length - 1; while (lo < hi) { const m = lo + hi >> 1; r.cum[m] > s ? hi = m : lo = m + 1; }
  const a = r.pts[lo - 1], b = r.pts[lo], k = Math.max(0, Math.min(1, (s - r.cum[lo - 1]) / (r.cum[lo] - r.cum[lo - 1] || 1)));
  return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], h: bearing(a, b) };
}
const apart = (a, b) => Math.abs((a - b + 540) % 360 - 180);
function snap(r, p, near, h) { // أقرب نقطة على المسار، قرب آخر تقدّم أولاً
  const cx = Math.cos(p[1] * R) * M, scan = (lo, hi) => {
    let best = { d: Infinity, s: 0 };
    for (let i = 1; i < r.pts.length; i++) {
      if (r.cum[i] < lo || r.cum[i - 1] > hi) continue;
      const ax = (r.pts[i - 1][0] - p[0]) * cx, ay = (r.pts[i - 1][1] - p[1]) * M, dx = (r.pts[i][0] - p[0]) * cx - ax, dy = (r.pts[i][1] - p[1]) * M - ay;
      const k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + k * dx, ay + k * dy);
      if (h != null && d < 60 && apart(h, bearing(r.pts[i - 1], r.pts[i])) > 100) continue; // عكس اتجاه سيرك
      if (d < best.d) best = { d, s: r.cum[i - 1] + k * (r.cum[i] - r.cum[i - 1]) };
    } return best;
  };
  const n = scan(near - 80, near + 1200); return n.d < 45 ? n : (g => g.d < 25 ? g : n)(scan(0, Infinity));
}
let street = store.get('street', true), raf = 0;
const zoomFor = v => (v > 27 ? 16.9 : v > 18 ? 17.4 : v > 9 ? 17.9 : 18.3) - (street ? 0 : 1.4);
const turnTo = (a, b, k) => a + ((b - a + 540) % 360 - 180) * k;
// الحركة: الـGPS يعطي قراءة كل ثانية، وبينها نحسب مكانك من سرعتك ونرسم كل إطار،
// ونصحّح الفرق بالتدريج حتى لا يقفز السهم.
function startMotion() {
  cancelAnimationFrame(raf); const n = nav; let t0 = 0, slow = 0, count = 0, level = 0, w = null;
  const step = t => {
    if (nav !== n) return; raf = requestAnimationFrame(step);
    const raw = t - t0, dt = Math.min(.1, raw / 1000); t0 = t; if (raw > 1000 || raw <= 0) return; // عودة من الخلفية
    // إذا الجهاز بطيء نخفض دقة الرسم بدل التهنيج
    slow += raw; if (++count === 90) { if (slow / count > 45 && level < 2) map.setPixelRatio([1.4, 1][level++]); slow = count = 0; }
    let p, h;
    if (n.free) { const f = n.free, go = Math.min(3, (t - n.at) / 1000 + n.lag) * n.v; h = f.h ?? w?.h ?? 0; p = [f.p[0] + Math.sin(h * R) * go / (M * Math.cos(f.p[1] * R)), f.p[1] + Math.cos(h * R) * go / M]; n.pos = null; }
    else {
      // سرعة السهم قريبة دائماً من سرعتك: الفرق يُصحح بزيادة أو نقص بسيط، بدون توقف ولا قفز
      const el = (t - n.at) / 1000, goal = Math.min(n.r.len, n.s + n.v * (n.lag + Math.min(6, el)));
      if (n.pos == null || Math.abs(goal - n.pos) > 200) { n.pos = goal; n.vel = n.v; }
      const gap = goal - n.pos, want = Math.max(0, (el > 8 ? 0 : n.v) + Math.max(-.3 * n.v - .3, Math.min(.35 * n.v + 1.5, gap * .45)));
      n.vel += Math.max(-7 * dt, Math.min(5 * dt, want - n.vel)); if (!n.v && Math.abs(gap) < 3) n.vel = Math.max(0, n.vel - 8 * dt);
      n.pos = Math.min(n.r.len, n.pos + n.vel * dt);
      p = along(n.r, n.pos).p; const a = along(n.r, Math.max(0, n.pos - 5)).p, b = along(n.r, Math.min(n.r.len, n.pos + 5 + n.v * .7)).p; h = dist(a, b) > 1 ? bearing(a, b) : along(n.r, n.pos).h;
    }
    const here = n.free ? null : n.prof.get(Math.round(n.pos / STEP)), tun = here?.kind === 'tunnel';
    if (tun !== n.tun) { n.tun = tun; document.body.classList.toggle('tun', tun); for (const id of ['building-3d', 'b3']) if (map.getLayer(id)) map.setPaintProperty(id, 'fill-extrusion-opacity', tun ? .15 : .92); }
    const z = tun && street ? 19.3 : zoomFor(n.v), pt = street ? (tun ? 74 : 62) : 0, top = innerHeight * (street ? .42 : .3);
    if (!w || dist(w.p, p) > 300) w = { p, h, z, pt, top, m: h };
    const k = 1 - Math.exp(-dt * 3.2), old = [w.p[0], w.p[1], w.h, w.z, w.pt, n.h].join();
    n.h += (roadHeight(n) - n.h) * (1 - Math.exp(-dt * 6)); if (Math.abs(n.h) < .02) n.h = 0;
    w.p = n.free ? [w.p[0] + (p[0] - w.p[0]) * k, w.p[1] + (p[1] - w.p[1]) * k] : p;
    w.h = turnTo(w.h, h, k); w.m = turnTo(w.m, h, 1 - Math.exp(-dt * 7)); w.pt += (pt - w.pt) * k; w.top += (top - w.top) * k; w.z += (z - w.z) * (1 - Math.exp(-dt * 1.1));
    if (Math.abs(w.z - z) < .002) w.z = z; if (Math.abs((w.h - h + 540) % 360 - 180) < .05) w.h = h;
    if (old === [w.p[0], w.p[1], w.h, w.z, w.pt, n.h].join() && follow === w.f) return; w.f = follow;
    // السهم مرسوم على مستوى الأرض، فنرفعه على الشاشة بقدر ارتفاع الكوبري
    meMark.setOffset([0, -n.h * Math.sin(map.getPitch() * R) * 512 * 2 ** map.getZoom() / (40075017 * Math.cos(w.p[1] * R))]).setLngLat(w.p).setRotation(w.m);
    if (follow) map.jumpTo({ center: w.p, bearing: w.h, zoom: w.z, pitch: w.pt, elevation: n.h, padding: { top: w.top, bottom: 0, left: 0, right: 0 } });
  };
  cancelAnimationFrame(anim); map.stop(); if (!meMark.getLngLat()) meMark.setLngLat(n.r.pts[0]).addTo(map); raf = requestAnimationFrame(step);
}
function lanes(ls) { // المسارات المناسبة للمنعطف القادم مضاءة
  const show = ls.length > 1 && ls.some(l => l.valid) && ls.some(l => !l.valid);
  const key = show ? JSON.stringify(ls) : ''; if ($('lanes').dataset.k === key) return; $('lanes').dataset.k = key; $('lanes').hidden = !show;
  $('lanes').replaceChildren(...(show ? ls : []).map(l => {
    const i = el('i', l.valid ? 'ok' : ''), mod = l.valid && l.valid_indication || l.indications.find(x => x !== 'none') || 'straight';
    i.innerHTML = '<svg viewBox="0 0 24 24"><path/></svg>'; i.querySelector('path').setAttribute('d', ARROW({ type: 'turn', mod })); return i;
  }));
}
setInterval(() => { // داخل النفق يضيع الـGPS: نكمل بآخر سرعة حتى يرجع
  const n = nav; if (!n || n.sim || !n.tun || n.v < 2 || performance.now() - n.at < 2200 || Date.now() - (lastFix?.at || 0) > 120000) return;
  const q = along(n.r, n.pos); navFix({ p: q.p, h: q.h, v: n.v, acc: 5, dr: true });
}, 1000);
function navFix(g) {
  const n = nav, r = n.r; if (n.tun && g.acc > 35) return; if (g.acc > 120) return toast('إشارة الـGPS ضعيفة');
  const v = g.v ?? n.v, hd = v > 4 ? g.h : null, q = snap(r, g.p, n.s, hd), lim = Math.max(45, Math.min(g.acc * 1.5, 90));
  $('spd').firstChild.textContent = Math.round(v * 3.6);
  n.v = v < .8 ? 0 : n.v ? n.v + (v - n.v) * .6 : v;
  if (q.d > lim) { // قراءة واحدة بعيدة لا تكفي: نكمل على المسار حتى تتأكد
    if (++n.off < 2 && n.pos != null) return;
    n.at = performance.now(); n.lag = g.age || 0; n.free = { p: g.p, h: g.h }; if (n.off >= 3) reroute(g); return;
  }
  // رجوع كبير على المسار يحتاج ثلاث قراءات متتالية
  if (q.s < n.s - 40 && (n.rev = (n.rev || 0) + 1) < 3) return; n.rev = 0;
  n.at = performance.now(); n.lag = g.age || 0; n.off = 0; n.s = q.s; n.free = null; if (n.seen !== r) { n.seen = r; n.first = q.s; } if (q.s > (n.first || 0) + 150) n.tries = 0;
  if (!n.sim && Date.now() - (n.kept || 0) > 4000) { n.kept = Date.now(); store.set('trip', { dest, at: n.kept }); }
  const left = r.len - q.s;
  const k = r.steps.findIndex((s, i) => i && s.at > q.s + 3 && real(s)), s = r.steps[k < 0 ? r.steps.length - 1 : k], d = Math.max(0, s.at - q.s);
  $('td').textContent = km(d); $('tt').textContent = say(s); $('arrow').setAttribute('d', ARROW(s)); lanes(d < 1200 ? s.lanes : []);
  // الوقت الباقي: مجموع المراحل القادمة وجزء من الحالية
  let time = 0; r.steps.forEach((x, i) => { const e = r.steps[i + 1]?.at ?? r.len; if (e > q.s && e > x.at) time += x.time * (e - Math.max(q.s, x.at)) / (e - x.at); });
  $('eta').textContent = 'الوصول ' + new Date(Date.now() + time * 1000).toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' }); $('left').textContent = mins(time) + '، ' + km(left);
  if (left < 25) { speak('وصلت إلى وجهتك'); return stop('وصلت إلى ' + dest.name); }
  const x = n.pos != null && ahead(n); $('road').hidden = !x;
  if (x) {
    const b = x.kind === 'bridge'; $('road').textContent = x.d ? (b ? 'كوبري' : 'نفق') + ' بعد ' + km(x.d) : b ? 'أنت على الكوبري' : 'أنت داخل النفق';
    if (x.d && x.d < Math.max(120, (g.v || 0) * 12) && !n.said['x' + x.kind + Math.round(x.id / 12)]) { for (const e of [-1, 0, 1]) n.said['x' + x.kind + (Math.round(x.id / 12) + e)] = 1; speak(b ? 'اطلع الكوبري' : 'ادخل النفق', true); }
  }
  // تنبيه بعيد ثم قريب ثم عند المنعطف، حسب السرعة
  const sp = Math.max(v, 6), id = s.at, was = n.said[id] || 0, lv = d < Math.max(35, sp * 4) ? 3 : d < Math.max(200, sp * 15) ? 2 : d < sp * 45 && d > 600 ? 1 : 0;
  if (lv > was) { n.said[id] = lv; speak(lv === 3 ? say(s) : `بعد ${spoken(d)}، ${say(s)}`); }
}
async function reroute(g) {
  const n = nav; if (n.sim || n.busy || Date.now() - (n.last || 0) < Math.min(40000, 8000 * 1.6 ** (n.tries || 0))) return; n.tries = (n.tries || 0) + 1; n.busy = true; n.last = Date.now();
  $('td').textContent = 'إعادة حساب الطريق'; $('tt').textContent = ''; lanes([]);
  try { const mv = n.v > 3 && g.h != null, go = mv ? n.v * 2 : 0; // نبدأ الطريق الجديد من مكانك بعد ثانيتين، وقت الحساب
    const r = await fetchRoutes([g.p[0] + Math.sin(g.h * R) * go / (M * Math.cos(g.p[1] * R)), g.p[1] + Math.cos(g.h * R) * go / M].map((x, i) => mv ? x : g.p[i]), dest.p, mv ? g.h : null); if (nav !== n) return; routes = r; pick = 0; n.r = r[0]; n.s = 0; n.pos = null; n.prof = new Map(); n.profAt = null; n.off = 0; n.said = {}; drawRoutes(); n.rev = 0; speak('تم تعديل الطريق'); if (snap(n.r, me.p, 0, n.v > 4 ? me.h : null).d < 45) navFix({ ...me, age: Math.min(3, (Date.now() - me.at) / 1000 + (me.age || 0)) }); }
  catch { if (nav === n) toast('تعذّر تعديل الطريق. سنحاول مرة ثانية.'); } finally { n.busy = false; }
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.permissions?.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') locate().then(g => { if (!dest) map.jumpTo({ center: g.p, zoom: 15 }); }).catch(() => {}); }).catch(() => {});
// إذا أغلق آيفون الصفحة أو أعاد تحميلها أثناء السواقة، نكمل نفس المشوار تلقائياً
const trip = store.get('trip', null);
if (trip?.dest && Date.now() - trip.at < 15 * 60000) {
  choose(trip.dest, 'trip'); toast('نكمل طريقك إلى ' + trip.dest.name);
  plan().then(() => { if (routes.length && !nav) begin(false); });
}
}
