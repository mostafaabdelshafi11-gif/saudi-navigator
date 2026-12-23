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
const map = new maplibregl.Map({ container: 'map', style: STYLE, center: last.c, zoom: last.z, maxPitch: 80, attributionControl: false });
map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'المسارات: OSRM، البحث: Photon' }), 'bottom-right');
window.map = map;
setTimeout(() => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'), 6000);
let mapErr = false;
map.on('error', e => { if (!mapErr && !map.isStyleLoaded()) { mapErr = true; toast('تعذّر تحميل الخريطة. تأكد من الإنترنت.'); } });
map.on('moveend', () => store.set('view', { c: map.getCenter().toArray(), z: map.getZoom() }));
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
    map.setLayoutProperty(l.id, 'text-pitch-alignment', 'viewport'); map.setLayoutProperty(l.id, 'symbol-spacing', /shield/.test(l.id) ? 900 : 350);
  }
  if (map.getLayer('building-3d')) map.setPaintProperty('building-3d', 'fill-extrusion-opacity', .92);
  // المسار فوق كل الطرق والجسور، وتحت المباني والأسماء
  const lastRoad = layers.findLastIndex(l => l.type === 'line' && l['source-layer'] === 'transportation');
  const label = layers[lastRoad + 1]?.id;
  if (map.getStyle().sources.openmaptiles?.type === 'vector' && !layers.some(l => l.type === 'fill-extrusion'))
    map.addLayer({ id: 'b3', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 15,
      paint: { 'fill-extrusion-color': night ? '#25454b' : '#d9d5cc', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': .8 } }, label);
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  for (const id of ['other', 'route']) map.addSource(id, { type: 'geojson', data: fc([]) });
  const wd = (a, b) => ['interpolate', ['linear'], ['zoom'], 8, a, 18, b];
  map.addLayer({ id: 'other', type: 'line', source: 'other', layout: round, paint: { 'line-color': '#8aa0b4', 'line-width': wd(4, 13) } }, label);
  map.addLayer({ id: 'casing', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#0b3fa8', 'line-width': wd(7, 20) } }, label);
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#2f7bff', 'line-width': wd(5, 14) } }, label);
  if (map.getStyle().sources.openmaptiles?.type === 'vector') { // أرقام المخارج على الطرق السريعة
    const font = layers.find(l => l.layout?.['text-font'])?.layout['text-font'];
    map.addLayer({ id: 'exits', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', minzoom: 13, filter: ['all', ['==', ['get', 'subclass'], 'junction'], ['has', 'ref']],
      layout: { 'text-field': ['concat', 'مخرج ', ['get', 'ref']], 'text-size': 15, ...(font && { 'text-font': font }) }, paint: { 'text-color': '#fff', 'text-halo-color': '#0a6b3d', 'text-halo-width': 4 } });
  }
  map.setSky(night ? { 'sky-color': '#071a2c', 'horizon-color': '#1d3b4a', 'fog-color': '#142c33', 'sky-horizon-blend': .6, 'horizon-fog-blend': .6, 'fog-ground-blend': .75 }
    : { 'sky-color': '#5fb0e8', 'horizon-color': '#e6f1f5', 'fog-color': '#eeeade', 'sky-horizon-blend': .6, 'horizon-fog-blend': .6, 'fog-ground-blend': .75 });
  drawRoutes();
});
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
    if (watch == null) watch = navigator.geolocation.watchPosition(p => fix({ p: [p.coords.longitude, p.coords.latitude], acc: p.coords.accuracy, v: p.coords.speed, h: p.coords.heading }), e => {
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
function fix(g) {
  const now = Date.now();
  if (g.v == null && lastFix) { const s = (now - lastFix.at) / 1000; g.v = s > .5 && s < 10 && g.acc < 30 ? dist(lastFix.p, g.p) / s : null; }
  if (g.h == null || Number.isNaN(g.h)) g.h = lastFix && dist(lastFix.p, g.p) > 4 ? bearing(lastFix.p, g.p) : lastFix?.h ?? null;
  g.at = now; lastFix = g; me = g;
  onFirst.splice(0).forEach(f => f.ok(g));
  if (nav) navFix(g); else { moveMe(g.p, g.h); if (follow) map.easeTo({ center: g.p, duration: 900 }); }
}
$('loc').onclick = async () => {
  try { const g = await locate(); follow = true; if (nav) navCam(0); else map.flyTo({ center: g.p, zoom: Math.max(15.5, map.getZoom()), duration: 1200 }); }
  catch (e) { toast(e.message); }
};
for (const t of ['dragstart', 'rotatestart', 'pitchstart']) map.on(t, e => { if (e.originalEvent) follow = false; });
$('d3').onclick = () => { if (nav) { street = !street; store.set('street', street); $('d3').setAttribute('aria-pressed', street); follow = true; return navCam(600); } const on = map.getPitch() < 20; $('d3').setAttribute('aria-pressed', on); map.easeTo({ pitch: on ? 60 : 0, bearing: on ? map.getBearing() : 0, zoom: on ? Math.max(16, map.getZoom()) : map.getZoom(), duration: 700 }); };

// ---------- البحث ----------
let saved = store.get('saved', {}), recent = store.get('recent', []), qn = 0, qt;
const showRes = (rows, msg) => {
  $('res').hidden = false; $('res').replaceChildren(...rows.map(p => {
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
    let rows = [];
    try {
    const d = await json(`${PHOTON}?q=${encodeURIComponent(s)}&limit=8&lat=${o[1].toFixed(3)}&lon=${o[0].toFixed(3)}`, { signal: AbortSignal.timeout(5000) });
    rows = d.features.map(f => { const a = f.properties; return { name: a.name || [a.street, a.housenumber].filter(Boolean).join(' ') || a.city || 'مكان', sub: [...new Set([a.name && a.street, a.district, a.city, a.country])].filter(Boolean).join('، '), p: f.geometry.coordinates }; });
    } catch { if (!submit) { if (id === qn) showRes([], 'اضغط زر البحث لعرض النتائج.'); return; } }
    if (submit && !rows.length) rows = await backup(s, o);
    if (id !== qn) return;
    showRes(rows, rows.length ? '' : 'لا توجد نتيجة. جرّب اسم الحي أو الشارع، أو اضغط مطولاً على المكان في الخريطة.');
  } catch { if (id === qn) showRes([], 'البحث لا يعمل الآن. تأكد من الإنترنت وحاول مرة ثانية.'); }
}
$('q').oninput = () => { clearTimeout(qt); $('clr').hidden = !$('q').value; qt = setTimeout(() => search(false), 450); };
$('q').onfocus = () => { if (!$('q').value) quick(); };
$('f').onsubmit = e => { e.preventDefault(); clearTimeout(qt); search(true); $('q').blur(); };
$('clr').onclick = () => { $('q').value = ''; $('clr').hidden = true; qn++; quick(); $('q').focus(); };

// ---------- الوجهة ----------
let dest = null, routes = [], pick = 0, req = 0;
function choose(p, from = '') {
  dest = { name: p.name, sub: p.sub, p: p.p }; routes = []; req++; drawRoutes(); follow = false;
  $('res').hidden = true; $('q').blur(); $('q').value = p.name; $('clr').hidden = false; clearTimeout(qt); qn++;
  pin.setLngLat(p.p).addTo(map);
  if (!from) { recent = [dest, ...recent.filter(r => dist(r.p, dest.p) > 30)].slice(0, 8); store.set('recent', recent); map.flyTo({ center: p.p, zoom: Math.max(14, map.getZoom()), duration: 1200 }); }
  placeSheet();
}
function closeSheet() { dest = null; routes = []; req++; drawRoutes(); pin.remove(); $('sheet').hidden = true; $('q').value = ''; $('clr').hidden = true; layout(); }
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
map.on('click', () => { if (!nav) { $('res').hidden = true; $('q').blur(); } });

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
function speak(t) {
  if (!voice || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(t), v = speechSynthesis.getVoices().find(v => v.lang.startsWith('ar'));
  u.lang = v?.lang || 'ar-SA'; if (v) u.voice = v; speechSynthesis.cancel(); speechSynthesis.speak(u);
}
const spoken = m => m >= 950 ? (Math.round(m / 100) / 10) + ' كيلومتر' : Math.max(50, Math.round(m / 50) * 50) + ' متر';
async function awake() { try { if (nav && !document.hidden) lock = await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', awake);
function begin(sim) {
  const r = routes[pick]; nav = { r, s: 0, off: 0, said: {}, sim, t: 0 }; follow = true; req++; drawRoutes();
  meMark.setPitchAlignment('viewport'); meEl.classList.add('big'); $('sheet').hidden = $('find').hidden = true; for (const i of ['turn', 'bar', 'spd', 'mute']) $(i).hidden = false; $('d3').setAttribute('aria-pressed', street);
  layout(); awake(); speak(sim ? 'معاينة الطريق' : say(r.steps[0]));
  if (sim) { nav.timer = setInterval(() => { const n = nav; n.t = Math.min(n.r.len, n.t + 16); const q = along(n.r, n.t); navFix({ p: q.p, acc: 5, v: 16, h: q.h }); }, 1000); navFix({ p: r.pts[0], acc: 5, v: 0, h: null }); }
  else navFix(me);
}
function stop(msg) {
  if (!nav) return; clearInterval(nav.timer); const sim = nav.sim; meMark.setPitchAlignment('map'); meEl.classList.remove('big'); nav = null; lock?.release?.().catch(() => {}); lock = null; follow = false;
  for (const i of ['turn', 'bar', 'spd', 'mute']) $(i).hidden = true; $('find').hidden = false;
  map.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 700 }); $('d3').setAttribute('aria-pressed', false);
  if (sim) { if (me) moveMe(me.p, me.h); else meMark.remove(); routeSheet(); fit(); } else closeSheet();
  if (msg) toast(msg, 7000); else window.speechSynthesis?.cancel();
}
$('end').onclick = () => stop();
$('mute').onclick = () => { voice = !voice; store.set('voice', voice); setMute(); if (!voice) window.speechSynthesis?.cancel(); };
const setMute = () => { $('mute').setAttribute('aria-pressed', voice); $('wave').setAttribute('d', voice ? 'M16.5 8.5a5 5 0 010 7M19 6a9 9 0 010 12' : 'M17 9.500l5 5M22 9.500l-5 5'); }; setMute();
function along(r, s) { let i = r.cum.findIndex(c => c > s); if (i < 1) i = r.pts.length - 1; const a = r.pts[i - 1], b = r.pts[i], k = Math.min(1, (s - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1] || 1)); return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], h: bearing(a, b) }; }
function snap(r, p, near) { // أقرب نقطة على المسار، قرب آخر تقدّم أولاً
  const cx = Math.cos(p[1] * R) * M, scan = (lo, hi) => {
    let best = { d: Infinity, s: 0 };
    for (let i = 1; i < r.pts.length; i++) {
      if (r.cum[i] < lo || r.cum[i - 1] > hi) continue;
      const ax = (r.pts[i - 1][0] - p[0]) * cx, ay = (r.pts[i - 1][1] - p[1]) * M, dx = (r.pts[i][0] - p[0]) * cx - ax, dy = (r.pts[i][1] - p[1]) * M - ay;
      const k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(ax + k * dx, ay + k * dy);
      if (d < best.d) best = { d, s: r.cum[i - 1] + k * (r.cum[i] - r.cum[i - 1]) };
    } return best;
  };
  const n = scan(near - 80, near + 1200); return n.d < 45 ? n : (g => g.d < 25 ? g : n)(scan(0, Infinity));
}
let cam = null, street = store.get('street', true);
const zoomFor = v => (v > 27 ? 17 : v > 18 ? 17.6 : v > 9 ? 18.2 : 18.8) - (street ? 0 : 1.6);
function navCam(ms = 950) { if (cam && follow) map.easeTo({ center: cam.p, bearing: cam.h, pitch: street ? 70 : 0, zoom: cam.z, padding: { top: innerHeight * (street ? .42 : .3), bottom: 0, left: 0, right: 0 }, duration: ms || 700, easing: t => t }); }
function lanes(ls) { // المسارات المناسبة للمنعطف القادم مضاءة
  const show = ls.length > 1 && ls.some(l => l.valid) && ls.some(l => !l.valid);
  const key = show ? JSON.stringify(ls) : ''; if ($('lanes').dataset.k === key) return; $('lanes').dataset.k = key; $('lanes').hidden = !show;
  $('lanes').replaceChildren(...(show ? ls : []).map(l => {
    const i = el('i', l.valid ? 'ok' : ''), mod = l.valid && l.valid_indication || l.indications.find(x => x !== 'none') || 'straight';
    i.innerHTML = '<svg viewBox="0 0 24 24"><path/></svg>'; i.querySelector('path').setAttribute('d', ARROW({ type: 'turn', mod })); return i;
  }));
}
function navFix(g) {
  const n = nav, r = n.r; if (g.acc > 120) return toast('إشارة الـGPS ضعيفة');
  const q = snap(r, g.p, n.s), lim = Math.max(45, Math.min(g.acc * 1.5, 90));
  $('spd').firstChild.textContent = Math.round((g.v || 0) * 3.6);
  if (q.d > lim) { moveMe(g.p, g.h); cam = { p: g.p, h: g.h ?? map.getBearing(), z: zoomFor(g.v || 0) }; navCam(); if (++n.off >= 3) reroute(g); return; }
  n.off = 0; n.s = q.s;
  const at = along(r, q.s); moveMe(at.p, at.h); cam = { p: at.p, h: at.h, z: zoomFor(g.v || 0) }; navCam();
  const left = r.len - q.s;
  const k = r.steps.findIndex((s, i) => i && s.at > q.s + 3 && real(s)), s = r.steps[k < 0 ? r.steps.length - 1 : k], d = Math.max(0, s.at - q.s);
  $('td').textContent = km(d); $('tt').textContent = say(s); $('arrow').setAttribute('d', ARROW(s)); lanes(d < 1200 ? s.lanes : []);
  // الوقت الباقي: مجموع المراحل القادمة وجزء من الحالية
  let time = 0; r.steps.forEach((x, i) => { const e = r.steps[i + 1]?.at ?? r.len; if (e > q.s && e > x.at) time += x.time * (e - Math.max(q.s, x.at)) / (e - x.at); });
  $('eta').textContent = 'الوصول ' + new Date(Date.now() + time * 1000).toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' }); $('left').textContent = mins(time) + '، ' + km(left);
  if (left < 25) { speak('وصلت إلى وجهتك'); return stop('وصلت إلى ' + dest.name); }
  // تنبيه بعيد ثم قريب ثم عند المنعطف، حسب السرعة
  const v = Math.max(g.v || 0, 6), id = s.at, was = n.said[id] || 0, lv = d < Math.max(35, v * 4) ? 3 : d < Math.max(200, v * 15) ? 2 : d < v * 45 && d > 600 ? 1 : 0;
  if (lv > was) { n.said[id] = lv; speak(lv === 3 ? say(s) : `بعد ${spoken(d)}، ${say(s)}`); }
}
async function reroute(g) {
  const n = nav; if (n.sim || n.busy || Date.now() - (n.last || 0) < 8000) return; n.busy = true; n.last = Date.now();
  $('td').textContent = 'إعادة حساب الطريق'; $('tt').textContent = ''; lanes([]);
  try { const r = await fetchRoutes(g.p, dest.p, (g.v || 0) > 3 ? g.h : null); if (nav !== n) return; routes = r; pick = 0; n.r = r[0]; n.s = 0; n.off = 0; n.said = {}; drawRoutes(); speak('تم تعديل الطريق'); navFix(me); }
  catch { if (nav === n) toast('تعذّر تعديل الطريق. سنحاول مرة ثانية.'); } finally { n.busy = false; }
}

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.permissions?.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') locate().then(g => { if (!dest) map.jumpTo({ center: g.p, zoom: 15 }); }).catch(() => {}); }).catch(() => {});
}
