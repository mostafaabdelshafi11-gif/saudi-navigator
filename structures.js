'use strict';
// يحوّل خطوط الكباري والأنفاق في الخريطة إلى مجسمات، ويحسب ارتفاع الطريق عند كل نقطة.
const Structures = (() => {
  const LEVEL = 5.5, RAMP = 70, DEEP = 5.5, WIDTH = { motorway: 11.5, trunk: 10, primary: 10, secondary: 8, tertiary: 8, minor: 6, service: 4.2, track: 4, path: 3, pedestrian: 3, transit: 8, rail: 6 };
  const PAL = {
    day: { motorway: '#f6bd70', road: '#fbe29a', minor: '#ffffff', path: '#eee8dc', wall: '#8f989c', pier: '#a9b0b2', portal: '#6d777c', route: '#2f7bff', rib: '#ffd98a', side: '#aab2b5', floor: '#6b7479' },
    night: { motorway: '#a58a4f', road: '#6c8a95', minor: '#55717b', path: '#4b666e', wall: '#8ba0a6', pier: '#3c535a', portal: '#8ba0a6', route: '#2f7bff', rib: '#ffcf73', side: '#5d747b', floor: '#33454b' },
  };
  const M = 111320;
  let segs = [], cell = new Map(), O = [0, 0], cx = 1; // مقاطع بالأمتار حول النقطة O
  const xy = p => [(p[0] - O[0]) * cx, (p[1] - O[1]) * M];
  const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const total = l => l.reduce((s, p, i) => i ? s + len(l[i - 1], p) : 0, 0);
  const lines = f => f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
  function every(l, d) { // نقاط كل d متر
    const out = [l[0]]; for (let i = 1; i < l.length; i++) { const n = Math.max(1, Math.ceil(len(l[i - 1], l[i]) / d)); for (let k = 1; k <= n; k++) out.push([l[i - 1][0] + (l[i][0] - l[i - 1][0]) * k / n, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * k / n]); } return out;
  }
  const normals = l => l.map((_, i) => { const a = l[Math.max(0, i - 1)], b = l[Math.min(l.length - 1, i + 1)], d = len(a, b) || 1; return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]; });
  const off = (p, n, d) => [p[0] + n[0] * d, p[1] + n[1] * d];
  // كل المجسمات مثلثات بالأمتار: x, y, z, r, g, b. الأسطح تميل فعلاً مع الطريق.
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
  function quad(a, b, c, d, col, sh, out) { for (const v of [a, b, c, a, c, d]) out.push(v[0], v[1], v[2], col[0] * sh, col[1] * sh, col[2] * sh); }
  const shade = (a, b) => { const d = len(a, b) || 1; return .72 + .14 * Math.abs((b[1] - a[1]) / d); };
  function poly(ring, lo, hi, color, out) { // صندوق: قاعدة وارتفاع ثابتان
    const c = rgb(color), n = ring.length; quad(...ring.map(p => [...p, hi]), c, 1, out);
    for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; quad([...a, lo], [...b, lo], [...b, hi], [...a, hi], c, shade(a, b), out); }
  }
  // شريط على طول الخط بين إزاحتين، من lo(i) إلى hi(i) عند كل نقطة، فيطلع السطح مائلاً ومتصلاً
  function strip(l, d1, d2, lo, hi, color, out, skip) {
    const n = normals(l), c = rgb(color);
    for (let i = 1; i < l.length; i++) {
      if (skip && skip(off([(l[i - 1][0] + l[i][0]) / 2, (l[i - 1][1] + l[i][1]) / 2], n[i], (d1 + d2) / 2))) continue;
      const p = off(l[i - 1], n[i - 1], d1), q = off(l[i], n[i], d1), u = off(l[i], n[i], d2), v = off(l[i - 1], n[i - 1], d2), a = lo(i - 1), b = lo(i), e = hi(i - 1), f = hi(i), sh = shade(p, q);
      quad([...p, e], [...q, f], [...u, f], [...v, e], c, 1, out);
      quad([...p, a], [...q, b], [...q, f], [...p, e], c, sh, out); quad([...v, a], [...u, b], [...u, f], [...v, e], c, sh, out);
      if (i === 1) quad([...p, a], [...v, a], [...v, e], [...p, e], c, .8, out);
      if (i === l.length - 1) quad([...q, b], [...u, b], [...u, f], [...q, f], c, .8, out);
    }
  }
  const put = (l, h, kind) => { for (let i = 1; i < l.length; i++) { const s = { a: l[i - 1], b: l[i], ha: h(i - 1), hb: h(i), kind }, x = Math.floor((s.a[0] + s.b[0]) / 60), y = Math.floor((s.a[1] + s.b[1]) / 60), k = x + '_' + y; cell.has(k) ? cell.get(k).push(s) : cell.set(k, [s]); segs.push(s); } };

  function build(features, center, night) {
    const C = PAL[night ? 'night' : 'day'], out = []; O = center; cx = Math.cos(center[1] * Math.PI / 180) * M; segs = []; cell = new Map();
    const br = [], tu = [], ends = new Map(), seen = new Set(), ek = p => Math.round(p[0] / 4) + '_' + Math.round(p[1] / 4);
    for (const f of features) {
      const p = f.properties, w0 = WIDTH[p.class]; if (!w0) continue;
      for (const g of lines(f)) {
        const l = g.map(xy); if (Math.min(...l.map(q => Math.hypot(q[0], q[1]))) > 1600) continue;
        const id = p.brunnel + p.class + [l[0], l[l.length - 1]].flat().map(Math.round) + l.length; if (seen.has(id)) continue; seen.add(id);
        const o = { l, w: p.ramp ? 5.5 : w0, cls: p.class, lay: p.layer || 1 };
        if (p.brunnel === 'bridge') br.push(o); else if (p.brunnel === 'tunnel') tu.push(o);
        else if (!['path', 'pedestrian', 'transit', 'rail'].includes(p.class)) for (const e of [l, [...l].reverse()]) { const k = ek(e[0]); ends.has(k) ? ends.get(k).push(e) : ends.set(k, [e]); }
      }
    }
    // طرف حر: لا يوجد خط من نفس النوع يمر به ويكمل بعده (الخطوط مقصوصة ومكررة عند حدود المربعات)
    const free = (p, d, me, all) => !all.some(o => o !== me && o.l.some((b, i) => i && toSeg(p, o.l[i - 1], b).d < 3) && o.l.some(q => { const x = (q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1]; return x > 4 && x > .5 * len(p, q); }));
    const approach = (p, dir) => { // الطريق الأرضي الذي يكمل الكوبري، لنرسم عليه المطلع
      const x = Math.round(p[0] / 4), y = Math.round(p[1] / 4); let best = null, bd = .75;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of ends.get((x + i) + '_' + (y + j)) || []) {
        const q = e.find(q => len(e[0], q) > 6) || e[e.length - 1], d = len(e[0], q) || 1, dot = ((q[0] - e[0][0]) * dir[0] + (q[1] - e[0][1]) * dir[1]) / d; if (dot > bd) { bd = dot; best = e; }
      }
      if (!best) return null; const r = [p]; let s = 0;
      for (let i = 1; i < best.length && s < RAMP; i++) { const d = len(r[r.length - 1], best[i]), k = Math.min(1, (RAMP - s) / (d || 1)), a = r[r.length - 1]; r.push([a[0] + (best[i][0] - a[0]) * k, a[1] + (best[i][1] - a[1]) * k]); s += d * k; }
      return s > 12 ? every(r, 4) : null;
    };
    // لا حواجز حيث يلتقي كوبري بكوبري آخر على نفس المستوى
    const cut = o => q => br.some(b => b !== o && b.lay === o.lay && b.cls !== 'path' && b.l.some((e, i) => i && toSeg(q, b.l[i - 1], e).d < b.w / 2 - .2));
    const dirOut = (l, n = l.length) => { const a = l[Math.max(0, n - 2)], b = l[n - 1], d = len(a, b) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
    for (const [oi, o] of br.entries()) {
      const H = Math.min(3, Math.max(1, o.lay)) * LEVEL + oi % 6 * .03, color = o.cls === 'motorway' ? C.motorway : /path|pedestrian|transit|rail/.test(o.cls) ? C.path : /minor|service|track/.test(o.cls) ? C.minor : C.road, L = total(o.l);
      let t0 = 0, t1 = 0; // ميل داخل الكوبري نفسه إذا لم نجد طريقاً يكمله
      for (const [l, end] of [[o.l, 1], [[...o.l].reverse(), 0]]) {
        const p = l[l.length - 1]; if (!free(p, dirOut(l), o, br)) continue;
        const a = o.cls === 'path' ? null : approach(p, dirOut(l));
        if (!a) { end ? t1 = Math.min(30, L * .35) : t0 = Math.min(30, L * .35); continue; }
        const A = total(a); let s = 0; const hs = a.map((q, i) => { s += i ? len(a[i - 1], q) : 0; const k = 1 - s / A; return H * k * k * (3 - 2 * k); });
        strip(a, -o.w / 2, o.w / 2, () => 0, i => hs[i], color, out); for (const e of [-1, 1]) strip(a, e * o.w / 2, e * (o.w / 2 + .5), () => 0, i => hs[i] + .9 * Math.min(1, hs[i]), C.wall, out, cut(o));
        put(a, i => hs[i], 'bridge');
      }
      const l = every(o.l, t0 || t1 ? 3 : 12); let s = 0;
      const hs = l.map((q, i) => { s += i ? len(l[i - 1], q) : 0; const k = Math.min(1, t0 ? s / t0 : 1, t1 ? (L - s) / t1 : 1); return H * Math.max(0, k); });
      const lo = i => Math.max(0, hs[i] - 1.1); strip(l, -o.w / 2, o.w / 2, lo, i => hs[i], color, out); for (const e of [-1, 1]) strip(l, e * o.w / 2, e * (o.w / 2 + .5), lo, i => hs[i] + .9 * Math.min(1, hs[i]), C.wall, out, cut(o));
      put(l, i => hs[i], 'bridge');
      const ps = every(o.l, 28), n = normals(ps); if (L > 40) for (let i = 1; i < ps.length - 1; i++) for (const e of o.w > 7 ? [-.3, .3] : [0]) { const c = off(ps[i], n[i], e * o.w); poly([[c[0] - .7, c[1] - .7], [c[0] + .7, c[1] - .7], [c[0] + .7, c[1] + .7], [c[0] - .7, c[1] + .7]], 0, H - 1.1, C.pier, out); }
    }
    for (const o of tu) {
      put(o.l, () => 0, 'tunnel'); if (total(o.l) < 15 || /path|pedestrian|transit|rail/.test(o.cls)) continue;
      for (const l of [o.l, [...o.l].reverse()]) { const p = l[l.length - 1]; if (free(p, dirOut(l), o, tu)) frame(p, dirOut(l), o.w, 1.6, 1.8, C.portal, out); }
    }
    return out;
  }
  function frame(p, d, w, depth, top, color, out) { // جدار فوق فتحة النفق
    const n = [-d[1], d[0]], q = [p[0] - d[0] * depth, p[1] - d[1] * depth], h = w / 2 + 1.2;
    poly([off(p, n, -h), off(p, n, h), off(q, n, h), off(q, n, -h)], .1, top, color, out);
  }
  function toSeg(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return { d: Math.hypot(p[0] - a[0] - dx * k, p[1] - a[1] - dy * k), k }; }
  function at(p, h) { // هل هذه النقطة من المسار (باتجاه h) على كوبري أو في نفق؟
    const q = xy(p), r = h * Math.PI / 180, ux = Math.sin(r), uy = Math.cos(r); let best = null, bd = 4;
    for (const s of segs) { // المقاطع قليلة (مئات)، والفحص السريع بالمسافة يكفي
      if (Math.abs(s.a[0] - q[0]) > 700 || Math.min(s.a[0], s.b[0]) - 5 > q[0] || Math.max(s.a[0], s.b[0]) + 5 < q[0] || Math.min(s.a[1], s.b[1]) - 5 > q[1] || Math.max(s.a[1], s.b[1]) + 5 < q[1]) continue;
      const L = len(s.a, s.b) || 1; if (Math.abs((s.b[0] - s.a[0]) * ux + (s.b[1] - s.a[1]) * uy) / L < .85) continue;
      const t = toSeg(q, s.a, s.b); if (t.d < bd) { bd = t.d; best = { kind: s.kind, h: s.ha + (s.hb - s.ha) * t.k }; }
    }
    return best;
  }
  // مسار السائق نفسه: شريط أزرق فوق الكوبري، وخندق ينزل ثم نفق بجدران وإضاءة
  function route(samples, night) {
    const C = PAL[night ? 'night' : 'day'], out = [], deep = k => k === 'tunnel' || k === 'cut'; let i = 0;
    while (i < samples.length) {
      const k = samples[i].kind, same = x => x.kind === k || (deep(x.kind) && deep(k)); let j = i; while (j + 1 < samples.length && same(samples[j + 1])) j++;
      const run = samples.slice(i, j + 1), l = run.map(s => xy(s.p)), z = m => run[m].h; i = j + 1;
      if (l.length < 2 || !k) continue;
      if (k === 'bridge') { strip(l, -2.3, 2.3, m => z(m) + .1, m => z(m) + .4, C.route, out); continue; }
      strip(l, -6, 6, m => z(m) - .3, z, C.floor, out); strip(l, -2.3, 2.3, m => z(m) + .02, m => z(m) + .15, C.route, out);
      for (const e of [-1, 1]) strip(l, e * 6, e * 6.6, z, m => run[m].kind === 'cut' ? .9 * Math.min(1, -z(m)) : 0, C.side, out);
      const n = normals(l), rib = rgb(C.rib);
      for (let m = 0; m < l.length; m++) if (run[m].kind === 'tunnel') for (const e of [-1, 1]) if (m % 3 === 0) { // مصابيح على الجدارين
        const d = [n[m][1], -n[m][0]], a = off(l[m], n[m], e * 5.9), b = [a[0] + d[0] * 5, a[1] + d[1] * 5]; quad([...a, z(m) + 3.6], [...b, z(m) + 3.6], [...b, z(m) + 4.3], [...a, z(m) + 4.3], rib, 1, out);
      }
      for (let m = 0; m < l.length; m += 10) if (run[m].kind === 'tunnel') { const d = [n[m][1], -n[m][0]], a = l[m], b = [a[0] + d[0] * .8, a[1] + d[1] * .8]; poly([off(a, n[m], -6), off(a, n[m], 6), off(b, n[m], 6), off(b, n[m], -6)], -.7, -.1, C.portal, out); }
    }
    return out;
  }
  // طبقة رسم خاصة داخل الخريطة
  const layer = {
    id: 'build', type: 'custom', renderingMode: '3d', parts: {},
    onAdd(map, gl) {
      this.map = map; this.gl = gl; const sh = (t, src) => { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); return x; };
      const p = this.p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nuniform mat4 m;in vec3 a;in vec3 c;out vec3 v;void main(){v=c;gl_Position=m*vec4(a,1.);}'));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float;in vec3 v;out vec4 o;void main(){o=vec4(v,1.);}'));
      gl.bindAttribLocation(p, 0, 'a'); gl.bindAttribLocation(p, 1, 'c'); gl.linkProgram(p); this.u = gl.getUniformLocation(p, 'm'); const old = this.parts; this.parts = {}; for (const k in old) this.set(k, old[k].data, old[k].o);
    },
    set(k, data, o = O) { // k: base للمدينة، route للمسار
      const gl = this.gl, q = this.parts[k] ||= { vao: gl.createVertexArray(), buf: gl.createBuffer() }; q.data = data; q.o = [...o]; q.n = data.length / 6;
      gl.bindVertexArray(q.vao); gl.bindBuffer(gl.ARRAY_BUFFER, q.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
      for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12); } gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null); this.map.style?.map?.painter?.context?.setDirty?.(); this.map.triggerRepaint();
    },
    render(gl, args) {
      if (this.map.getZoom() < 14.5) return; const M4 = args.defaultProjectionData.mainMatrix;
      gl.useProgram(this.p); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
      for (const q of Object.values(this.parts)) {
        if (!q.n) continue; const c = maplibregl.MercatorCoordinate.fromLngLat(q.o), k = Math.cos(q.o[1] * Math.PI / 180), sx = 1 / (360 * M * k), t = new Float32Array(16);
        for (let r = 0; r < 4; r++) { t[r] = M4[r] * sx; t[4 + r] = -M4[4 + r] * sx; t[8 + r] = M4[8 + r] * c.meterInMercatorCoordinateUnits(); t[12 + r] = M4[r] * c.x + M4[4 + r] * c.y + M4[12 + r]; }
        gl.uniformMatrix4fv(this.u, false, t); gl.bindVertexArray(q.vao); gl.drawArrays(gl.TRIANGLES, 0, q.n);
      }
      gl.bindVertexArray(null);
    },
  };
  return { build, at, route, layer, RAMP, DEEP };
})();
