// YouTube Stüdyosu "Yer tanıtımı": kullanıcının kendi klipleri (drone/telefon) dikey kırpılır, sahne sahne dizilir;
// üstüne kodla çizilen sarı başlıklar, konum etiketleri, sayaçlar, listeler, animasyonlu haritalar (OSM verisi) ve kelime altyazısı.
// Kareler: her sahnenin klip parçası JPEG dizisine çıkarılır (ffmpeg), SVG'de göreli yolla gömülür → rsvg-convert.
import fs from 'node:fs';
import path from 'node:path';

const W = 1080, H = 1920, FPS = 30, X = 0.28;   // X: sahne geçişi (çapraz geçiş + yakınlaşma)
const f = n => (Math.round(n * 10) / 10).toString();
const eo = x => { x = Math.max(0, Math.min(1, x)); return 1 - Math.pow(1 - x, 3); };
const back = x => { x = Math.max(0, Math.min(1, x)); const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let LANG = 'tr';
const up = s => String(s || '').toLocaleUpperCase(LANG);
const Y1 = '#ffd84d', Y2 = '#ffae00';

// sahne klip parçalarını çıkar (koşucuda): ffmpeg kesme + dikey kırpma + 30 fps JPEG dizisi
export async function geziFetch(m, work, run, fetchTo, FFMPEG) {
  const G = m.gezi; LANG = G.lang || 'tr';
  G.scenes.sort((a, b) => a.t0 - b.t0); G.scenes[0].t0 = 0; G.scenes.forEach((s, k) => { s.t1 = k + 1 < G.scenes.length ? G.scenes[k + 1].t0 : m.sec; });
  const files = {};
  for (const [id, url] of Object.entries(G.clips || {})) {
    if (!G.scenes.some(s => s.clip === id)) continue;
    const fl = path.join(work, `klip-${id}`); try { await fetchTo(url, fl); files[id] = fl; } catch (e) { console.error('Klip indirilemedi:', id, e.message); }
  }
  const probe = async fl => { try { return +String(await run(FFMPEG.replace(/ffmpeg(\.exe)?$/, 'ffprobe$1'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', fl])).trim() || 0; } catch { return 0; } };
  const dur = {}; for (const [id, fl] of Object.entries(files)) dur[id] = G.secs && G.secs[id] ? G.secs[id] : await probe(fl);
  for (const [k, s] of G.scenes.entries()) {
    s.n = 0; if (!s.clip || !files[s.clip] || (s.ov && s.ov.type === 'harita')) continue;
    const need = Math.min(30, (s.t1 - s.t0) + X + 0.1), D = dur[s.clip] || need;
    let cin = Math.max(0, +s.cin || 0); if (cin + need > D) cin = Math.max(0, D - need);
    const avail = Math.max(0.5, Math.min(need, D - cin)), slow = need / avail;   // kısa klip: ağır çekim
    const dir = path.join(work, `g${k}`); fs.mkdirSync(dir, { recursive: true });
    try {
      await run(FFMPEG, ['-v', 'error', '-y', '-ss', cin.toFixed(2), '-t', avail.toFixed(2), '-i', files[s.clip], '-an',
        '-vf', `${slow > 1.02 ? `setpts=${slow.toFixed(3)}*PTS,` : ''}fps=${FPS},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},eq=saturation=1.06:contrast=1.03`, '-q:v', '4', path.join(dir, '%05d.jpg')]);
      s.n = fs.readdirSync(dir).length; s.dir = `g${k}`;
    } catch (e) { console.error('Klip parçası çıkarılamadı, sahne', k + 1, e.message); }
  }
}

export function geziPrepare(m) {
  const G = m.gezi; LANG = G.lang || 'tr';
  const sc = G.scenes.slice().sort((a, b) => a.t0 - b.t0); sc[0].t0 = 0;
  sc.forEach((s, k) => { s.t1 = k + 1 < sc.length ? sc[k + 1].t0 : m.sec; });
  // kelimeler (altyazı): sahneye göre
  const words = []; (m.timeline || []).forEach(l => (l.w || []).forEach(w => words.push({ w: String(w[0]), t0: +w[1], t1: +w[2] })));
  words.forEach((w, i) => { if (words[i + 1]) w.t1 = Math.max(w.t1, Math.min(words[i + 1].t0, w.t0 + 1.2)); });
  return { scenes: sc, words };
}

/* ---------- harita ---------- */
const merc = ([lon, lat]) => [lon, -Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360)) * 180 / Math.PI];
function fit(bb, box) {   // bbox (lon/lat) → ölçek + öteleme (kutu: x,y,w,h)
  const [x0, y1] = merc([bb[0], bb[1]]), [x1, y0] = merc([bb[2], bb[3]]);
  const s = Math.min(box[2] / Math.max(1e-6, x1 - x0), box[3] / Math.max(1e-6, y1 - y0));
  return { s, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, bx: box[0] + box[2] / 2, by: box[1] + box[3] / 2 };
}
const lerpV = (a, b, u) => ({ s: Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * u), cx: a.cx + (b.cx - a.cx) * u, cy: a.cy + (b.cy - a.cy) * u, bx: a.bx, by: a.by });
const P = (v, p) => { const [x, y] = merc(p); return [v.bx + (x - v.cx) * v.s, v.by + (y - v.cy) * v.s]; };
const pathOf = (v, r) => r.map((p, i) => { const [x, y] = P(v, p); return `${i ? 'L' : 'M'}${f(x)},${f(y)}`; }).join('') + 'Z';
const lineOf = (v, r) => r.map((p, i) => { const [x, y] = P(v, p); return `${i ? 'L' : 'M'}${f(x)},${f(y)}`; }).join('');
const lenOf = (v, r) => { let L = 0; for (let i = 1; i < r.length; i++) { const a = P(v, r[i - 1]), b = P(v, r[i]); L += Math.hypot(b[0] - a[0], b[1] - a[1]); } return L; };
function pin(x, y, t, col = '#ff8a1e') {
  const pu = (t * 1.2) % 1;
  return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(16 + 46 * pu)}" fill="none" stroke="${col}" stroke-width="4" opacity="${f(0.8 * (1 - pu))}"/>`
    + `<g transform="translate(${f(x)} ${f(y)})"><path d="M0,0 C-8,-14 -26,-30 -26,-50 A26,26 0 1 1 26,-50 C26,-30 8,-14 0,0 Z" fill="${col}" stroke="#fff" stroke-width="4"/><circle cy="-50" r="10" fill="#fff"/></g>`;
}
const pill = (x, y, txt, size = 30, bg = '#0b1626', fg = '#ffffff') => { const w = String(txt).length * size * 0.56 + 36; return `<g transform="translate(${f(x)} ${f(y)})"><rect x="${f(-w / 2)}" y="${-size * 0.95}" width="${f(w)}" height="${f(size * 1.5)}" rx="${f(size * 0.4)}" fill="${bg}" fill-opacity="0.92" stroke="#ffffff" stroke-opacity="0.25" stroke-width="2"/><text y="${f(size * 0.12)}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="${size}" fill="${fg}">${esc(txt)}</text></g>`; };
// deniz adı için açık deniz noktası: son kadrajda karaya en az ~110 px uzak, odağa en yakın nokta (yoksa yazılmaz)
const unmerc = (v, x, y) => { const mx = v.cx + (x - v.bx) / v.s, my = v.cy + (y - v.by) / v.s; return [mx, (2 * Math.atan(Math.exp(-my * Math.PI / 180)) - Math.PI / 2) * 180 / Math.PI]; };
const inRing = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
function seaSpot(geo, v, box) {
  const land = (geo.shapes || []).flatMap(s => s.rings); if (!land.length) return null;
  const pts = []; land.forEach(r => r.forEach((p, i) => { if (i % 3 === 0) pts.push(P(v, p)); }));
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2; let best = null;
  // denizin yönü (Nominatim'den denizin orta noktası): adayları bu yöne göre seç
  let dir = null; if (geo.seaPt) { const [sx, sy] = P(v, geo.seaPt); const L = Math.hypot(sx - cx, sy - cy); if (L > 1) dir = [(sx - cx) / L, (sy - cy) / L]; }
  for (let gx = 0; gx <= 12; gx++) for (let gy = 0; gy <= 16; gy++) {
    const x = box[0] + 180 + (box[2] - 360) * gx / 12, y = box[1] + 40 + (box[3] - 80) * gy / 16; const ll = unmerc(v, x, y);
    if (land.some(r => inRing(ll, r))) continue;
    let dm = 1e9; for (const q of pts) { const dd = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (dd < dm) dm = dd; }
    if (dm < 110 * 110) continue;
    const dist = Math.hypot(x - cx, y - cy); const sc = dir ? dist * (2 - ((x - cx) * dir[0] + (y - cy) * dir[1]) / Math.max(1, dist)) ** 2 : dist; if (!best || sc < best.sc) best = { sc, ll };
  }
  return best ? best.ll : null;
}
function mapSVG(geo, u, d, t) {
  if (!geo) return `<rect width="${W}" height="${H}" fill="#0a1628"/>`;
  const box = [70, 520, W - 140, 1000];
  const A = fit(geo.wide || geo.focus, box), B = fit(geo.focus || geo.wide, box);
  const z = eo((u - 0.25) / 1.6), v = lerpV(A, B, z);
  let o = `<defs><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c1c33"/><stop offset="1" stop-color="#07101f"/></linearGradient><filter id="gl" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter></defs><rect width="${W}" height="${H}" fill="url(#sea)"/>`;
  o += `<g stroke="#ffffff" stroke-opacity="0.035" stroke-width="2">${Array.from({ length: 12 }, (_, i) => `<line x1="${i * 100}" y1="0" x2="${i * 100}" y2="${H}"/>`).join('')}${Array.from({ length: 20 }, (_, i) => `<line x1="0" y1="${i * 100}" x2="${W}" y2="${i * 100}"/>`).join('')}</g>`;
  const sh = r => (geo.shapes || []).filter(s => s.role === r);
  for (const s of sh('ulke2')) { o += `<path d="${s.rings.map(r => pathOf(v, r)).join('')}" fill="#112038" stroke="#2c4566" stroke-width="2" stroke-dasharray="10 8" stroke-linejoin="round"/>`;
    const bb = s.rings[0]; if (bb) { let cx = 0, cy = 0; bb.forEach(p => { const q = P(v, p); cx += q[0]; cy += q[1]; }); cx /= bb.length; cy /= bb.length; if (cx > 80 && cx < W - 80 && cy > 520 && cy < 1520) o += `<text x="${f(cx)}" y="${f(cy)}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="30" letter-spacing="6" fill="#6f8db3" opacity="${f(eo((u - 0.4) / 0.6))}">${esc(up(s.name))}</text>`; } }
  for (const s of sh('ulke')) o += `<path d="${s.rings.map(r => pathOf(v, r)).join('')}" fill="#13253f" stroke="#3b5f8c" stroke-width="3" stroke-linejoin="round"/>`;
  for (const s of sh('komsu')) { const a = eo((u - 0.9) / 0.6); o += `<path d="${s.rings.map(r => pathOf(v, r)).join('')}" fill="#1c3a63" fill-opacity="${f(a)}" stroke="#6fa8ff" stroke-opacity="${f(0.7 * a)}" stroke-width="3"/>`; }
  for (const s of sh('odak')) { const a = eo((u - 0.6) / 0.6), dd = s.rings.map(r => pathOf(v, r)).join('');
    o += `<path d="${dd}" fill="none" stroke="#4fc3ff" stroke-width="14" opacity="${f(0.5 * a)}" filter="url(#gl)"/><path d="${dd}" fill="#2a6fd6" fill-opacity="${f(0.55 * a)}" stroke="#8fd8ff" stroke-width="4" stroke-opacity="${f(a)}"/>`; }
  // komşu adları
  for (const s of sh('komsu')) { const r = s.rings[0]; if (!r) continue; let cx = 0, cy = 0; r.forEach(p => { const q = P(v, p); cx += q[0]; cy += q[1]; }); cx /= r.length; cy /= r.length; if (cx < 60 || cx > W - 60 || cy < 560 || cy > 1560) continue;
    o += `<text x="${f(cx)}" y="${f(cy)}" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="34" fill="#cfe3ff" opacity="${f(eo((u - 1.1) / 0.5))}">${esc(up(s.name))}</text>`; }
  if (geo.route && geo.route.coords && geo.route.coords.length > 1) {
    const r = geo.route.coords, L = lenOf(v, r), p = eo((u - 0.9) / Math.max(0.8, d - 1.6)), dl = lineOf(v, r);
    o += `<path d="${dl}" fill="none" stroke="#ffb020" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" opacity="0.35" filter="url(#gl)" stroke-dasharray="${f(L)}" stroke-dashoffset="${f(L * (1 - p))}"/>`
      + `<path d="${dl}" fill="none" stroke="#ffb020" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${f(L)}" stroke-dashoffset="${f(L * (1 - p))}"/>`;
  }
  if (geo.path && geo.path.coords.length > 1) {   // tarihî/tematik güzergâh: yumuşak eğri, kervan çizgisi, duraklar
    const pts = geo.path.coords.map(p => P(v, p)); let dd = `M${f(pts[0][0])},${f(pts[0][1])}`;
    for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      dd += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`; }
    let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); L *= 1.08;
    const p = eo((u - 0.7) / Math.max(1, Math.min(2.2, d - 1.4)));
    o += `<path d="${dd}" fill="none" stroke="#f2c46b" stroke-width="22" stroke-linecap="round" opacity="0.3" filter="url(#gl)" stroke-dasharray="${f(L)}" stroke-dashoffset="${f(L * (1 - p))}"/>`
      + `<mask id="pm"><path d="${dd}" fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round" stroke-dasharray="${f(L)}" stroke-dashoffset="${f(L * (1 - p))}"/></mask>`
      + `<path d="${dd}" fill="none" stroke="#f2c46b" stroke-width="8" stroke-linecap="round" stroke-dasharray="22 14" stroke-dashoffset="${f(-t * 40)}" mask="url(#pm)"/>`;
    geo.path.cities.forEach((c, i) => { const [x, y] = P(v, [c.lon, c.lat]); const a = eo((u - 0.7 - p * 0 - (i / Math.max(1, geo.path.cities.length - 1)) * Math.max(1, Math.min(2.2, d - 1.4))) / 0.35);
      if (a <= 0 || geo.points.some(q => q.role === 'hedef' && Math.abs(q.lon - c.lon) + Math.abs(q.lat - c.lat) < 0.15)) return;
      o += `<g opacity="${f(a)}"><circle cx="${f(x)}" cy="${f(y)}" r="11" fill="#f2c46b" stroke="#0b1626" stroke-width="4"/><text x="${f(x)}" y="${f(y - 22)}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="26" fill="#f6e2b5" stroke="#07101f" stroke-width="6" paint-order="stroke">${esc(up(c.name))}</text></g>`; });
    if (geo.path.name) {   // güzergâh adı: en uzun bölümün ortasında, çizginin altında
      let bi = 0, bl = -1; for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); if (l > bl) { bl = l; bi = i; } }
      const mx = (pts[bi][0] + pts[bi + 1][0]) / 2, my = (pts[bi][1] + pts[bi + 1][1]) / 2, k = eo((u - 1.4) / 0.5);
      if (k > 0) o += `<g opacity="${f(k)}">${pill(Math.max(200, Math.min(W - 200, mx)), Math.max(600, Math.min(1480, my + 70)), up(geo.path.name), 34, '#3a2a0c', '#ffd98a')}</g>`; }
  }
  if (geo.sea && geo._sea !== false) { if (geo._sea === undefined) geo._sea = seaSpot(geo, B, box) || false; } if (geo.sea && geo._sea) { const [sx, sy] = P(v, geo._sea);
    o += `<text x="${f(Math.max(260, Math.min(W - 260, sx)))}" y="${f(Math.max(560, Math.min(1500, sy)))}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="52" letter-spacing="22" fill="#9cc4ff" opacity="${f(0.55 * eo((u - 0.3) / 0.8))}">${esc(up(geo.sea))}</text>`; }
  for (const pt of geo.points || []) { const [x, y] = P(v, [pt.lon, pt.lat]); const a = eo((u - (pt.role === 'hedef' ? 1.0 : 0.6)) / 0.4); if (a <= 0) continue;
    if (pt.role === 'nokta') { o += `<g opacity="${f(a)}"><circle cx="${f(x)}" cy="${f(y)}" r="10" fill="#ffffff" stroke="#4fc3ff" stroke-width="5"/>${pill(x, y + 50, up(pt.name), 24)}</g>`; continue; }
    o += `<g opacity="${f(a)}">${pt.role === 'bas' ? `<circle cx="${f(x)}" cy="${f(y)}" r="14" fill="#fff" stroke="#ffb020" stroke-width="6"/>` : pin(x, y, t)}${pill(x, y + (pt.role === 'bas' ? 62 : 58), up(pt.name), 30)}</g>`; }
  // başlık
  const a = eo(u / 0.45);
  if (geo.title) o += `<g opacity="${f(a)}" transform="translate(0 ${f(30 * (1 - a))})"><text x="${W / 2}" y="330" text-anchor="middle" font-family="Anton" font-size="118" letter-spacing="2" fill="#ffffff" stroke="#07101f" stroke-width="8" paint-order="stroke">${esc(up(geo.title))}</text></g>`;
  if (geo.route && geo.route.km) { const k = eo((u - 1.0) / 0.5); o += `<g opacity="${f(k)}"><text x="${W / 2}" y="${geo.title ? 455 : 330}" text-anchor="middle" font-family="Anton" font-size="96" fill="${Y2}" stroke="#07101f" stroke-width="7" paint-order="stroke">${esc(Math.round(geo.route.km * (0.4 + 0.6 * k)))} KM</text></g>`; }
  if (geo.sub) o += `<text x="${W / 2}" y="${geo.route && geo.route.km ? 520 : 400}" text-anchor="middle" font-family="Poppins" font-weight="600" font-size="34" fill="#cfe3ff" opacity="${f(eo((u - 0.3) / 0.5))}">${esc(geo.sub)}</text>`;
  o += `<text x="${W - 30}" y="${H - 28}" text-anchor="end" font-family="Poppins" font-size="20" fill="#ffffff" opacity="0.35">© OpenStreetMap</text>`;
  return o;
}

/* ---------- çekim üstü öğeler ---------- */
const shadowText = (x, y, txt, size, fill, o = {}) => `<text x="${f(x)}" y="${f(y)}" text-anchor="${o.anchor || 'middle'}" font-family="${o.font || 'Anton'}" font-size="${size}"${o.ls ? ` letter-spacing="${o.ls}"` : ''} fill="#000" opacity="0.45" transform="translate(5 7)">${esc(txt)}</text><text x="${f(x)}" y="${f(y)}" text-anchor="${o.anchor || 'middle'}" font-family="${o.font || 'Anton'}" font-size="${size}"${o.ls ? ` letter-spacing="${o.ls}"` : ''} fill="${fill}" stroke="#1d1300" stroke-width="${o.sw == null ? 5 : o.sw}" paint-order="stroke">${esc(txt)}</text>`;
const yGrad = `<defs><linearGradient id="yg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${Y1}"/><stop offset="1" stop-color="${Y2}"/></linearGradient></defs>`;
function fitSize(txt, base, maxW, k = 0.5) { return Math.min(base, Math.floor(maxW / Math.max(1, String(txt).length * k))); }
function overlay(s, u, d) {
  const ov = s.ov || {}; let o = '';
  if (ov.type === 'baslik' || ov.type === 'soru') {
    const p = back(u / 0.32), txt = up(ov.text), size = fitSize(txt, ov.type === 'soru' ? 140 : 128, W - 120, 0.48);
    const y = ov.type === 'soru' ? 880 : 430;
    if (ov.type === 'soru') o += `<rect width="${W}" height="${H}" fill="#000" opacity="${f(0.5 * eo(u / 0.6))}"/>`;
    o += yGrad + `<g transform="translate(${W / 2} ${y}) scale(${f(0.55 + 0.45 * p)}) translate(${-W / 2} ${-y})" opacity="${f(eo(u / 0.18))}">${shadowText(W / 2, y, txt, size, 'url(#yg)')}</g>`;
    if (ov.sub) { const a = eo((u - 0.25) / 0.3); o += `<g opacity="${f(a)}">${pill(W / 2, y + (ov.type === 'soru' ? 110 : 88), ov.sub, 32, '#111111')}</g>`; }
  } else if (ov.type === 'etiket') {
    const a = eo(u / 0.4), txt = up(ov.text), size = fitSize(txt, 74, W - 120, 0.5);
    o += `<g opacity="${f(a)}" transform="translate(0 ${f(-24 * (1 - a))})">${shadowText(W / 2, 380, txt, size, '#ffffff', { font: 'Bebas Neue', ls: 6, sw: 0 })}</g>`;
  } else if (ov.type === 'sayi') {
    const p = eo(u / 1.2), v = ov.value * p, dec = Math.abs(ov.value) < 100 && ov.value % 1 ? 1 : 0;
    const num = (ov.prefix || '') + v.toLocaleString(LANG === 'tr' ? 'tr-TR' : LANG, { maximumFractionDigits: dec, minimumFractionDigits: dec }) + (ov.unit ? ' ' + up(ov.unit) : '');
    const size = fitSize(num, 124, W - 120, 0.5);
    o += yGrad + `<g opacity="${f(eo(u / 0.2))}">${shadowText(W / 2, 450, num, size, 'url(#yg)')}</g>`;
    if (ov.sub) o += `<g opacity="${f(eo((u - 0.3) / 0.3))}">${shadowText(W / 2, 520, up(ov.sub), 46, '#ffffff', { font: 'Bebas Neue', ls: 3, sw: 0 })}</g>`;
  } else if (ov.type === 'liste') {
    let y = 330;
    if (ov.title) { o += `<g opacity="${f(eo(u / 0.3))}">${shadowText(60, y, up(ov.title), 58, '#ffffff', { anchor: 'start', font: 'Bebas Neue', ls: 3, sw: 0 })}</g>`; y += 40; }
    const step = Math.min(0.45, Math.max(0.2, (d - 0.8) / Math.max(1, ov.items.length)));
    ov.items.forEach((it, i) => {
      const a = eo((u - 0.1 - i * step) / 0.3); if (a <= 0) return; const yy = y + i * 132, x = 50 - 60 * (1 - a);
      o += `<g opacity="${f(a)}" transform="translate(${f(x)} ${yy}) scale(1.28)"><rect width="540" height="88" rx="14" fill="#0f1a10" fill-opacity="0.8" stroke="#d8c48a" stroke-opacity="0.35" stroke-width="2"/>`
        + `<circle cx="46" cy="44" r="28" fill="#3d7a3f" stroke="#e8d9a8" stroke-width="3"/><path d="M34,52 C34,34 48,28 60,30 C60,44 52,56 34,52 Z M36,54 L50,40" fill="#d7f0c2" stroke="#244d25" stroke-width="2"/>`
        + `<text x="92" y="${it.s ? 44 : 58}" font-family="Bebas Neue" font-size="44" letter-spacing="2" fill="#ffffff">${esc(up(it.t))}</text>${it.s ? `<text x="92" y="74" font-family="Poppins" font-style="italic" font-size="22" fill="#e0d8b8">${esc(it.s)}</text>` : ''}</g>`;
    });
  }
  return o;
}

/* ---------- altyazı: kelime kelime; vurgu kelimesi büyük sarı, önceki iki kelime üstünde küçük ---------- */
function caption(Pp, s, t) {
  const MAP = s.ov && s.ov.type === 'harita';
  const w = Pp.words.find(x => t >= x.t0 - 0.03 && t < x.t1); if (!w) return '';
  const clean = x => x.replace(/[*_"“”«»()]/g, '');
  const v = (s.vurgu || '').toLocaleLowerCase(LANG), isV = v && clean(w.w).toLocaleLowerCase(LANG).replace(/[.,!?…:;]/g, '').startsWith(v.split(/\s+/)[0]);
  const pop = eo((t - w.t0 + 0.04) / 0.1), y = MAP ? 1680 : 1300;
  if (isV) {
    const i = Pp.words.indexOf(w), pre = Pp.words.slice(Math.max(0, i - 2), i).filter(x => w.t0 - x.t0 < 1.4).map(x => clean(x.w)).join(' ');
    return yGrad + (pre ? `<text x="${W / 2}" y="${y - 96}" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="50" fill="#fff" stroke="#000" stroke-opacity="0.55" stroke-width="8" paint-order="stroke">${esc(pre)}</text>` : '')
      + `<g transform="translate(${W / 2} ${y}) scale(${f(0.7 + 0.3 * back((t - w.t0) / 0.18))})">${shadowText(0, 30, clean(w.w), fitSize(w.w, 120, W - 140, 0.5), 'url(#yg)', { font: 'Anton' })}</g>`;
  }
  return `<g transform="translate(${W / 2} ${y}) scale(${f(0.85 + 0.15 * pop)})"><text text-anchor="middle" y="18" font-family="Poppins" font-weight="800" font-size="58" fill="#ffffff" stroke="#000" stroke-opacity="0.6" stroke-width="9" paint-order="stroke">${esc(clean(w.w))}</text></g>`;
}

const frameOf = (s, u) => s.n ? `${s.dir}/${String(Math.min(s.n, Math.max(1, Math.floor(u * FPS) + 1))).padStart(5, '0')}.jpg` : null;
function shot(s, u, d, t) {
  if (s.ov && s.ov.type === 'harita') return mapSVG(s.geo, u, d, t);
  const fr = frameOf(s, u); if (!fr) return `<rect width="${W}" height="${H}" fill="#0d0d10"/>`;
  const z = 1 + 0.045 * (u / Math.max(1, d)) + 0.07 * (1 - eo(u / 0.35));   // yavaş yakınlaşma + girişte kısa itme
  return `<g transform="translate(${W / 2} ${H / 2}) scale(${z.toFixed(4)}) translate(${-W / 2} ${-H / 2})"><image width="${W}" height="${H}" href="${fr}" xlink:href="${fr}" preserveAspectRatio="xMidYMid slice"/></g>`
    + `<defs><linearGradient id="shd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.35"/><stop offset="0.25" stop-color="#000" stop-opacity="0"/><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#shd)"/>`;
}

export function geziFrame(m, Pp, t) {
  const G = m.gezi; const sc = Pp.scenes;
  let k = 0; for (let i = 0; i < sc.length; i++) if (sc[i].t0 <= t + 1e-6) k = i;
  const s = sc[k], u = t - s.t0, d = s.t1 - s.t0;
  let o = shot(s, u, d, t);
  if (k > 0 && u < X) { const p = sc[k - 1], pu = t - p.t0; o = shot(p, pu, p.t1 - p.t0, t) + `<g opacity="${f(eo(u / X))}">${o}</g>`; }
  if (!(s.ov && s.ov.type === 'harita')) o += overlay(s, u, d);
  if (m.captions !== false) o += caption(Pp, s, t);
  if (G.day && G.series) o += `<g opacity="0.9"><rect x="40" y="60" width="${f(String(G.day).length * 20 + 120)}" height="52" rx="12" fill="${Y2}"/><text x="${f(40 + (String(G.day).length * 20 + 120) / 2)}" y="97" text-anchor="middle" font-family="Anton" font-size="34" fill="#1d1300">${esc((({ tr: 'GÜN', en: 'DAY', es: 'DÍA', pt: 'DIA', de: 'TAG', fr: 'JOUR' })[LANG] || 'GÜN') + ' ' + G.day)}</text></g>`;
  if (G.handle) o += `<text x="${W / 2}" y="${H - 70}" text-anchor="middle" font-family="Poppins" font-weight="600" font-size="28" fill="#fff" opacity="0.55">${esc(G.handle)}</text>`;
  const fade = t > m.sec - 0.6 ? Math.min(1, (t - (m.sec - 0.6)) / 0.6) : 0;
  if (fade > 0) o += `<rect width="${W}" height="${H}" fill="#000" opacity="${f(fade)}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${o}</svg>`;
}
