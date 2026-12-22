// MASAL: Claude'un çizdiği 2B kuklalarla hikâye videosu (kıssa, masal, eğitim hikâyesi).
// Karakterler hazır İSKELET şablonlarına (insan, dortayak, kus) takılan SVG parçalarıdır: her sahnede aynı çizim, yalnız poz değişir → tam tutarlılık.
// Mekânlar katmanlı SVG'dir (uzak → yakın); kamera kaydırırken derinlik verir. Hepsi ücretsiz çizilir (rsvg + ffmpeg).

const D2R = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const eo = x => { x = clamp(x); return 1 - Math.pow(1 - x, 3); };
const eio = x => { x = clamp(x); return x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; };
const f = n => (Math.round(n * 10) / 10).toString();
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---------------- güvenli SVG: yalnız şekil öğeleri ve sunum öznitelikleri ---------------- */
// Sinematik çizim için renk geçişleri, bulanıklık (feGaussianBlur), kırpma ve maske de serbest; kimlikler (id) çağrı başına ön ekle ayrılır,
// yalnız yerel url(#…) başvurularına izin verilir (dış kaynak, betik, görsel yok).
const TAGS = new Set(['path', 'circle', 'ellipse', 'rect', 'polygon', 'polyline', 'line', 'g', 'defs', 'lineargradient', 'radialgradient', 'stop', 'filter', 'fegaussianblur', 'feoffset', 'femerge', 'femergenode', 'feflood', 'fecomposite', 'clippath', 'mask']);
const CONT = new Set(['g', 'defs', 'lineargradient', 'radialgradient', 'filter', 'femerge', 'clippath', 'mask']);
const CASE = { lineargradient: 'linearGradient', radialgradient: 'radialGradient', fegaussianblur: 'feGaussianBlur', feoffset: 'feOffset', femerge: 'feMerge', femergenode: 'feMergeNode', feflood: 'feFlood', fecomposite: 'feComposite', clippath: 'clipPath' };
const ATTR = new Set(['d', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'fx', 'fy', 'fr', 'width', 'height', 'points', 'transform', 'fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'stroke-dasharray',
  'id', 'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'gradienttransform', 'spreadmethod', 'filter', 'clip-path', 'mask', 'stddeviation', 'in', 'in2', 'result', 'dx', 'dy', 'flood-color', 'flood-opacity', 'operator', 'filterunits', 'clippathunits', 'maskunits', 'mix-blend-mode']);
const ACASE = { gradientunits: 'gradientUnits', gradienttransform: 'gradientTransform', spreadmethod: 'spreadMethod', stddeviation: 'stdDeviation', filterunits: 'filterUnits', clippathunits: 'clipPathUnits', maskunits: 'maskUnits' };
let NSN = 0;
export function sanitize(svg, ns) {
  const s = String(svg || ''); let out = ''; const stack = [], P = (ns || ('s' + (++NSN))).replace(/[^\w-]/g, '') + '-';
  const re = /<\s*(\/?)\s*([a-zA-Z]+)([^>]*?)(\/?)\s*>/g; let m;
  while ((m = re.exec(s))) {
    const [, close, tag0, attrs, self] = m, tag = tag0.toLowerCase(); if (!TAGS.has(tag)) continue; const T = CASE[tag] || tag;
    if (close) { const i = stack.lastIndexOf(tag); if (i >= 0) while (stack.length > i) { const t = stack.pop(); out += `</${CASE[t] || t}>`; } continue; }
    let a = ''; const ar = /([a-zA-Z][\w-]*)\s*=\s*("([^"]*)"|'([^']*)')/g; let q;
    while ((q = ar.exec(attrs))) {
      const k = q[1].toLowerCase(); let v = q[3] != null ? q[3] : q[4];
      if (!ATTR.has(k) || /javascript|data:|&|<|>/i.test(v) || v.length > 8000) continue;
      if (/url\s*\(/i.test(v)) { const u = /^\s*url\(\s*#([\w-]+)\s*\)\s*$/.exec(v); if (!u) continue; v = `url(#${P}${u[1]})`; }
      if (k === 'id') v = P + v.replace(/[^\w-]/g, '');
      a += ` ${ACASE[k] || k}="${v.replace(/"/g, '')}"`;
    }
    if (CONT.has(tag) && !self) { out += `<${T}${a}>`; stack.push(tag); } else if (!CONT.has(tag) || tag === 'g') out += `<${T}${a}/>`;
  }
  while (stack.length) { const t = stack.pop(); out += `</${CASE[t] || t}>`; }
  return out;
}

/* ---------------- iskeletler: kemik adı, ebeveyn, eklem noktası (ebeveyn yerelinde) ---------------- */
// Hepsi SAĞA bakar; yerel koordinat: x ileri, y aşağı; kök (0,0) = ayakların bastığı yer.
export const SKEL = {
  insan: {   // boy ≈ 330
    kok: [0, -150],   // kalça
    kemik: [
      { ad: 'bacak_ust', ebeveyn: 'kok', eklem: [0, 0], cift: true },
      { ad: 'bacak_alt', ebeveyn: 'bacak_ust', eklem: [0, 75] },
      { ad: 'govde', ebeveyn: 'kok', eklem: [0, 0] },
      { ad: 'kol_ust', ebeveyn: 'govde', eklem: [0, -108], cift: true },
      { ad: 'kol_alt', ebeveyn: 'kol_ust', eklem: [0, 58] },
      { ad: 'bas', ebeveyn: 'govde', eklem: [0, -122] },
    ],
    // çizim sırası: uzak bacak, uzak kol, yakın bacak, gövde, baş, yakın kol
    sira: ['bacak_ust:u', 'kol_ust:u', 'bacak_ust:y', 'govde', 'bas', 'kol_ust:y'],
    olcu: 'kalça kök noktasında (0,0); bacak_ust (0,0)→(0,75) diz; bacak_alt (0,0)→(0,75) ayak tabanı (ayak +x yönüne uzanır); govde kalçadan YUKARI (0,0)→(0,-122) boyun; kol_ust omuzdan (0,0)→(0,58) dirsek; kol_alt (0,0)→(0,58) el; bas boyun noktasında, yüz +x yönüne bakar, baş merkezi ≈ (6,-38), yarıçap ≈ 36',
  },
  dortayak: {   // gövde boyu ≈ 230, sırt yüksekliği ≈ 150
    kok: [0, -112],   // gövde merkezi
    kemik: [
      { ad: 'arka_ust', ebeveyn: 'govde', eklem: [-72, 14], cift: true },
      { ad: 'arka_alt', ebeveyn: 'arka_ust', eklem: [0, 50] },
      { ad: 'on_ust', ebeveyn: 'govde', eklem: [70, 14], cift: true },
      { ad: 'on_alt', ebeveyn: 'on_ust', eklem: [0, 50] },
      { ad: 'kuyruk', ebeveyn: 'govde', eklem: [-108, -18] },
      { ad: 'govde', ebeveyn: 'kok', eklem: [0, 0] },
      { ad: 'bas', ebeveyn: 'govde', eklem: [92, -28] },
    ],
    sira: ['govde>arka_ust:u', 'govde>on_ust:u', 'govde>kuyruk', 'govde>govde', 'govde>arka_ust:y', 'govde>on_ust:y', 'govde>bas'],
    olcu: 'gövde merkezi kök (0,0); gövde yaklaşık x −115…+105, y −45…+35 (sırt üstte); arka_ust eklemi gövdede (−72,14), (0,0)→(0,50) diz; arka_alt (0,0)→(0,48) pati (zemin); on_ust eklemi (70,14), aynı ölçü; kuyruk eklemi (−108,−18), kuyruk −x yönüne uzanır; bas eklemi (92,−28) boyun ucu: baş ve boyun bu noktadan +x ve yukarı çizilir, burun ≈ (85,0), göz ≈ (38,−22)',
  },
  kus: {   // boy ≈ 140
    kok: [0, -62],
    kemik: [
      { ad: 'bacak', ebeveyn: 'govde', eklem: [0, 22], cift: true },
      { ad: 'kuyruk', ebeveyn: 'govde', eklem: [-44, -4] },
      { ad: 'govde', ebeveyn: 'kok', eklem: [0, 0] },
      { ad: 'kanat', ebeveyn: 'govde', eklem: [4, -14], cift: true },
      { ad: 'bas', ebeveyn: 'govde', eklem: [34, -30] },
    ],
    sira: ['govde>kanat:u', 'govde>bacak:u', 'govde>bacak:y', 'govde>kuyruk', 'govde>govde', 'govde>bas', 'govde>kanat:y'],
    olcu: 'gövde merkezi (0,0), gövde yaklaşık x −45…+40, y −30…+28; bacak eklemi (0,22) → (0,40) ayak; kuyruk eklemi (−44,−4) −x yönüne; kanat eklemi (4,−14), kanat −x yönüne ve aşağı uzanır (kapalı hâl); bas eklemi (34,−30), gaga +x yönüne',
  },
};

/* ---------------- pozlar: kemik açıları (derece, saat yönü +) + kök kayması ---------------- */
// leg forward = negatif açı (sağa bakan karakterde ayak öne gider)
const W = (t, per) => Math.sin(t / per * Math.PI * 2);
export const POSES = {
  insan: {
    dur: t => ({ govde: Math.sin(t * 1.3) * 1.2, kol_ust: [4, -4], kol_alt: [-6, -8], bas: Math.sin(t * .9) * 2 }),
    yuru: t => { const p = t / .9 * Math.PI * 2, s = Math.sin(p); return { govde: 3, bacak_ust: [-24 * s, 24 * s], bacak_alt: [Math.max(0, 38 * Math.sin(p + 1.6)), Math.max(0, 38 * Math.sin(p + 1.6 + Math.PI))], kol_ust: [20 * s, -20 * s], kol_alt: [-18, -18], dy: -Math.abs(Math.cos(p)) * 5 }; },
    kos: t => { const p = t / .55 * Math.PI * 2, s = Math.sin(p); return { govde: 10, bacak_ust: [-42 * s, 42 * s], bacak_alt: [Math.max(0, 70 * Math.sin(p + 1.4)), Math.max(0, 70 * Math.sin(p + 1.4 + Math.PI))], kol_ust: [40 * s, -40 * s], kol_alt: [-70, -70], dy: -Math.abs(Math.cos(p)) * 12 }; },
    konus: t => ({ govde: 1.5, kol_ust: [6, -28 + W(t, 1.6) * 14], kol_alt: [-10, -55 + W(t, 1.1) * 15], bas: W(t, 1.4) * 3 }),
    isaret: t => ({ govde: -2, kol_ust: [6, -95], kol_alt: [-8, -4], bas: -3 }),
    uzat: t => ({ govde: 8, kol_ust: [-62, -72], kol_alt: [-20, -15], bas: 6 }),
    egil: t => ({ govde: 38, bacak_ust: [-6, -10], kol_ust: [-40, -55], kol_alt: [-10, -10], bas: 4 }),
    el_salla: t => ({ govde: -2, kol_ust: [4, -160], kol_alt: [-6, -30 + W(t, .5) * 25], bas: -4 }),
    sasir: t => ({ govde: -5, kol_ust: [-120, -140], kol_alt: [-30, -30], bas: -8, dy: -4 }),
    kizgin: t => ({ govde: 6, kol_ust: [-30, -70 + W(t, .35) * 10], kol_alt: [-60, -40], bas: 5 }),
    uzgun: t => ({ govde: 10, kol_ust: [8, 6], kol_alt: [-2, -2], bas: 16 }),
    otur: t => ({ govde: -6, bacak_ust: [-88, -84], bacak_alt: [86, 84], kol_ust: [-22, -26], kol_alt: [-40, -40], dy: 70 }),
    sevin: t => ({ govde: -4, kol_ust: [-150 + W(t, .5) * 10, -160 - W(t, .5) * 10], kol_alt: [-10, -10], bas: -10, dy: -Math.abs(W(t, .6)) * 14 }),
  },
  dortayak: {
    dur: t => ({ govde: Math.sin(t * 1.2) * .8, kuyruk: 12 + Math.sin(t * 1.6) * 6, bas: Math.sin(t * .8) * 2 }),
    yuru: t => { const p = t / 1.0 * Math.PI * 2, s = Math.sin(p), c = Math.sin(p + Math.PI); return { on_ust: [-18 * c, -18 * s], on_alt: [Math.max(0, 26 * Math.sin(p + Math.PI + 1.2)), Math.max(0, 26 * Math.sin(p + 1.2))], arka_ust: [-16 * s, -16 * c], arka_alt: [Math.min(0, -22 * Math.sin(p + 1.2)), Math.min(0, -22 * Math.sin(p + Math.PI + 1.2))], kuyruk: 18 + Math.sin(p) * 6, bas: Math.sin(p * 2) * 2, dy: -Math.abs(Math.cos(p)) * 4 }; },
    // dörtnala (gallop): uzanmış uçuş (ön bacaklar ileri, arkalar geri) ↔ toplanmış uçuş (bacaklar gövde altında); gövde öne-arkaya sallanır, havada yükselir
    kos: t => { const p = t / .42 * Math.PI * 2, s = Math.sin(p), c = Math.cos(p);
      return { govde: -5 * Math.sin(p + .6), on_ust: [-52 * s - 4, -52 * Math.sin(p - .45) - 4], on_alt: [Math.max(0, 85 * Math.sin(p + 1.9)), Math.max(0, 85 * Math.sin(p + 1.45))],
        arka_ust: [48 * s + 6, 48 * Math.sin(p - .4) + 6], arka_alt: [-Math.max(0, 55 * Math.sin(p - 1.2)) + 18 * Math.max(0, s), -Math.max(0, 55 * Math.sin(p - 1.6)) + 18 * Math.max(0, Math.sin(p - .4))],
        kuyruk: 22 + 14 * c, bas: -6 + 7 * Math.sin(p + 1.2), dy: -16 * Math.pow(Math.abs(Math.sin(p)), 1.5) }; },
    otur: t => ({ govde: -30, arka_ust: [-62, -58], arka_alt: [128, 124], on_ust: [30, 26], on_alt: [0, 0], kuyruk: 70, bas: 26 + Math.sin(t) * 2, dy: 18 }),
    yat: t => ({ govde: 0, on_ust: [-84, -80], on_alt: [6, 6], arka_ust: [-70, -66], arka_alt: [130, 126], kuyruk: 78, bas: 8 + Math.sin(t * .7) * 2, dy: 64 }),
    ulu: t => ({ govde: -30, arka_ust: [-62, -58], arka_alt: [128, 124], on_ust: [30, 26], kuyruk: 70, bas: -30 + Math.sin(t * 2) * 2, dy: 18 }),
    egil: t => ({ govde: 6, on_ust: [-8, 6], bas: 38 + Math.sin(t * 3) * 3, kuyruk: 14 }),
    kizgin: t => ({ govde: 4, on_ust: [-6, 4], arka_ust: [8, 6], bas: 14, kuyruk: -8, dy: 6 }),
    mutlu: t => ({ govde: -2, kuyruk: 20 + Math.sin(t * 14) * 18, bas: -6 + Math.sin(t * 3) * 3 }),
    uzgun: t => ({ govde: 3, kuyruk: -30, bas: 22, dy: 4 }),
    dik: t => ({ govde: -3, kuyruk: 8, bas: -12 }),   // gururlu, başı dik
  },
  kus: {
    dur: t => ({ bas: Math.sin(t * 2.2) * 6, kanat: [0, 0], kuyruk: Math.sin(t) * 4 }),
    yuru: t => { const p = t / .45 * Math.PI * 2; return { bacak: [-25 * Math.sin(p), 25 * Math.sin(p)], bas: Math.sin(p) * 8, dy: -Math.abs(Math.sin(p)) * 6 }; },
    uc: t => { const p = t / .35 * Math.PI * 2; return { kanat: [-70 + 55 * Math.sin(p), -70 + 55 * Math.sin(p)], bacak: [30, 30], govde: -10, dy: -120 + Math.sin(p) * 10 }; },
    otur: t => ({ bacak: [0, 0], dy: 12, bas: Math.sin(t * 1.5) * 4 }),
    egil: t => ({ govde: 30, bas: 30, kuyruk: -20 }),
    konus: t => ({ bas: -6 + Math.sin(t * 7) * 5, kanat: [-10, -10 + Math.sin(t * 4) * 8] }),
  },
};
const ALIAS = { insan: { ulu: 'sevin', yat: 'otur', mutlu: 'sevin', dik: 'dur' }, dortayak: { konus: 'dur', isaret: 'dik', uzat: 'egil', sasir: 'dik', sevin: 'mutlu', el_salla: 'mutlu' }, kus: { kos: 'yuru', yat: 'otur', ulu: 'konus' } };
export function poseOf(sk, name, t) { const P = POSES[sk] || POSES.insan; const n = P[name] ? name : (ALIAS[sk] || {})[name]; return (P[n] || P.dur)(t); }
export const POSE_NAMES = Object.fromEntries(Object.keys(POSES).map(k => [k, Object.keys(POSES[k])]));

/* ---------------- karakter SVG ---------------- */
// d: Claude'un tasarımı { iskelet, olcek, parcalar:{kemik: svg}, yuz:{goz:[{x,y,r}], agiz_kapali, agiz_acik, kas} }
export function prepChar(d) {
  const sk = SKEL[d.iskelet] ? d.iskelet : 'insan';
  const NS = 'k' + String(d.id || 'x').replace(/[^\w]/g, ''); const P = {}; for (const [k, v] of Object.entries(d.parcalar || {})) P[k] = sanitize(v, NS);
  const Y = d.yuz || {};
  return { id: d.id, ad: d.ad, sk, olcek: +d.olcek || 1, P, goz: (Array.isArray(Y.goz) ? Y.goz : []).slice(0, 2).map(g => ({ x: +g.x || 0, y: +g.y || 0, r: Math.max(2, Math.min(30, +g.r || 6)), renk: /^#[0-9a-f]{3,8}$/i.test(g.renk || '') ? g.renk : '#1b1b1b', beyaz: g.beyaz !== false })),
    agizK: sanitize(Y.agiz_kapali || '', NS), agizA: sanitize(Y.agiz_acik || Y.agiz_kapali || '', NS), kas: sanitize(Y.kas || '', NS), uzak: d.uzak_renk || '#000' };
}
// st: { poz, t, konus (0..1 ağız açıklığı), kirp (0..1 göz kırpma), ifade }
function shade(g) { return `<g opacity="0.24">${g.replace(/fill="(?!none)[^"]*"/g, 'fill="#000"').replace(/stroke="[^"]*"/g, 'stroke="none"')}</g>`; }
const tr = (x, y, a) => `translate(${f(x)} ${f(y)})${a ? ` rotate(${f(a)})` : ''}`;
export function charSVG(C, st) {
  const S = SKEL[C.sk], A = poseOf(C.sk, st.poz || 'dur', st.t || 0), J = {}; S.kemik.forEach(b => J[b.ad] = b);
  const a = (b, side) => { const v = A[b]; return Array.isArray(v) ? (v[side === 'u' ? 1 : 0] || 0) : (v || 0); };
  const P = n => C.P[n] || '';
  const face = () => {
    let o = ''; const blink = st.kirp || 0, ex = st.ifade || 'normal';
    for (const g of C.goz) { const ry = Math.max(.08, 1 - blink); o += `<g transform="translate(${f(g.x)} ${f(g.y)}) scale(1 ${ry.toFixed(2)})">${g.beyaz ? `<ellipse rx="${f(g.r * 1.45)}" ry="${f(g.r * 1.6)}" fill="#fff" stroke="#1b1b1b" stroke-width="2"/>` : ''}<circle cx="${f(g.r * .3)}" r="${f(g.r)}" fill="${g.renk}"/><circle cx="${f(g.r * .6)}" cy="${f(-g.r * .35)}" r="${f(g.r * .32)}" fill="#fff"/></g>`; }
    if (C.kas) { const rot = ex === 'kizgin' ? 12 : ex === 'uzgun' ? -12 : 0, dy = ex === 'sasir' ? -7 : ex === 'kizgin' ? 3 : 0; const g0 = C.goz[0] || { x: 0, y: 0 }; o += `<g transform="translate(0 ${dy}) rotate(${rot} ${f(g0.x)} ${f(g0.y)})">${C.kas}</g>`; }
    const k = st.konus || 0; if (k < .15) return o + C.agizK;
    if (k > .8 || !C.agizA) return o + (C.agizA || C.agizK);
    // yarı açık ağız: açık ağız çizimi, ilk noktası etrafında dikeyde sıkıştırılır
    const m = String(C.agizA).match(/(-?\d+(?:\.\d+)?)[ ,]+(-?\d+(?:\.\d+)?)/); const ax = m ? +m[1] : 0, ay = m ? +m[2] : 0, sy = (.35 + k * .65).toFixed(2);
    return o + `<g transform="translate(${f(ax)} ${f(ay)}) scale(1 ${sy}) translate(${f(-ax)} ${f(-ay)})">${C.agizA}</g>`;
  };
  const chain = (b1, b2, side) => { const j1 = J[b1].eklem, j2 = J[b2].eklem; return `<g transform="${tr(j1[0], j1[1], a(b1, side))}">${P(b1)}<g transform="${tr(j2[0], j2[1], a(b2, side))}">${P(b2)}</g></g>`; };
  const one = (b, extra = '') => { const j = J[b].eklem; return `<g transform="${tr(j[0], j[1], a(b))}">${P(b)}${extra}</g>`; };
  const far = g => g + shade(g);
  const k = S.kok, dy = A.dy || 0; let o = '';
  if (C.sk === 'insan') {
    const T = `rotate(${f(a('govde'))})`;
    o += far(chain('bacak_ust', 'bacak_alt', 'u'));
    o += `<g transform="${T}">${far(chain('kol_ust', 'kol_alt', 'u'))}</g>`;
    o += chain('bacak_ust', 'bacak_alt', 'y');
    o += `<g transform="${T}">${P('govde')}${one('bas', face())}${chain('kol_ust', 'kol_alt', 'y')}</g>`;
  } else if (C.sk === 'dortayak') {
    o += `<g transform="rotate(${f(a('govde'))})">${far(chain('arka_ust', 'arka_alt', 'u'))}${far(chain('on_ust', 'on_alt', 'u'))}${one('kuyruk')}${P('govde')}${chain('arka_ust', 'arka_alt', 'y')}${chain('on_ust', 'on_alt', 'y')}${one('bas', face())}</g>`;
  } else {
    const wing = side => { const j = J.kanat.eklem; return `<g transform="${tr(j[0], j[1], a('kanat', side))}">${P('kanat')}</g>`; };
    const leg = side => { const j = J.bacak.eklem; return `<g transform="${tr(j[0], j[1], a('bacak', side))}">${P('bacak')}</g>`; };
    o += `<g transform="rotate(${f(a('govde'))})">${far(wing('u'))}${far(leg('u'))}${leg('y')}${one('kuyruk')}${P('govde')}${one('bas', face())}${wing('y')}</g>`;
  }
  return `<g transform="translate(${f(k[0])} ${f(k[1] + dy)})">${o}</g>`;
}

/* ---------------- mekân, nesne, sahne ---------------- */
// mekân: { id, ad, genislik (≈1600), zemin (≈1250), katmanlar:[{derinlik 0..1, svg}] } — dikey video: tuval genislik × 1920
// nesne (prop): { id, arka: svg, on: svg } — arka karakterlerin arkasında, on önünde (kafes parmaklığı gibi); kendi (0,0) noktası zemine oturur
// sahne: { t0, t1, mekan, aktorler:[{id, x, y?, yon:'sag'|'sol', poz, ifade, hedef_x?, olcek?}], nesneler:[{id, x, y?, olcek?}], kamera:{tip:'genel'|'yakin'|'cok_yakin', hedef, kaydir:-1..1}, konusan }
export function masalPrepare(m) {
  const M = m.masal; const VW = m.ow || 1080, VH = m.oh || 1920;
  const chars = {}; for (const c of M.karakterler || []) chars[c.id] = prepChar(c);
  const places = {}; for (const p of M.mekanlar || []) places[p.id] = { ...p, genislik: Math.max(800, Math.min(6000, +p.genislik || 1600)), zemin: +p.zemin || 1250, katmanlar: (p.katmanlar || []).map((k, i) => ({ d: clamp(+k.derinlik, 0, 1.2), svg: sanitize(k.svg, 'm' + p.id + i), ...(k.bulanik != null ? { bulanik: +k.bulanik } : {}) })) };
  const props = {}; for (const p of M.nesneler || []) props[p.id] = { arka: sanitize(p.arka || '', 'n' + p.id), on: sanitize(p.on || '', 'n' + p.id) };
  const scenes = (M.sahneler || []).map((s, i, a) => ({ ...s, t0: i ? +s.t0 : 0, t1: a[i + 1] ? +a[i + 1].t0 : m.sec + 5 }));
  // göz kırpma zamanları (karakter başına sabit)
  const blinks = {}; Object.keys(chars).forEach((id, k) => { const arr = []; let t = 0.8 + k * .7; while (t < m.sec + 5) { arr.push(t); t += 2.6 + ((k * 7 + arr.length * 13) % 10) / 5; } blinks[id] = arr; });
  return { M, VW, VH, chars, places, props, scenes, blinks, yonetmen: M.yonetmen !== false, sinema: M.gorunum === 'sinematik' };
}
const AS = 1.85;   // karakterlerin sahnedeki temel ölçeği (dikey tuvalde insan ≈ 480 px)
function actorAt(P, sc, a, t) {
  const u = t - sc.t0, d = Math.max(.5, sc.t1 - sc.t0);
  let x = +a.x || 800, moving = false, dy = 0;
  const C = P.chars[a.id]; const sk = C ? C.sk : 'insan';
  const zipla = +a.zipla > 0 ? Math.min(900, +a.zipla) : 0;
  if (a.hedef_x != null && isFinite(+a.hedef_x)) { const k = clamp((u - (+a.gecikme || 0)) / Math.max(.6, (+a.sure || (zipla ? Math.min(1.4, d * .6) : d * .8)))); if (k > 0 && k < 1) moving = true;
    x = x + (+a.hedef_x - x) * (zipla ? k : eio(k)); if (zipla) dy = Math.sin(Math.PI * k) * zipla; }   // zıplama: yay çizerek hedefe
  else if (zipla) { const k = clamp((u - (+a.gecikme || 0)) / .9); if (k > 0 && k < 1) { moving = true; dy = Math.sin(Math.PI * k) * zipla; } }
  let poz = a.poz || 'dur'; if (moving) poz = a.hareket_poz || (zipla ? (sk === 'kus' ? 'uc' : 'kos') : sk === 'kus' && a.poz === 'uc' ? 'uc' : 'yuru');
  // YÖNETMEN hareketi: fırlamadan önce geri çekil, durunca gövde sallanmaya devam etsin (follow-through), zıplamada çömel/yere otur
  let rot = 0, sq = 1;
  if (P.yonetmen && (a.hedef_x != null || zipla)) {
    const g0 = +a.gecikme || 0, dur = Math.max(.6, (+a.sure || (zipla ? (a.hedef_x != null ? Math.min(1.4, d * .6) : .9) : d * .8))), dirm = a.hedef_x != null ? Math.sign(+a.hedef_x - (+a.x || 800)) || 1 : 1;
    const pre = (u - g0 + .22) / .22;   // hareketten 0,22 sn önce
    if (u < g0 && pre > 0) { const q = Math.sin(Math.PI * clamp(pre)); x -= dirm * 16 * q; rot = -dirm * 3 * q; if (zipla) { dy -= 14 * q; sq = 1 - .06 * q; } }
    const after = u - g0 - dur;
    if (after > 0 && after < .9) { const dmp = Math.exp(-5 * after); rot = dirm * 5 * dmp * Math.sin(after * 16); if (zipla && after < .25) { sq = 1 - .08 * Math.sin(Math.PI * after / .25); dy -= 8 * Math.sin(Math.PI * after / .25); } }
  }
  return { x, poz, moving, dy, rot, sq };
}
// toz / yaprak / kar parçacıkları: koşan karakterin arkasından savrulur (dünya koordinatında, zamandan belirlenimli)
function parcaciklar(P, sc, t, pl, tur) {
  let o = ''; const dt = .07, life = tur === 'yaprak' ? 1.1 : .7;
  for (const a of sc.aktorler || []) {
    const C = P.chars[a.id]; if (!C) continue; const s = AS * (+a.olcek || C.olcek || 1);
    for (let j = 0; j < Math.ceil(life / dt); j++) {
      const ts = (Math.floor(t / dt) - j) * dt; if (ts < sc.t0) break; const age = (t - ts) / life; if (age > 1) continue;
      const A = actorAt(P, sc, a, ts); if (!A.moving || !/kos|yuru/.test(A.poz)) continue;
      const dir = (a.hedef_x != null && +a.hedef_x < +a.x) || a.yon === 'sol' ? -1 : 1, h = Math.sin(ts * 91.7 + j) * .5 + .5, h2 = Math.sin(ts * 37.3 + j * 3.1) * .5 + .5;
      const x = A.x - dir * (60 + 140 * age * (.5 + h)) * s / AS * 1.2 + (h2 - .5) * 60, y = pl.zemin - (+a.y || 0) - (A.dy || 0) * 0 - (90 * age - 120 * age * age) * (.4 + h) * (tur === 'yaprak' ? 1.6 : 1);
      const op = (1 - age) * (tur === 'toz' ? .35 : .85);
      if (tur === 'yaprak') { const c = ['#6f9a3a', '#a7b545', '#c98f2e', '#4d7a2c'][Math.floor(h * 4)]; o += `<ellipse cx="0" cy="0" rx="${f(9 + h2 * 6)}" ry="${f(4 + h * 3)}" fill="${c}" opacity="${f(op)}" transform="translate(${f(x)} ${f(y)}) rotate(${f(age * 540 * (h - .5) + h2 * 180)})"/>`; }
      else if (tur === 'kar') o += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(5 + h * 6)}" fill="#ffffff" opacity="${f(op)}"/>`;
      else if (tur === 'su') o += `<circle cx="${f(x)}" cy="${f(y - 10)}" r="${f(4 + h * 5)}" fill="#cfefff" opacity="${f(op)}"/>`;
      else o += `<circle cx="${f(x)}" cy="${f(y)}" r="${f((14 + 40 * age) * (.6 + h))}" fill="${pl.atmosfer && pl.atmosfer.toz_renk || '#c9b28a'}" opacity="${f(op * .7)}"/>`;
    }
  }
  return o;
}
// ışık: yukarıdan sızan huzmeler + parlama, günün saatine göre renk tonu
function sinemaIsik(P, sc, t, AT, IS) {
  const W = P.VW, H = P.VH, saat = IS.saat || AT.saat || 'gun'; let o = '';
  const ir = /^#[0-9a-f]{6}$/i.test(AT.isik || '') ? AT.isik : saat === 'gunbatimi' ? '#ffb15a' : saat === 'gece' ? '#9fb8ff' : '#fff3c4';
  const lx = W * (AT.isik_x == null ? .62 : clamp(+AT.isik_x)), huz = AT.huzme !== false && saat !== 'gece' && !IS.siluet;
  if (huz) {
    o += `<defs><linearGradient id="hz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ir}" stop-opacity=".55"/><stop offset="1" stop-color="${ir}" stop-opacity="0"/></linearGradient></defs><g opacity="${f(.32 + .06 * Math.sin(t * .7))}">`;
    for (let i = 0; i < 5; i++) { const a = -.5 + i * .25 + .03 * Math.sin(t * .3 + i), w = 40 + 30 * ((i * 37) % 5), x0 = lx + (i - 2) * 40, x1 = x0 + Math.tan(a) * H * .9;
      o += `<polygon points="${f(x0 - 10)},-20 ${f(x0 + 10)},-20 ${f(x1 + w)},${f(H * .9)} ${f(x1 - w)},${f(H * .9)}" fill="url(#hz)"/>`; }
    o += `</g><defs><radialGradient id="pz" cx="${f(lx / W * 100)}%" cy="0%" r="55%"><stop offset="0" stop-color="${ir}" stop-opacity=".35"/><stop offset="1" stop-color="${ir}" stop-opacity="0"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#pz)"/>`;
  }
  if (saat === 'gunbatimi') o += `<rect width="${W}" height="${H}" fill="#ff7a2e" opacity=".16"/>`;
  else if (saat === 'gece') o += `<rect width="${W}" height="${H}" fill="#0a1a3d" opacity=".42"/>`;
  else if (saat === 'sabah') o += `<rect width="${W}" height="${H}" fill="#ffe7b0" opacity=".07"/>`;
  return o;
}
// ön plandan geçen nesne (ağaç gövdesi / yaprak): sahne başında kadrajı silerek geçer — kurgu geçişi gibi
function onGecis(P, sc, t, AT, blurId) {
  if (!sc.on_gecis) return ''; const u = t - sc.t0, D = .75; if (u < 0 || u > D) return '';
  const W = P.VW, H = P.VH, k = u / D, x = W * 1.25 - k * W * 1.7, w = W * .38, c = AT.on_renk || '#1d2a17';
  return `<g filter="url(#${blurId(10, 4)})"><path d="M${f(x)},${-20} C${f(x - w * .1)},${f(H * .3)} ${f(x + w * .1)},${f(H * .7)} ${f(x - w * .05)},${H + 20} L${f(x + w)},${H + 20} C${f(x + w * 1.1)},${f(H * .6)} ${f(x + w * .9)},${f(H * .3)} ${f(x + w * 1.02)},-20 Z" fill="${c}"/></g>`;
}
function camAt(P, sc, t, pl) {
  const u = t - sc.t0, d = Math.max(.5, sc.t1 - sc.t0), K0 = sc.kamera || {};
  // plan türleri: kurulum (en geniş, mekânı tanıtır), genel, takip (= yakın, hedefi izler), yakin, detay (= çok yakın), cok_yakin
  const tip = { takip: 'yakin', detay: 'cok_yakin' }[K0.tip] || K0.tip || 'genel', K = { ...K0, tip };
  let z = tip === 'cok_yakin' ? 2.1 : tip === 'yakin' ? (K0.tip === 'takip' ? 1.35 : 1.55) : 1;
  let cx, cy;
  const tgt = (sc.aktorler || []).find(a => a.id === K.hedef) || (sc.aktorler || [])[0];
  // karakterin görünen gövde merkezi (yüz +x yönünde; dört ayaklı ve kuşta gövde önde uzar)
  const body = a => { const C = P.chars[a.id], s = AS * (+a.olcek || (C && C.olcek) || 1), dir = a.yon === 'sol' ? -1 : 1; return { s, off: dir * (C && C.sk === 'dortayak' ? 45 : C && C.sk === 'kus' ? 10 : 0) * s, w: (C && C.sk === 'dortayak' ? 300 : C && C.sk === 'kus' ? 110 : 120) * s, h: (C ? (C.sk === 'insan' ? 330 : C.sk === 'kus' ? 130 : 190) : 330) * s }; };
  if (tgt && z > 1) { const A = actorAt(P, sc, tgt, t), B = body(tgt); cx = A.x + B.off; cy = (pl.zemin - (+tgt.y || 0)) - B.h * .55; }
  else {   // genel çekim: herkes kadrajda, zemin ekranın ~%72'sinde (boş yer az, karakterler büyük)
    // sahnenin başı ve sonundaki yerlerin birleşimi: yürüyen/atlayan karakterle kamera titremez
    const as = (sc.aktorler || []).flatMap(a => [sc.t0 + .01, Math.min(sc.t1, sc.t0 + 30) - .01].map(tt => { const A = actorAt(P, sc, a, tt), B = body(a); return [A.x + B.off - B.w / 2, A.x + B.off + B.w / 2, (pl.zemin - (+a.y || 0)) - B.h]; }));
    const L = as.length ? Math.min(...as.map(x => x[0])) : pl.genislik / 2 - 300, Rr = as.length ? Math.max(...as.map(x => x[1])) : pl.genislik / 2 + 300, top = as.length ? Math.min(...as.map(x => x[2])) : pl.zemin - 600;
    cx = (L + Rr) / 2;
    const zmin = P.VW > P.VH ? Math.max(P.VW / pl.genislik, P.VH / 1920, .55) : 1;   // yatayda gerekirse uzaklaşır
    z = tip === 'kurulum' ? zmin : clamp(Math.min(P.VW * .9 / Math.max(200, Rr - L), P.VH * .55 / Math.max(200, pl.zemin - top)), zmin, 1.3);
    cy = pl.zemin - (tip === 'kurulum' ? .8 - .5 : .72 - .5) * P.VH / z;
  }
  z = Math.max(z, P.VW / pl.genislik, P.VH / 1920);   // görüş hiçbir zaman mekân tuvalinin dışına taşmaz (siyah şerit yok)
  const vw = P.VW / z, vh = P.VH / z;
  cx += (K.kaydir || 0) * vw * .18 * (eio(u / d) - .5) * 2;   // yavaş kaydırma
  cx = vw >= pl.genislik ? pl.genislik / 2 : clamp(cx, vw / 2, pl.genislik - vw / 2); cy = vh >= 1920 ? 960 : clamp(cy, vh / 2, 1920 - vh / 2);   // mekân tuvali hep 1920 yüksekliğinde
  // hafif nefes (yakınlaşma)
  const zz = z * (1 + (tip === 'kurulum' ? .06 : .025) * eio(u / d));
  return { cx, cy, z: zz };
}
// ağız açıklığı: konuşan kelimenin o anki harfine göre (a/e geniş, o/u yuvarlak, ı/i dar, m/b/p kapalı)
const OPEN = { a: 1, e: .85, o: .75, ö: .7, u: .6, ü: .55, ı: .45, i: .45, m: 0, b: 0, p: 0, f: .2, v: .2 };
function mouthAt(words, id, sc, t) {
  const w = words.find(x => t >= x.s && t <= x.e && (x.k !== undefined ? x.k === id : (id === sc.konusan && x.s >= sc.t0 - .05)));
  if (!w) return 0;
  const L = [...String(w.w).toLocaleLowerCase('tr').replace(/[^\p{L}]/gu, '')]; if (!L.length) return 0;
  const u = (t - w.s) / Math.max(.05, w.e - w.s) * L.length, i = Math.min(L.length - 1, Math.floor(u)), fr = u - i;
  const o = c => OPEN[c] != null ? OPEN[c] : .3;
  const v = o(L[i]) * (1 - fr) + o(L[Math.min(L.length - 1, i + 1)]) * fr;
  return Math.max(0, Math.min(1, v * (.85 + .15 * Math.sin(t * 31))));
}
function sceneAt(P, t) { let i = 0; for (let k = 0; k < P.scenes.length; k++) if (P.scenes[k].t0 <= t + 1e-6) i = k; return [P.scenes[i], i]; }
export function masalScene(m, P, sc, t) {
  const pl = P.places[sc.mekan] || Object.values(P.places)[0] || { genislik: 1600, zemin: 1250, katmanlar: [] };
  const cam = camAt(P, sc, t, pl);
  const view = (d) => { const px = (cam.cx - pl.genislik / 2) * (1 - d) * .6; return `translate(${f(P.VW / 2)} ${f(P.VH / 2)}) scale(${cam.z.toFixed(4)}) translate(${f(-cam.cx + px)} ${f(-cam.cy)})`; };
  let o = '';
  const layers = pl.katmanlar.slice().sort((a, b) => a.d - b.d);
  // ATMOSFER (sinematik): uzak katmanlar puslu ve bulanık (hava perspektifi), ön plan alan derinliğiyle bulanık,
  // kamera hızlı kayarken yatay hız bulanıklığı. Mekânın "atmosfer" alanından: pus rengi, yoğunluk, bulanıklık.
  const AT = pl.atmosfer || {}, pus = /^#[0-9a-f]{6}$/i.test(AT.pus || '') ? AT.pus : null, yog = clamp(AT.yogunluk == null ? .5 : +AT.yogunluk), bul = clamp(AT.bulaniklik == null ? .6 : +AT.bulaniklik);
  const cam0 = P.sinema ? camAt(P, sc, Math.max(sc.t0, t - 1 / 30), pl) : cam, vx = (cam.cx - cam0.cx) * cam.z;   // ekran px/kare
  let defs = ''; const blurId = (sx, sy) => { const id = `bl${Math.round(sx * 2)}_${Math.round(sy * 2)}`; if (!defs.includes(`id="${id}"`)) defs += `<filter id="${id}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${f(sx)} ${f(sy)}"/></filter>`; return id; };
  const layerG = L => {
    if (!P.sinema) return `<g transform="${view(L.d)}">${L.svg}</g>`;
    const dof = L.d > 1 ? 7 * bul : L.d < .5 ? (.5 - L.d) * 16 * bul : 0, b0 = L.bulanik != null ? +L.bulanik : dof, sx = Math.min(30, b0 + Math.abs(vx) * .5 * Math.min(1.3, L.d + .2)), sy = b0;
    const g = `<g transform="${view(L.d)}">${L.svg}</g>`;
    return sx > .6 || sy > .6 ? `<g filter="url(#${blurId(sx, sy)})">${g}</g>` : g;
  };
  for (const L of layers.filter(L => L.d <= 1)) { o += layerG(L); if (P.sinema && pus && L.d < 1) o += `<rect width="${P.VW}" height="${P.VH}" fill="${pus}" opacity="${(yog * .32 * (1 - L.d)).toFixed(3)}"/>`; }
  // nesneler (arka), karakterler, nesneler (ön)
  const W1 = view(1); let back = '', mid = '', front = '';
  for (const n of sc.nesneler || []) { const Pp = P.props[n.id]; if (!Pp) continue; const T = `translate(${f(+n.x || 800)} ${f(pl.zemin - (+n.y || 0))}) scale(${((+n.olcek || 1) * (n.yon === 'sol' ? -1 : 1)).toFixed(3)} ${(+n.olcek || 1).toFixed(3)})`; back += `<g transform="${T}">${Pp.arka}</g>`; front += `<g transform="${T}">${Pp.on}</g>`; }
  const words = (m.masal.kelimeler || []);
  const actors = (sc.aktorler || []).slice().sort((a, b) => (+a.z || 0) - (+b.z || 0));
  for (const a of actors) {
    const C = P.chars[a.id]; if (!C) continue; const A = actorAt(P, sc, a, t);
    const mouth = mouthAt(words, a.id, sc, t);
    const bl = P.blinks[a.id] || []; const kirp = bl.some(b => t >= b && t < b + .14) ? 1 : 0;
    const s = AS * (+a.olcek || C.olcek || 1), dir = a.yon === 'sol' ? -1 : 1;
    const shadow = `<ellipse cx="0" cy="0" rx="${f((C.sk === 'insan' ? 50 : C.sk === 'kus' ? 30 : 120) * s)}" ry="${f(10 * s)}" fill="#000" opacity="0.18"/>`;
    mid += `<g transform="translate(${f(A.x)} ${f(pl.zemin - (+a.y || 0) - (A.dy || 0))})">${+a.y || A.dy > 20 ? '' : shadow}<g transform="${A.rot ? `rotate(${f(A.rot)}) ` : ''}scale(${f(dir * s * 100 / (A.sq || 1) ** .5) / 100} ${f(s * 100 * (A.sq || 1)) / 100})">${charSVG(C, { poz: A.poz, t: t + (a.id.length * .37), konus: mouth, kirp, ifade: a.ifade })}</g></g>`;
  }
  const IS = sc.isik || {}, sil = P.sinema && IS.siluet;
  if (sil) defs += `<filter id="sil"><feFlood flood-color="${IS.siluet_renk || '#1a110b'}"/><feComposite in2="SourceAlpha" operator="in"/></filter>`;
  if (P.sinema && AT.zemin_tur !== 'yok') mid += parcaciklar(P, sc, t, pl, AT.zemin_tur || 'toz');
  o += `<g transform="${W1}">${back}${sil ? `<g filter="url(#sil)">${mid}${front}</g>` : mid + front}</g>`;
  if (P.sinema && pus) o += `<rect width="${P.VW}" height="${P.VH}" fill="${pus}" opacity="${(yog * .05).toFixed(3)}"/>`;   // karakterler de havanın içinde
  for (const L of layers.filter(L => L.d > 1)) o += layerG(L);
  if (P.sinema) o += sinemaIsik(P, sc, t, AT, IS) + onGecis(P, sc, t, AT, blurId);
  if (defs) o = `<defs>${defs}</defs>` + o;
  // YÖNETMEN ışığı: göz en parlak yere gider — konuşan (yoksa ilk) karakterin üstü aydınlık, kenarlar kararır
  if (P.yonetmen) {
    const fa = (sc.aktorler || []).find(a => a.id === sc.konusan) || (sc.aktorler || []).find(a => P.chars[a.id]);
    let fx = P.VW / 2, fy = P.VH * .45;
    if (fa) { const A = actorAt(P, sc, fa, t), C = P.chars[fa.id], h = (C && C.sk === 'insan' ? 330 : C && C.sk === 'kus' ? 130 : 190) * AS * (+fa.olcek || (C && C.olcek) || 1) * .6;
      fx = P.VW / 2 + (A.x - cam.cx) * cam.z; fy = P.VH / 2 + (pl.zemin - (+fa.y || 0) - (A.dy || 0) - h - cam.cy) * cam.z; }
    fx = Math.max(P.VW * .15, Math.min(P.VW * .85, fx)); fy = Math.max(P.VH * .2, Math.min(P.VH * .7, fy));
    o += `<defs><radialGradient id="yns" gradientUnits="userSpaceOnUse" cx="${f(fx)}" cy="${f(fy)}" r="${f(Math.max(P.VW, P.VH) * .62)}"><stop offset="0.3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.38"/></radialGradient></defs><rect width="${P.VW}" height="${P.VH}" fill="url(#yns)"/>`;
  }
  return o;
}
function captionSVG(m, P, t) {
  const ws = m.masal.kelimeler || []; const w = ws.find(x => t >= x.s - .02 && t < (x.e + .3)); if (!w) return '';
  const grp = ws.filter(x => x.g === w.g && x.s <= t + .02); if (!grp.length) return '';
  const fs = 54, y = P.VH * .79; const cw = ch => fs * (/[MW]/.test(ch) ? .95 : /[A-ZÇĞİÖŞÜ]/.test(ch) ? .74 : /[ilıj.,'!:;|]/.test(ch) ? .32 : /[mw]/.test(ch) ? .92 : /[frt]/.test(ch) ? .45 : .64);
  const wl = s => [...s].reduce((a, c) => a + cw(c), 0); const sp = fs * .34;
  const lines = [[]]; let lw = 0; for (const x of grp) { const l = wl(x.w); if (lw + l > P.VW * .82 && lines[lines.length - 1].length) { lines.push([]); lw = 0; } lines[lines.length - 1].push(x); lw += l + sp; }
  let o = '';
  lines.forEach((L, li) => { const yy = y + (li - (lines.length - 1) / 2) * fs * 1.15;
    o += `<text x="${f(P.VW / 2)}" y="${f(yy)}" text-anchor="middle" xml:space="preserve" font-family="Poppins, 'DejaVu Sans', sans-serif" font-weight="700" font-size="${fs}" fill="#ffffff" stroke="#000" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${L.map(q => q.v ? `<tspan fill="#ffd23c">${esc(q.w)}</tspan>` : esc(q.w)).join(' ')}</text>`; });
  return o;
}
const CTA = { tr: 'BEĞEN · KAYDET · PAYLAŞ', en: 'LIKE · SAVE · SHARE', es: 'ME GUSTA · GUARDA · COMPARTE', pt: 'CURTA · SALVE · COMPARTILHE', de: 'LIKEN · SPEICHERN · TEILEN', fr: "J'AIME · ENREGISTRE · PARTAGE", ar: 'أعجبني · احفظ · شارك' };
function outroSVG(m, P, u) {
  const O = m.masal.kapanis || {}, k = eo(u / .5), VW = P.VW, VH = P.VH;
  const ic = (cx, ch, d) => `<g opacity="${eo((u - d) / .4).toFixed(2)}"><circle cx="${cx}" cy="${VH * .47}" r="54" fill="none" stroke="#c9a227" stroke-width="5"/><text x="${cx}" y="${VH * .47 + 20}" text-anchor="middle" font-family="'DejaVu Sans'" font-size="56" fill="#c9a227">${ch}</text></g>`;
  return `<rect width="${VW}" height="${VH}" fill="#0d0b09"/><g opacity="${k.toFixed(2)}"><rect x="${VW * .06}" y="${VH * .06}" width="${VW * .88}" height="${VH * .88}" fill="none" stroke="#c9a227" stroke-opacity=".55" stroke-width="3"/>`
    + (O.seri ? `<text x="${VW / 2}" y="${VH * .32}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="40" letter-spacing="10" fill="#c9a227">${esc(String(O.seri).toLocaleUpperCase('tr'))}</text>` : '')
    + (O.kanal ? `<text x="${VW / 2}" y="${VH * .39}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="84" fill="#fff">${esc(O.kanal)}</text>` : '')
    + ic(VW / 2 - 170, '♥', .5) + ic(VW / 2, '★', .65) + ic(VW / 2 + 170, '➦', .8)
    + `<text x="${VW / 2}" y="${VH * .56}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="34" letter-spacing="4" fill="#fff" fill-opacity=".85">${esc(CTA[m.masal.dil] || CTA.tr)}</text>`
    + `<circle cx="${VW / 2}" cy="${VH * .74}" r="${130 * eo((u - .6) / .8)}" fill="#c9a227"/></g>`;
}
export function masalFrame(m, P, t) {
  const VW = P.VW, VH = P.VH; const end = P.scenes.length ? P.scenes[P.scenes.length - 1].t1 : m.sec;
  const kap = m.masal.kapanis && (m.masal.kapanis.kanal || m.masal.kapanis.seri), outroT = m.masal.kapanis_t != null ? m.masal.kapanis_t : null;
  let body;
  if (kap && outroT != null && t >= outroT) body = outroSVG(m, P, t - outroT);
  else {
    const [sc, i] = sceneAt(P, t); body = masalScene(m, P, sc, t);
    // mekân değişiminde kısa kararma geçişi
    // mekân değişiminde daire (iris) açılışı: siyah perde ortadan büyüyen bir daireyle açılır
    const prev = P.scenes[i - 1]; if (prev && prev.mekan !== sc.mekan) { const k = eo((t - sc.t0) / .55); if (k < 1) { const R = Math.hypot(VW, VH) / 2 * k; body += `<path fill="#0b0806" fill-rule="evenodd" d="M0 0H${VW}V${VH}H0Z M${f(VW / 2 - R)} ${f(VH / 2)}a${f(R)} ${f(R)} 0 1 0 ${f(2 * R)} 0a${f(R)} ${f(R)} 0 1 0 ${f(-2 * R)} 0Z"/>`; } }
    if (i === 0 && t < .4) body += `<rect width="${VW}" height="${VH}" fill="#000" opacity="${(1 - t / .4).toFixed(2)}"/>`;
    if (m.masal.altyazi !== false) body += captionSVG(m, P, t);
    body += yaziKartlari(m, P, t, i);
  }
  if (m.masal.bant) { const bh = Math.round(Math.max(0, (VH - VW / 2.39) / 2)); if (bh > 4) body += `<rect width="${VW}" height="${bh}" fill="#000"/><rect y="${VH - bh}" width="${VW}" height="${bh}" fill="#000"/>`; }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${VW}" height="${VH}" viewBox="0 0 ${VW} ${VH}"><rect width="${VW}" height="${VH}" fill="#20160f"/>${body}</svg>`;
}

// kısa film yazıları: açılışta başlık kartı (ince, serif), son sahnede tek cümlelik kapanış sözü
function yaziKartlari(m, P, t, i) {
  const M = m.masal, VW = P.VW, VH = P.VH, fnt = "'Playfair Display', 'DejaVu Serif', serif"; let o = '';
  const A = M.acilis; if (A && A.baslik) { const a0 = +A.t0 || .8, a1 = +A.t1 || 4.4, k = Math.min(clamp((t - a0) / .9), clamp((a1 - t) / .9)); if (k > 0) {
    const fs = Math.round(VW * (VW > VH ? .052 : .085)), y = VH * (VW > VH ? .3 : .3);
    o += `<g opacity="${k.toFixed(2)}"><text x="${VW / 2}" y="${f(y)}" text-anchor="middle" font-family="${fnt}" font-weight="600" font-size="${fs}" letter-spacing="${Math.round(fs * .1)}" fill="#fbf5e6" stroke="#1d2412" stroke-opacity=".45" stroke-width="3" paint-order="stroke">${esc(String(A.baslik).toLocaleUpperCase('tr'))}</text>${A.alt ? `<text x="${VW / 2}" y="${f(y + fs * .75)}" text-anchor="middle" font-family="${fnt}" font-style="italic" font-size="${Math.round(fs * .32)}" fill="#efe6cf" opacity=".9">${esc(A.alt)}</text>` : ''}</g>`; } }
  const S = M.son_soz; if (S && S.metin) { const last = P.scenes[P.scenes.length - 1]; const s0 = S.t0 != null ? +S.t0 : (last ? last.t0 + 1 : 1e9), s1 = S.t1 != null ? +S.t1 : (M.kapanis_t != null ? M.kapanis_t - .2 : m.sec); const k = Math.min(clamp((t - s0) / .8), clamp((s1 - t) / .6));
    if (k > 0) { const fs = Math.round(VW * (VW > VH ? .026 : .045)); const bh = M.bant ? Math.max(0, (VH - VW / 2.39) / 2) : 0; o += `<text x="${VW / 2}" y="${f(VH - bh - (VW > VH ? fs * 1.6 : VH * .14))}" text-anchor="middle" font-family="${fnt}" font-style="italic" font-size="${fs}" fill="#f6efdf" opacity="${k.toFixed(2)}" stroke="#000" stroke-opacity=".35" stroke-width="1.5">${esc(S.metin)}</text>`; } }
  return o;
}

/* ---------------- kapak: en iyi kare + büyük başlık ---------------- */
export function coverSVG(m, P, t, baslik) {
  const alt = m.masal.altyazi; m.masal.altyazi = false; let svg = masalFrame(m, P, t); m.masal.altyazi = alt;
  const VW = P.VW, VH = P.VH, yatay = VW > VH; const words = String(baslik || '').toLocaleUpperCase(m.masal.dil === 'en' ? 'en' : 'tr').split(/\s+/).filter(Boolean);
  const wrap = mc => { const L = []; for (const w of words) { const l = L[L.length - 1]; if (l && (l + ' ' + w).length <= mc) L[L.length - 1] = l + ' ' + w; else L.push(w); } return L; };
  let mc = yatay ? 20 : 12, L = wrap(mc); while (L.length > (yatay ? 3 : 4) && mc < 40) L = wrap(++mc);   // başlık kesilmez: satır sayısı sığana dek genişlet
  const longest = Math.max(1, ...L.map(x => x.length)), fs = Math.round(Math.min(yatay ? 150 : 140, VW * .9 / (longest * .46)));
  const y0 = yatay ? VH * .16 : VH * .1;
  const txt = L.map((l, k) => `<text x="${VW / 2}" y="${f(y0 + (k + 1) * fs * 1.02)}" text-anchor="middle" font-family="'Bebas Neue', Anton, Poppins" font-size="${fs}" fill="${k === L.length - 1 ? '#ffd23c' : '#ffffff'}" stroke="#14100c" stroke-width="${Math.round(fs * .16)}" stroke-linejoin="round" paint-order="stroke">${esc(l)}</text>`).join('');
  return svg.replace(/<\/svg>$/, `<rect width="${VW}" height="${f(y0 + (L.length + .6) * fs)}" fill="#000" opacity=".28"/>${txt}</svg>`);
}

/* ---------------- karakter sayfası (Claude'un görsel denetimi ve kullanıcı onayı için) ---------------- */
export function sheetSVG(C, pozlar = null) {
  const poses = pozlar || (C.sk === 'insan' ? ['dur', 'yuru', 'konus', 'isaret', 'egil', 'otur'] : C.sk === 'kus' ? ['dur', 'yuru', 'uc', 'otur', 'egil', 'konus'] : ['dur', 'yuru', 'otur', 'yat', 'ulu', 'kizgin']);
  const cw = 360, chh = 420; let o = '';
  poses.forEach((p, i) => { const x = (i % 3) * cw + cw / 2, y = Math.floor(i / 3) * chh + chh - 60; const s = C.sk === 'insan' ? .9 : C.sk === 'kus' ? 1.5 : .95;
    o += `<rect x="${(i % 3) * cw + 6}" y="${Math.floor(i / 3) * chh + 6}" width="${cw - 12}" height="${chh - 12}" rx="14" fill="#eef0f3"/><line x1="${(i % 3) * cw + 20}" y1="${y}" x2="${(i % 3) * cw + cw - 20}" y2="${y}" stroke="#c3c8cf" stroke-width="3"/><g transform="translate(${x} ${y}) scale(${s})">${charSVG(C, { poz: p, t: .3, konus: p === 'konus' ? 1 : 0, ifade: p === 'kizgin' ? 'kizgin' : 'normal' })}</g><text x="${x}" y="${Math.floor(i / 3) * chh + 40}" text-anchor="middle" font-family="Poppins" font-size="26" fill="#555">${p}</text>`; });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cw * 3}" height="${chh * 2}" viewBox="0 0 ${cw * 3} ${chh * 2}"><rect width="100%" height="100%" fill="#fff"/>${o}</svg>`;
}
