'use strict';
// أماكن Overture Maps مقسّمة مربعات (0.2 درجة). كل سطر: [الاسم، المجموعة، الطول، العرض، العنوان، الثقة]
const Places = (() => {
  const GROUPS = {
    fuel: ['بنزين', '#d8412f', 'محطة وقود محطه شحن'], food: ['مطاعم', '#c4621a', 'مطعم اكل'], cafe: ['قهوة', '#7a5230', 'كافيه مقهى كوفي'], market: ['بقالة', '#2f7d3b', 'سوبرماركت تموينات هايبر'],
    pharm: ['صيدليات', '#0a8f6a', 'صيدلية'], mosque: ['مساجد', '#0a6b3d', 'مسجد جامع'], health: ['مستشفيات', '#c02a5b', 'مستشفى عيادة مستوصف اسنان مختبر'], bank: ['صراف', '#345ea8', 'بنك بنوك صرافة'],
    car: ['سيارات', '#4d5b66', 'ورشة ورش كفرات بنشر مغسلة سيارات'], hotel: ['فنادق', '#6d4bb0', 'فندق شقق مفروشة'], mall: ['مولات', '#a03c8c', 'مول مجمع تسوق'], shop: ['محلات', '#8a6a14', 'محل متجر ملابس'],
    edu: ['تعليم', '#2d6f9e', 'مدرسة جامعة كلية مدارس'], gov: ['جهات حكومية', '#4d5b66', 'شرطة سفارة'], park: ['حدائق', '#3d8a3a', 'حديقة شاطئ'], fun: ['ترفيه', '#a03c8c', 'نادي سينما متحف جيم'], travel: ['مواصلات', '#345ea8', 'مطار محطة قطار مواقف'],
  };
  const CHIPS = ['fuel', 'food', 'cafe', 'market', 'pharm', 'mosque', 'bank', 'health', 'car', 'hotel', 'mall'];
  const norm = s => s.toLowerCase().normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640\u0300-\u036f]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // علامات مشهورة تُكتب بالعربي وبالإنجليزي
  const ALIAS = [['ستاربكس', 'starbucks'], ['ماكدونالدز', 'ماك', 'mcdonald'], ['كنتاكي', 'kfc'], ['البيك', 'albaik', 'al baik'], ['برجر كنج', 'burger king'], ['دانكن', 'dunkin'], ['هرفي', 'herfy'], ['كودو', 'kudu'], ['بيتزا هت', 'pizza hut'], ['دومينوز', 'domino'], ['صب واي', 'subway'], ['بارنز', 'barn s', 'barns'], ['النهدي', 'nahdi'], ['الدواء', 'al dawaa', 'aldawaa'], ['بنده', 'panda'], ['الدانوب', 'danube'], ['لولو', 'lulu'], ['كارفور', 'carrefour'], ['التميمي', 'tamimi'], ['العثيم', 'othaim'], ['ايكيا', 'ikea'], ['جرير', 'jarir'], ['اكسترا', 'extra'], ['الراشد', 'rashid'], ['الظهران', 'dhahran'], ['الراجحي', 'rajhi'], ['ارامكو', 'aramco'], ['ساسكو', 'sasco'], ['الدريس', 'aldrees'], ['هيلتون', 'hilton'], ['زارا', 'zara'], ['مول', 'mall'], ['مستشفي', 'hospital']].map(a => a.map(norm));
  const TERMS = Object.entries(GROUPS).map(([k, g]) => [k, norm(g[0] + ' ' + g[2]).split(' ')]);
  const cells = new Map(); let index;
  const key = (x, y) => Math.floor(x * 5) + '_' + Math.floor(y * 5);
  async function cell(k) {
    if (!cells.has(k)) cells.set(k, (async () => {
      index ??= fetch('places/index.json').then(r => { if (!r.ok) throw 0; return r.json(); }).then(a => new Set(a));
      if (!(await index).has(k)) return [];
      const r = await fetch('places/' + k + '.json'); if (!r.ok) throw 0;
      return (await r.json()).map(([name, g, x, y, sub, c]) => ({ name, g, sub, c, p: [x, y], n: ' ' + norm(name), a: ' ' + norm(sub) }));
    })().catch(() => { cells.delete(k); index = null; return []; }));
    return cells.get(k);
  }
  const box = async (w, s, e, n) => { const ks = new Set(); for (let x = Math.floor(w * 5); x <= Math.floor(e * 5); x++) for (let y = Math.floor(s * 5); y <= Math.floor(n * 5); y++) ks.add(x + '_' + y); return (await Promise.all([...ks].map(cell))).flat(); };
  const around = p => box(p[0] - .2, p[1] - .2, p[0] + .2, p[1] + .2);
  const variants = t => { const b = t.replace(/^ال/, ''), v = new Set([t, b.length > 2 ? b : t]); for (const a of ALIAS) if (a.some(x => x === t || x.replace(/^ال/, '') === b)) a.forEach(x => v.add(x)); return [...v]; };
  async function find(q, o, dist, n = 12) {
    const s = norm(q), all = await around(o); if (!s) return [];
    const whole = ALIAS.find(a => a.includes(s)), toks = whole ? [whole] : s.split(' ').map(variants);
    const grp = TERMS.find(([, t]) => t.includes(s) || t.includes(s.replace(/^ال/, '')))?.[0], out = [];
    for (const p of all) {
      let sc = 0;
      for (const vs of toks) {
        let b = 0; for (const v of vs) { b = Math.max(b, p.n.includes(' ' + v) || p.n.includes(' ال' + v) ? 3 : p.n.includes(v) ? 2 : p.a.includes(' ' + v) || p.a.includes(' ال' + v) ? 1 : 0); if (b === 3) break; }
        if (!b) { sc = 0; break; } sc += b;
      }
      sc = sc / toks.length; if (grp && p.g === grp) sc = Math.max(sc, 2.6); if (!sc) continue;
      if (p.n.trim() === s) sc += 1.5;
      const d = dist(o, p.p); out.push([sc * 2 + p.c / 60 - Math.log2(1 + d / 1000) * .9, p]);
    }
    return out.sort((a, b) => b[0] - a[0]).slice(0, n).map(x => x[1]);
  }
  const near = async (g, o, dist, n = 30) => (await around(o)).filter(p => p.g === g && p.c >= 55).map(p => [dist(o, p.p), p]).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);
  return { GROUPS, CHIPS, find, near, box };
})();
