// Kukla Stüdyosu: kodla çizilen parçalı (kukla) 2D karakterler — tek kaynak.
// Tarayıcıda canlı önizleme (editör) ve GitHub Actions'taki video render'ı (render/kukla/render.mjs) aynı kodu kullanır.
// Karakter = parametreler (spec) + anlık durum (state: ağız şekli, göz kırpma, bakış, baş eğimi, kollar).
// Ağız şekilleri Rhubarb Lip Sync'in 9 şeklidir: A (m-b-p, kapalı), B (dişler, k-s-t), C (açık, e), D (çok açık, a),
// E (yuvarlak, o), F (büzük, u-v), G (f-v: üst dişler alt dudakta), H (l: dil yukarı), X (dinlenme).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KuklaChar = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const OUT = '#2b2835';
  const OPTIONS = {
    age: { cocuk: 'Çocuk', genc: 'Genç', orta: 'Orta yaş', yasli: 'Yaşlı' },
    build: { zayif: 'Zayıf', normal: 'Normal', iri: 'İri' },
    head: { yuvarlak: 'Yuvarlak', oval: 'Oval', genis: 'Geniş' },
    hair: { kisa: 'Kısa', daginik: 'Dağınık', kivircik: 'Kıvırcık', kakul: 'Kâküllü', uzun: 'Uzun', atkuyrugu: 'At kuyruğu', topuz: 'Topuz', yanlar: 'Yanları var (üstü açık)', kel: 'Kel' },
    eyes: { yuvarlak: 'Yuvarlak', badem: 'Badem', kucuk: 'Küçük' },
    brows: { normal: 'Normal', kalin: 'Kalın', ince: 'İnce' },
    mustache: { yok: 'Yok', ince: 'İnce', kalin: 'Kalın', pala: 'Pala' },
    beard: { yok: 'Yok', kirli: 'Kirli sakal', kisa: 'Kısa sakal', uzun: 'Uzun sakal' },
    glasses: { yok: 'Yok', yuvarlak: 'Yuvarlak', kare: 'Köşeli', gunes: 'Güneş gözlüğü' },
    hat: { yok: 'Yok', kasket: 'Kasket', bere: 'Bere', baret: 'Baret', basortusu: 'Başörtüsü', fotr: 'Fötr şapka', asci: 'Aşçı şapkası' },
    outfit: { tulum: 'İş tulumu', onluk: 'İş önlüğü', gomlek: 'Gömlek + pantolon', takim: 'Takım elbise', kazak: 'Kazak', tisort: 'Tişört', doktor: 'Doktor önlüğü', forma: 'Okul forması', elbise: 'Elbise' },
  };
  // Hikâye anlatımında sahneye göre değişen ifade, jest ve eldeki nesne
  const EXPRS = { normal: 'Normal', mutlu: 'Mutlu', gururlu: 'Gururlu / kendinden emin', kizgin: 'Kızgın', saskin: 'Şaşkın', korkmus: 'Korkmuş', uzgun: 'Üzgün', terli: 'Terlemiş / gergin', utangac: 'Utangaç (yanaklar kızarık)', kizarmis: 'Yüzü kıpkırmızı (öfke, acı, sıcak)' };
  const GESTURES = { yok: 'Yok', isaret: 'İşaret ediyor', el_salla: 'El sallıyor', eller_belde: 'Eller belde', dusunme: 'Düşünüyor (el çenede)', el_agizda: 'Eli ağzında (şaşkın)', omuz_silk: 'Omuz silkiyor', sevinc: 'İki kol havada (sevinç)', yumruk: 'Yumruk sallıyor (öfke)', tutma: 'Elindekini gösteriyor' };
  const PROPS = { yok: 'Yok', cay: 'Çay bardağı', kahve: 'Kahve fincanı', telefon: 'Telefon', kitap: 'Kitap / defter', anahtar: 'İngiliz anahtarı', canta: 'Çanta', tesbih: 'Tesbih', mikrofon: 'Mikrofon', kalem: 'Kalem', simit: 'Simit' };
  const DEFAULT = {
    skin: '#f3cda6', age: 'genc', build: 'normal', head: 'yuvarlak', height: 1,
    hair: 'kisa', hair_color: '#2a211c', eyes: 'yuvarlak', eye_color: '#2b2835', brows: 'normal',
    mustache: 'yok', beard: 'yok', glasses: 'yok', glasses_color: '#2b2835',
    hat: 'yok', hat_color: '#c0392b',
    outfit: 'tulum', top_color: '#e67e22', bottom_color: '#34495e', accent_color: '#2b2835', shoes_color: '#2b2835',
    cheeks: true, mole: false,
    head_mode: 'cizim', photo_head: null,   // 'foto': gerçek fotoğraf kafa (Koca Kafalar tarzı büyük kafa)
  };
  const COLORS = /^#[0-9a-f]{6}$/i;
  const n01 = v => { v = +v; return isFinite(v) ? Math.max(0, Math.min(1, +v.toFixed(4))) : null; };
  function cleanHead(h) {
    if (!h || typeof h !== 'object' || !/^(r2:)?podcast\/kukla-kafa\/[\w.-]+\.png$/.test(String(h.path || ''))) return null;
    const o = { path: String(h.path), w: Math.max(1, Math.min(4000, Math.round(+h.w) || 0)), h: Math.max(1, Math.min(4000, Math.round(+h.h) || 0)) };
    for (const k of ['mx', 'my', 'mw', 'chin', 'face_w']) { o[k] = n01(h[k]); if (o[k] == null) return null; }
    o.eyes = (Array.isArray(h.eyes) ? h.eyes : []).slice(0, 2).map(e => (Array.isArray(e) ? e : []).slice(0, 4).map(n01)).filter(e => e.length === 4 && e.every(x => x != null));
    o.skin = COLORS.test(String(h.skin || '')) ? String(h.skin).toLowerCase() : '#e0b090';
    if (o.mw < 0.01 || o.face_w < 0.05) return null;
    return o;
  }
  function clean(s) {
    const o = Object.assign({}, DEFAULT);
    s = s || {};
    for (const k of Object.keys(DEFAULT)) {
      const v = s[k];
      if (v == null) continue;
      if (OPTIONS[k]) { if (OPTIONS[k][v]) o[k] = v; }
      else if (/color|skin/.test(k)) { if (COLORS.test(String(v))) o[k] = String(v).toLowerCase(); }
      else if (k === 'height') { const n = +v; if (isFinite(n)) o[k] = Math.max(0.85, Math.min(1.12, n)); }
      else if (typeof DEFAULT[k] === 'boolean') o[k] = !!v;
      else if (k === 'head_mode') o[k] = v === 'foto' ? 'foto' : 'cizim';
      else if (k === 'photo_head') o[k] = cleanHead(v);
    }
    return o;
  }
  const f = n => (Math.round(n * 10) / 10).toString();
  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(k < 1 ? v * k : v + (255 - v) * (k - 1)))));
    return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  }
  const E = (cx, cy, rx, ry, a) => `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" ${a || ''}/>`;
  const C = (cx, cy, r, a) => `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" ${a || ''}/>`;
  const R = (x, y, w, h, r, a) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(r)}" ${a || ''}/>`;
  const Pth = (d, a) => `<path d="${d}" ${a || ''}/>`;
  const L = (x1, y1, x2, y2, a) => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ${a || ''}/>`;
  const fill = (c, w) => `fill="${c}" stroke="${OUT}" stroke-width="${w == null ? 6 : w}" stroke-linejoin="round"`;

  /* ---------------- ağız (u: yarım genişlik) ---------------- */
  function mouth(shape, mx, my, u) {
    const dark = '#4a1f24', lip = '#b5524e', teeth = '#fbf7ef', tongue = '#e07a80', sw = u * 0.13;
    const lw = `stroke="${OUT}" stroke-width="${f(sw)}" stroke-linejoin="round"`;
    // yarım elips (alt yarı) yolu
    const lowerHalf = (cx, cy, rx, ry) => `M${f(cx - rx)},${f(cy)} A${f(rx)},${f(ry)} 0 0 0 ${f(cx + rx)},${f(cy)} Z`;
    const upperHalf = (cx, cy, rx, ry) => `M${f(cx - rx)},${f(cy)} A${f(rx)},${f(ry)} 0 0 1 ${f(cx + rx)},${f(cy)} Z`;
    switch (shape) {
      case 'A': return L(mx - u * 0.85, my, mx + u * 0.85, my, `stroke="${OUT}" stroke-width="${f(u * 0.2)}" stroke-linecap="round"`);
      case 'B': return R(mx - u * 0.85, my - u * 0.22, u * 1.7, u * 0.5, u * 0.2, `fill="${dark}" ${lw}`) + R(mx - u * 0.68, my - u * 0.13, u * 1.36, u * 0.15, 2, `fill="${teeth}"`);
      case 'C': case 'H': return E(mx, my + u * 0.08, u * 0.8, u * 0.5, `fill="${dark}" ${lw}`)
        + Pth(upperHalf(mx, my - u * 0.12, u * 0.6, u * 0.22), `fill="${teeth}"`)
        + (shape === 'H' ? E(mx, my + u * 0.08, u * 0.32, u * 0.24, `fill="${tongue}"`) : Pth(lowerHalf(mx, my + u * 0.28, u * 0.48, u * 0.22).replace('0 0 0', '0 0 0'), `fill="${tongue}"`));
      case 'D': return E(mx, my + u * 0.2, u * 0.95, u * 0.7, `fill="${dark}" ${lw}`)
        + Pth(upperHalf(mx, my - u * 0.18, u * 0.72, u * 0.24), `fill="${teeth}"`)
        + Pth(lowerHalf(mx, my + u * 0.55, u * 0.58, u * 0.28), `fill="${tongue}"`);
      case 'E': return E(mx, my + u * 0.08, u * 0.55, u * 0.52, `fill="${dark}" ${lw}`) + Pth(lowerHalf(mx, my + u * 0.32, u * 0.36, u * 0.2), `fill="${tongue}"`);
      case 'F': return E(mx, my + u * 0.02, u * 0.36, u * 0.32, `fill="${lip}" ${lw}`) + E(mx, my + u * 0.02, u * 0.15, u * 0.14, `fill="${dark}"`);
      case 'G': return R(mx - u * 0.8, my - u * 0.2, u * 1.6, u * 0.5, u * 0.2, `fill="${dark}" ${lw}`) + R(mx - u * 0.62, my - u * 0.12, u * 1.24, u * 0.24, 2, `fill="${teeth}"`)
        + Pth(`M${f(mx - u * 0.66)},${f(my + u * 0.2)} Q${f(mx)},${f(my + u * 0.42)} ${f(mx + u * 0.66)},${f(my + u * 0.2)}`, `fill="none" stroke="${lip}" stroke-width="${f(u * 0.16)}" stroke-linecap="round"`);
      default: // X: dinlenme (hafif gülümseme)
        return Pth(`M${f(mx - u * 0.75)},${f(my - u * 0.05)} Q${f(mx)},${f(my + u * 0.38)} ${f(mx + u * 0.75)},${f(my - u * 0.05)}`, `fill="none" stroke="${OUT}" stroke-width="${f(u * 0.16)}" stroke-linecap="round"`);
    }
  }

  /* ---------------- kafa (merkez 0,0; R yarıçap) ---------------- */
  function headSVG(s, st, dir) {
    const Rh = 150, rx = s.head === 'oval' ? Rh * 0.9 : s.head === 'genis' ? Rh * 1.1 : Rh, ry = s.head === 'oval' ? Rh * 1.1 : Rh * 1.02;
    const skin = s.skin, hair = s.hair_color, sd = shade(skin, 0.86);
    let back = '', front = '';
    // arkada kalan saç / başörtüsü
    if (s.hat === 'basortusu') back += Pth(`M${-rx * 1.18},${ry * 0.1} C${-rx * 1.3},${-ry * 1.5} ${rx * 1.3},${-ry * 1.5} ${rx * 1.18},${ry * 0.1} C${rx * 1.25},${ry * 0.9} ${rx * 0.8},${ry * 1.35} 0,${ry * 1.4} C${-rx * 0.8},${ry * 1.35} ${-rx * 1.25},${ry * 0.9} ${-rx * 1.18},${ry * 0.1} Z`, fill(s.hat_color));
    else if (s.hair === 'uzun') back += Pth(`M${-rx * 1.08},${-ry * 0.2} C${-rx * 1.2},${ry * 0.8} ${-rx * 1.15},${ry * 1.45} ${-rx * 0.7},${ry * 1.5} L${rx * 0.7},${ry * 1.5} C${rx * 1.15},${ry * 1.45} ${rx * 1.2},${ry * 0.8} ${rx * 1.08},${-ry * 0.2} Z`, fill(hair));
    else if (s.hair === 'atkuyrugu') back += E(-dir * rx * 1.05, ry * 0.15, rx * 0.28, ry * 0.62, fill(hair));
    else if (s.hair === 'topuz') back += C(0, -ry * 1.08, rx * 0.36, fill(hair));
    // kulaklar + yüz
    let face = '';
    if (s.hat !== 'basortusu') face += E(-rx * 0.98, ry * 0.12, 26, 32, fill(skin)) + E(rx * 0.98, ry * 0.12, 26, 32, fill(skin));
    face += E(0, 0, rx, ry, fill(skin));
    const ex = st.expr || 'normal', T = st.t || 0;
    if (ex === 'kizarmis' || ex === 'kizgin') face += E(0, ry * 0.12, rx * 0.93, ry * 0.86, `fill="#e8412c" fill-opacity="${ex === 'kizarmis' ? 0.5 : 0.16}"`);
    if (s.age === 'yasli') face += Pth(`M${-rx * 0.35},${-ry * 0.52} Q0,${-ry * 0.58} ${rx * 0.35},${-ry * 0.52} M${-rx * 0.28},${-ry * 0.44} Q0,${-ry * 0.5} ${rx * 0.28},${-ry * 0.44}`, `fill="none" stroke="${sd}" stroke-width="5" stroke-linecap="round"`);
    // sakal (ağızdan önce, ağız üstte kalır)
    if (s.beard === 'kirli') face += Pth(`M${-rx * 0.86},${ry * 0.2} C${-rx * 0.8},${ry * 0.95} ${rx * 0.8},${ry * 0.95} ${rx * 0.86},${ry * 0.2} C${rx * 0.5},${ry * 0.55} ${-rx * 0.5},${ry * 0.55} ${-rx * 0.86},${ry * 0.2} Z`, `fill="${hair}" opacity="0.28"`);
    else if (s.beard === 'kisa' || s.beard === 'uzun') { const by = s.beard === 'uzun' ? ry * 1.45 : ry * 1.12; face += Pth(`M${-rx * 0.92},${ry * 0.05} C${-rx * 0.95},${ry * 0.8} ${-rx * 0.45},${by} 0,${by} C${rx * 0.45},${by} ${rx * 0.95},${ry * 0.8} ${rx * 0.92},${ry * 0.05} C${rx * 0.6},${ry * 0.42} ${rx * 0.3},${ry * 0.38} 0,${ry * 0.38} C${-rx * 0.3},${ry * 0.38} ${-rx * 0.6},${ry * 0.42} ${-rx * 0.92},${ry * 0.05} Z`, fill(hair, 5)); }
    // üst saç
    const hairTop = () => {
      switch (s.hair) {
        case 'kel': return '';
        case 'yanlar': return E(-rx * 0.9, -ry * 0.15, rx * 0.14, ry * 0.26, `fill="${hair}"`) + E(rx * 0.9, -ry * 0.15, rx * 0.14, ry * 0.26, `fill="${hair}"`);
        case 'daginik': { let d = `M${-rx * 1.02},${-ry * 0.1}`; for (let k = 0; k <= 12; k++) { const a = Math.PI * (1 + k / 12), r = (k % 2 ? 1.14 : 0.98); d += ` L${f(Math.cos(a) * rx * r)},${f(Math.sin(a) * ry * r * 1.04 - ry * 0.08)}`; } d += ` L${rx * 1.02},${-ry * 0.1} L${rx * 0.45},${-ry * 0.52} L${-rx * 0.05},${-ry * 0.36} L${-rx * 0.5},${-ry * 0.58} Z`; return Pth(d, fill(hair)); }
        case 'kivircik': { let o = ''; for (let k = 0; k <= 10; k++) { const a = Math.PI * (1.02 + 0.96 * k / 10); o += C(Math.cos(a) * rx * 0.98, Math.sin(a) * ry * 0.98 - ry * 0.05, rx * 0.26, fill(hair, 5)); } return o + E(0, -ry * 0.62, rx * 0.8, ry * 0.36, `fill="${hair}"`); }
        case 'kakul': return Pth(`M${-rx * 1.02},${-ry * 0.05} C${-rx * 1.05},${-ry * 1.25} ${rx * 1.05},${-ry * 1.25} ${rx * 1.02},${-ry * 0.05} C${rx * 0.9},${-ry * 0.3} ${rx * 0.6},${-ry * 0.28} ${rx * 0.45},${-ry * 0.42} C${rx * 0.2},${-ry * 0.2} ${-rx * 0.2},${-ry * 0.28} ${-rx * 0.4},${-ry * 0.4} C${-rx * 0.65},${-ry * 0.22} ${-rx * 0.9},${-ry * 0.3} ${-rx * 1.02},${-ry * 0.05} Z`, fill(hair));
        default: // kisa, uzun, atkuyrugu, topuz: düz üst
          return Pth(`M${-rx * 1.02},${-ry * 0.08} C${-rx * 1.06},${-ry * 1.22} ${rx * 1.06},${-ry * 1.22} ${rx * 1.02},${-ry * 0.08} C${rx * 0.85},${-ry * 0.5} ${rx * 0.2},${-ry * 0.62} ${-dir * rx * 0.15},${-ry * 0.5} C${-rx * 0.4},${-ry * 0.62} ${-rx * 0.85},${-ry * 0.5} ${-rx * 1.02},${-ry * 0.08} Z`, fill(hair));
      }
    };
    if (s.hat !== 'basortusu' && s.hat !== 'bere' && s.hat !== 'baret' && s.hat !== 'asci') face += hairTop();
    else if (s.hat !== 'basortusu' && !['kel'].includes(s.hair)) face += E(-rx * 0.92, ry * 0.02, rx * 0.12, ry * 0.2, `fill="${hair}"`) + E(rx * 0.92, ry * 0.02, rx * 0.12, ry * 0.2, `fill="${hair}"`);
    // kaşlar
    const wide = ex === 'saskin' || ex === 'korkmus', worried = ex === 'korkmus' || ex === 'uzgun' || ex === 'terli', angry = ex === 'kizgin' || ex === 'kizarmis';
    const bw = s.brows === 'kalin' ? 16 : s.brows === 'ince' ? 7 : 11, by = -ry * 0.42 - st.brow * 12 - (wide ? 20 : ex === 'mutlu' ? 6 : 0) + (ex === 'gururlu' ? 4 : 0);
    const bcol = s.hair === 'kel' || s.age === 'yasli' ? shade(hair === '#2a211c' ? '#777' : hair, 0.85) : hair;
    for (const sx of [-1, 1]) {
      const d = angry ? `M${f(sx * 92)},${f(by - 10)} Q${f(sx * 60)},${f(by - 4)} ${f(sx * 24)},${f(by + 18)}`
        : worried ? `M${f(sx * 90)},${f(by + 12)} Q${f(sx * 60)},${f(by - 2)} ${f(sx * 26)},${f(by - 14)}`
        : `M${f(sx * 88)},${f(by + 6)} Q${f(sx * 58)},${f(by - 8)} ${f(sx * 28)},${f(by + 2)}`;
      face += Pth(d, `fill="none" stroke="${s.age === 'yasli' ? '#8c8f95' : bcol}" stroke-width="${bw}" stroke-linecap="round"`);
    }
    // gözler
    const [lx, ly] = st.look;
    const ek = wide ? 1.3 : 1, small = s.eyes === 'kucuk' && !wide;
    const ew = (s.eyes === 'badem' ? 31 : s.eyes === 'kucuk' ? (wide ? 24 : 17) : 27) * ek, eh = (s.eyes === 'badem' ? 24 : s.eyes === 'kucuk' ? (wide ? 26 : 19) : 34) * ek;
    for (const sx of [-1, 1]) {
      const x = sx * 58, y = -ry * 0.1, h = eh * (1 - st.blink);
      if (h > 4) {
        if (!small) face += E(x, y, ew, h, `fill="#fff" stroke="${OUT}" stroke-width="4.5"`);
        const pr = small ? 12 : wide ? 9 : 13, px = x + lx * (small ? 3 : 9), py = y + ly * (small ? 3 : 8);
        if (h > pr) face += C(px, py, pr, `fill="${s.eye_color}"`) + C(px - 3, py - 4, pr * 0.3, `fill="#fff"`);
        else face += E(px, py, pr, h * 0.8, `fill="${s.eye_color}"`);
        if (!small && (ex === 'gururlu' || ex === 'kizgin')) {   // üst göz kapağı: yarı kapalı, kendinden emin / sert bakış
          const ly2 = y - h * (ex === 'gururlu' ? 0.05 : 0.35);
          face += Pth(`M${f(x - ew - 4)},${f(ly2)} A${f(ew + 4)},${f(h + 4)} 0 0 1 ${f(x + ew + 4)},${f(ly2)} Z`, `fill="${skin}"`) + L(x - ew, ly2, x + ew, ly2 + (ex === 'kizgin' ? -sx * 6 : 0), `stroke="${OUT}" stroke-width="5" stroke-linecap="round"`);
        }
        if (!small && (ex === 'mutlu' || ex === 'utangac')) { const ly2 = y + h * 0.45; face += Pth(`M${f(x - ew - 4)},${f(ly2)} A${f(ew + 4)},${f(h + 4)} 0 0 0 ${f(x + ew + 4)},${f(ly2)} Z`, `fill="${skin}"`) + Pth(`M${f(x - ew)},${f(ly2 + 2)} Q${f(x)},${f(ly2 - 10)} ${f(x + ew)},${f(ly2 + 2)}`, `fill="none" stroke="${OUT}" stroke-width="4.5" stroke-linecap="round"`); }
      } else face += Pth(`M${f(x - 25)},${f(y)} Q${f(x)},${f(y + 12)} ${f(x + 25)},${f(y)}`, `fill="none" stroke="${OUT}" stroke-width="5" stroke-linecap="round"`);
    }
    // gözlük
    if (s.glasses !== 'yok') {
      const gc = s.glasses === 'gunes' ? '#1d1d24' : s.glasses_color, gf = s.glasses === 'gunes' ? 'fill="#1d1d24" fill-opacity="0.88"' : 'fill="#ffffff" fill-opacity="0.12"';
      for (const sx of [-1, 1]) face += s.glasses === 'yuvarlak' ? C(sx * 58, -ry * 0.1, 40, `${gf} stroke="${gc}" stroke-width="7"`) : R(sx * 58 - 44, -ry * 0.1 - 32, 88, 64, 12, `${gf} stroke="${gc}" stroke-width="7"`);
      face += L(-18, -ry * 0.12, 18, -ry * 0.12, `stroke="${gc}" stroke-width="7"`) + L(-rx * 0.98, -ry * 0.14, -98, -ry * 0.12, `stroke="${gc}" stroke-width="6"`) + L(rx * 0.98, -ry * 0.14, 98, -ry * 0.12, `stroke="${gc}" stroke-width="6"`);
    }
    // burun, yanaklar, ben
    face += E(dir * 4, ry * 0.17, 21, 18, `fill="${sd}" stroke="${OUT}" stroke-width="4"`);
    if (ex === 'utangac') face += [-1, 1].map(sx => E(sx * 90, ry * 0.3, 34, 17, `fill="#ec5f5f" fill-opacity="0.55"`) + [0, 1, 2].map(k => L(sx * 90 - 18 + k * 14, ry * 0.36, sx * 90 - 10 + k * 14, ry * 0.22, `stroke="#c0392b" stroke-width="3.5" stroke-linecap="round"`)).join('')).join('');
    else if (s.cheeks) face += E(-92, ry * 0.3, 22, 11, `fill="#f08c82" fill-opacity="0.35"`) + E(92, ry * 0.3, 22, 11, `fill="#f08c82" fill-opacity="0.35"`);
    if (s.mole) face += C(dir * 70, ry * 0.42, 5, `fill="#5a3a2e"`);
    // ağız + bıyık
    const my = ry * (s.mustache !== 'yok' ? 0.6 : 0.55);
    face += (!st.mouth || st.mouth === 'X') && restMouth(ex, 0, my, 44) || mouth(st.mouth || 'X', 0, my, 44);
    if (s.mustache === 'ince') face += Pth(`M-52,${f(ry * 0.4)} Q0,${f(ry * 0.3)} 52,${f(ry * 0.4)}`, `fill="none" stroke="${hair}" stroke-width="10" stroke-linecap="round"`);
    else if (s.mustache === 'kalin') face += Pth(`M-66,${f(ry * 0.5)} C-60,${f(ry * 0.26)} 60,${f(ry * 0.26)} 66,${f(ry * 0.5)} C30,${f(ry * 0.4)} -30,${f(ry * 0.4)} -66,${f(ry * 0.5)} Z`, fill(s.age === 'yasli' ? '#9a9ea4' : hair, 4));
    else if (s.mustache === 'pala') face += Pth(`M-86,${f(ry * 0.68)} C-70,${f(ry * 0.22)} 70,${f(ry * 0.22)} 86,${f(ry * 0.68)} C50,${f(ry * 0.42)} -50,${f(ry * 0.42)} -86,${f(ry * 0.68)} Z`, fill(s.age === 'yasli' ? '#9a9ea4' : hair, 4));
    // şapkalar (yüzün üstüne)
    const hc = s.hat_color;
    switch (s.hat) {
      case 'kasket': front += Pth(`M${-rx * 1.02},${-ry * 0.32} C${-rx * 1.02},${-ry * 1.28} ${rx * 1.02},${-ry * 1.28} ${rx * 1.02},${-ry * 0.32} Z`, fill(hc)) + R(dir > 0 ? rx * 0.1 : -rx * 1.28, -ry * 0.4, rx * 1.18, ry * 0.15, 10, fill(shade(hc, 0.82))); break;
      case 'bere': front += Pth(`M${-rx * 1.04},${-ry * 0.3} C${-rx * 1.08},${-ry * 1.4} ${rx * 1.08},${-ry * 1.4} ${rx * 1.04},${-ry * 0.3} Z`, fill(hc)) + R(-rx * 1.08, -ry * 0.44, rx * 2.16, ry * 0.2, 14, fill(shade(hc, 0.85))); break;
      case 'baret': front += Pth(`M${-rx * 0.98},${-ry * 0.38} C${-rx * 1.0},${-ry * 1.36} ${rx * 1.0},${-ry * 1.36} ${rx * 0.98},${-ry * 0.38} Z`, fill(hc)) + R(-rx * 1.2, -ry * 0.46, rx * 2.4, ry * 0.13, 8, fill(shade(hc, 0.85))) + R(-10, -ry * 1.12, 20, ry * 0.7, 8, `fill="${shade(hc, 1.25)}"`); break;
      case 'fotr': front += R(-rx * 0.78, -ry * 1.32, rx * 1.56, ry * 0.92, 30, fill(hc)) + R(-rx * 0.78, -ry * 0.62, rx * 1.56, ry * 0.12, 0, `fill="${shade(hc, 0.6)}"`) + E(0, -ry * 0.46, rx * 1.38, ry * 0.11, fill(shade(hc, 0.85))); break;
      case 'asci': front += C(-rx * 0.45, -ry * 1.18, rx * 0.42, fill('#ffffff')) + C(rx * 0.45, -ry * 1.18, rx * 0.42, fill('#ffffff')) + C(0, -ry * 1.36, rx * 0.48, fill('#ffffff')) + R(-rx * 0.85, -ry * 1.02, rx * 1.7, ry * 0.58, 16, fill('#ffffff')); break;
      case 'basortusu': front += Pth(`M${-rx * 1.05},${-ry * 0.05} C${-rx * 1.1},${-ry * 1.3} ${rx * 1.1},${-ry * 1.3} ${rx * 1.05},${-ry * 0.05} C${rx * 0.9},${-ry * 0.62} ${-rx * 0.9},${-ry * 0.62} ${-rx * 1.05},${-ry * 0.05} Z`, fill(hc)); break;
    }
    if (ex === 'terli' || ex === 'korkmus' || ex === 'kizarmis') front += sweat([[-rx * 0.8, -ry * 0.42], [rx * 0.82, -ry * 0.55], [rx * 0.66, ry * 0.12], [-rx * 0.62, ry * 0.2]], 15, T, ry * 0.32);
    return back + face + front;
  }
  // ifadeye göre dinlenme ağzı (konuşmuyorken)
  function restMouth(ex, mx, my, u) {
    const dark = '#4a1f24', ln = `fill="none" stroke="${OUT}" stroke-width="${f(u * 0.16)}" stroke-linecap="round"`;
    if (ex === 'kizgin' || ex === 'uzgun') return Pth(`M${f(mx - u * 0.7)},${f(my + u * 0.28)} Q${f(mx)},${f(my - u * 0.22)} ${f(mx + u * 0.7)},${f(my + u * 0.28)}`, ln);
    if (ex === 'saskin') return E(mx, my + u * 0.12, u * 0.34, u * 0.44, `fill="${dark}" stroke="${OUT}" stroke-width="${f(u * 0.12)}"`);
    if (ex === 'korkmus' || ex === 'terli') return Pth(`M${f(mx - u * 0.75)},${f(my + u * 0.05)} Q${f(mx - u * 0.37)},${f(my - u * 0.2)} ${f(mx)},${f(my + u * 0.05)} T${f(mx + u * 0.75)},${f(my + u * 0.05)}`, ln);
    if (ex === 'kizarmis') return R(mx - u * 0.8, my - u * 0.2, u * 1.6, u * 0.42, u * 0.15, `fill="#fbf7ef" stroke="${OUT}" stroke-width="${f(u * 0.12)}"`) + L(mx - u * 0.8, my, mx + u * 0.8, my, `stroke="${OUT}" stroke-width="3"`) + [-0.4, 0, 0.4].map(k => L(mx + u * k, my - u * 0.2, mx + u * k, my + u * 0.22, `stroke="${OUT}" stroke-width="3"`)).join('');
    if (ex === 'mutlu') return Pth(`M${f(mx - u * 0.8)},${f(my - u * 0.08)} Q${f(mx)},${f(my + u * 0.75)} ${f(mx + u * 0.8)},${f(my - u * 0.08)} Z`, `fill="${dark}" stroke="${OUT}" stroke-width="${f(u * 0.12)}" stroke-linejoin="round"`) + R(mx - u * 0.55, my - u * 0.04, u * 1.1, u * 0.16, 3, `fill="#fbf7ef"`);
    if (ex === 'gururlu') return Pth(`M${f(mx - u * 0.75)},${f(my + u * 0.02)} Q${f(mx + u * 0.1)},${f(my + u * 0.3)} ${f(mx + u * 0.8)},${f(my - u * 0.2)}`, ln);
    return '';
  }
  // ter damlaları: aşağı kayarak akar (T: saniye)
  function sweat(pts, r, T, fall) {
    return pts.map(([x, y], k) => {
      const ph = ((T * 0.9 + k * 0.37) % 1), dy = ph * fall, a = ph < 0.8 ? 1 : (1 - ph) / 0.2;
      return `<g opacity="${f(a)}">` + Pth(`M${f(x)},${f(y + dy - r * 1.5)} C${f(x + r * 0.95)},${f(y + dy - r * 0.2)} ${f(x + r)},${f(y + dy + r * 0.9)} ${f(x)},${f(y + dy + r)} C${f(x - r)},${f(y + dy + r * 0.9)} ${f(x - r * 0.95)},${f(y + dy - r * 0.2)} ${f(x)},${f(y + dy - r * 1.5)} Z`, `fill="#8fd3ff" stroke="${OUT}" stroke-width="${f(r * 0.22)}"`) + E(x - r * 0.3, y + dy + r * 0.1, r * 0.22, r * 0.34, `fill="#fff" fill-opacity="0.8"`) + '</g>';
    }).join('');
  }

  /* ---------------- gövde + kollar (ayak noktası 0,0) ---------------- */
  function sleeveColor(s) { return s.outfit === 'takim' ? s.top_color : s.outfit === 'doktor' ? '#f4f6f8' : s.top_color; }
  function bodySVG(s, st, dir) {
    const W = s.build === 'zayif' ? 0.86 : s.build === 'iri' ? 1.22 : 1;
    const top = -600 - st.breath * 6, tw = 140 * W;
    const pants = s.outfit === 'tulum' ? s.top_color : s.bottom_color;
    let o = '';
    // gölge
    o += E(0, 4, 175 * W, 22, `fill="#000" fill-opacity="0.22"`);
    // bacaklar
    for (const sx of [-1, 1]) {
      const a = st.walk != null ? Math.max(0, sx * Math.sin(st.walk)) * 34 : 0, hx = sx * 62 * W;   // yürürken bacaklar sırayla kalkar (önden görünüm)
      let g = '';
      if (s.outfit === 'elbise') g += R(sx * 52 - 26, -300, 52, 290, 24, fill(s.skin));
      else g += R(hx - 42, -330, 84, 312, 30, fill(pants));
      g += E(hx + sx * 12, -16, 56, 26, `fill="${s.shoes_color}" stroke="${OUT}" stroke-width="5"`);
      o += a ? `<g transform="translate(0 ${f(-a)})">${g}</g>` : g;
    }
    // kollar (gövdeden önce: omuz arkada kalsın)
    const propSide = st.prop && st.prop !== 'yok' ? -(dir || 1) : 0;   // nesne arka eldedir; öndeki el jest için serbest
    const arm = (side, au, al) => {
      const sx0 = side * (tw - 12), sy0 = top + 70;
      const a1 = au * Math.PI / 180, ex = sx0 + side * Math.sin(a1) * 150, ey = sy0 + Math.cos(a1) * 150;
      const a2 = al * Math.PI / 180, hx = ex + side * Math.sin(a2) * 140, hy = ey + Math.cos(a2) * 140;
      const sc = sleeveColor(s), short = s.outfit === 'tisort' || s.outfit === 'elbise';
      let a = `<polyline points="${f(sx0)},${f(sy0)} ${f(ex)},${f(ey)} ${f(hx)},${f(hy)}" fill="none" stroke="${OUT}" stroke-width="62" stroke-linecap="round" stroke-linejoin="round"/>`;
      if (short) a += `<polyline points="${f(ex)},${f(ey)} ${f(hx)},${f(hy)}" fill="none" stroke="${s.skin}" stroke-width="50" stroke-linecap="round"/>` + `<polyline points="${f(sx0)},${f(sy0)} ${f(sx0 + (ex - sx0) * 0.55)},${f(sy0 + (ey - sy0) * 0.55)}" fill="none" stroke="${sc}" stroke-width="50" stroke-linecap="round"/>`;
      else a += `<polyline points="${f(sx0)},${f(sy0)} ${f(ex)},${f(ey)} ${f(hx)},${f(hy)}" fill="none" stroke="${sc}" stroke-width="50" stroke-linecap="round" stroke-linejoin="round"/>`;
      return a + (side === propSide ? propSVG(st.prop, hx, hy, side, s) : '') + C(hx, hy, 33, fill(s.skin));
    };
    const frontSide = (dir || 1) > 0 ? 1 : -1, overHead = st.gesture === 'dusunme' || st.gesture === 'el_agizda';   // el yüze gidiyorsa kafanın önünde çizilir
    o += (overHead && frontSide < 0 ? '' : arm(-1, st.armL[0], st.armL[1])) + (overHead && frontSide > 0 ? '' : arm(1, st.armR[0], st.armR[1]));
    if (overHead) st._over = frontSide < 0 ? arm(-1, st.armL[0], st.armL[1]) : arm(1, st.armR[0], st.armR[1]);
    // gövde (kıyafete göre)
    const torso = (color, bottom) => R(-tw, top, tw * 2, (bottom || -290) - top, 70 * W, fill(color));
    const collar = (c) => Pth(`M-46,${f(top + 4)} L46,${f(top + 4)} L0,${f(top + 70)} Z`, fill(c, 5));
    switch (s.outfit) {
      case 'tulum':
        o += torso(s.top_color) + collar(s.accent_color === '#2b2835' ? '#e8e2d0' : s.accent_color) + R(-70, top + 110, 140, 100, 18, fill(s.top_color, 4))
          + C(-92, top + 104, 12, fill('#f5d76e', 3)) + C(92, top + 104, 12, fill('#f5d76e', 3)) + L(-tw, -360, tw, -360, `stroke="${OUT}" stroke-width="5"`); break;
      case 'onluk':
        o += torso(s.top_color) + collar(shade(s.top_color, 0.8)) + Pth(`M${-tw * 0.7},${f(top + 120)} L${tw * 0.7},${f(top + 120)} L${tw * 0.82},-170 L${-tw * 0.82},-170 Z`, fill(s.accent_color)) + R(-55, top + 190, 110, 70, 12, fill(shade(s.accent_color, 0.85), 4)); break;
      case 'gomlek':
        o += torso(s.top_color) + Pth(`M-50,${f(top)} L0,${f(top + 50)} L50,${f(top)} L32,${f(top + 34)} L0,${f(top + 50)} L-32,${f(top + 34)} Z`, fill('#ffffff', 4)) + L(0, top + 50, 0, -300, `stroke="${shade(s.top_color, 0.7)}" stroke-width="4"`)
          + [0, 1, 2, 3].map(k => C(0, top + 90 + k * 55, 6, `fill="${shade(s.top_color, 0.65)}"`)).join('') + R(-tw, -320, tw * 2, 30, 6, fill(shade(s.bottom_color, 0.8), 4)); break;
      case 'takim':
        o += torso(s.top_color) + Pth(`M-40,${f(top)} L40,${f(top)} L22,${f(top + 200)} L-22,${f(top + 200)} Z`, `fill="#ffffff"`) + Pth(`M-12,${f(top + 30)} L12,${f(top + 30)} L18,${f(top + 170)} L0,${f(top + 195)} L-18,${f(top + 170)} Z`, fill(s.accent_color, 3))
          + Pth(`M-42,${f(top)} L-8,${f(top + 210)} L-70,${f(top + 80)} Z M42,${f(top)} L8,${f(top + 210)} L70,${f(top + 80)} Z`, fill(shade(s.top_color, 0.85), 4)); break;
      case 'kazak':
        o += torso(s.top_color) + R(-tw, -330, tw * 2, 40, 14, fill(shade(s.top_color, 0.85), 4)) + R(-52, top - 6, 104, 40, 18, fill(shade(s.top_color, 0.85), 4)); break;
      case 'tisort':
        o += torso(s.top_color) + Pth(`M-44,${f(top + 2)} Q0,${f(top + 48)} 44,${f(top + 2)}`, `fill="${s.skin}" stroke="${OUT}" stroke-width="5"`); break;
      case 'doktor':
        o += torso(s.accent_color === '#2b2835' ? '#7fb3d5' : s.accent_color) + Pth(`M${-tw - 6},${f(top + 20)} Q${-tw},${f(top - 6)} -40,${f(top)} L-6,-150 L${-tw - 12},-150 Z M${tw + 6},${f(top + 20)} Q${tw},${f(top - 6)} 40,${f(top)} L6,-150 L${tw + 12},-150 Z`, fill('#f4f6f8'))
          + R(-tw + 16, top + 150, 60, 50, 8, fill('#f4f6f8', 4)); break;
      case 'forma':
        o += torso(s.top_color) + collar('#ffffff') + C(-tw * 0.5, top + 120, 22, fill(s.accent_color, 4)) + R(-tw, -330, tw * 2, 40, 6, fill(shade(s.top_color, 0.8), 4)); break;
      case 'elbise':
        o += Pth(`M${-tw * 0.9},${f(top + 40)} Q${-tw},${f(top)} -40,${f(top)} L40,${f(top)} Q${tw},${f(top)} ${tw * 0.9},${f(top + 40)} L${tw * 1.25},-230 L${-tw * 1.25},-230 Z`, fill(s.top_color))
          + Pth(`M-40,${f(top)} Q0,${f(top + 50)} 40,${f(top)}`, `fill="${s.skin}" stroke="${OUT}" stroke-width="5"`) + R(-tw * 0.95, -420, tw * 1.9, 26, 8, fill(s.accent_color, 4)); break;
    }
    return o;
  }

  /* ---------- eldeki nesneler (el merkezi x,y) ---------- */
  function propSVG(p, x, y, side, s) {
    const o = (c, w) => `fill="${c}" stroke="${OUT}" stroke-width="${w || 5}" stroke-linejoin="round"`;
    switch (p) {
      case 'cay': return Pth(`M${f(x - 24)},${f(y - 100)} C${f(x - 32)},${f(y - 72)} ${f(x - 12)},${f(y - 58)} ${f(x - 19)},${f(y - 30)} L${f(x + 19)},${f(y - 30)} C${f(x + 12)},${f(y - 58)} ${f(x + 32)},${f(y - 72)} ${f(x + 24)},${f(y - 100)} Z`, o('#fdf6ec', 4))
        + Pth(`M${f(x - 25)},${f(y - 84)} C${f(x - 28)},${f(y - 70)} ${f(x - 12)},${f(y - 58)} ${f(x - 17)},${f(y - 34)} L${f(x + 17)},${f(y - 34)} C${f(x + 12)},${f(y - 58)} ${f(x + 28)},${f(y - 70)} ${f(x + 25)},${f(y - 84)} Z`, `fill="#b4401c"`) + E(x, y - 26, 34, 9, o('#e8e2d0', 4));
      case 'kahve': return R(x - 30, y - 92, 60, 66, 10, o('#fdfdfd')) + Pth(`M${f(x + side * 30)},${f(y - 80)} q${f(side * 26)},4 ${f(side * 4)},40`, `fill="none" stroke="${OUT}" stroke-width="7"`) + R(x - 22, y - 86, 44, 10, 4, `fill="#6b3e26"`);
      case 'telefon': return R(x - 28, y - 104, 56, 104, 12, o('#22252c')) + R(x - 21, y - 96, 42, 80, 5, `fill="#5dade2"`) + R(x - 14, y - 86, 28, 6, 3, `fill="#d6eaf8"`);
      case 'kitap': return R(x - 58, y - 118, 116, 128, 8, o(s && s.accent_color !== '#2b2835' ? s.accent_color : '#c0392b')) + R(x - 50, y - 108, 8, 108, 2, `fill="#fdf6ec"`) + L(x - 30, y - 80, x + 40, y - 80, `stroke="#fdf6ec" stroke-width="5"`);
      case 'anahtar': return R(x - 11, y - 150, 22, 190, 8, o('#9aa5b0')) + C(x, y - 160, 30, o('#9aa5b0')) + R(x - 10, y - 196, 20, 40, 3, `fill="${OUT}"`) + C(x, y + 44, 14, o('#9aa5b0', 4));
      case 'canta': return Pth(`M${f(x - 26)},${f(y + 30)} C${f(x - 26)},${f(y - 10)} ${f(x + 26)},${f(y - 10)} ${f(x + 26)},${f(y + 30)}`, `fill="none" stroke="${OUT}" stroke-width="9"`) + R(x - 80, y + 28, 160, 110, 14, o('#8a5a32')) + R(x - 80, y + 56, 160, 8, 0, `fill="#6b4224"`) + R(x - 10, y + 50, 20, 22, 4, o('#f1c40f', 3));
      case 'tesbih': { let b = ''; for (let k = 0; k <= 18; k++) { const u = k / 18, a = Math.PI * u; b += C(x + Math.cos(a) * 26 * -1 + (u - 0.5) * 6, y + 18 + Math.sin(a) * 120, 9, o('#e0a030', 2.5)); }
        return b + Pth(`M${f(x)},${f(y + 140)} l-10,40 h20 Z`, o('#c0392b', 3)); }
      case 'mikrofon': return R(x - 13, y - 96, 26, 130, 10, o('#2b2835')) + C(x, y - 112, 30, o('#9aa5b0')) + L(x - 22, y - 120, x + 22, y - 104, `stroke="#6c7680" stroke-width="3"`) + L(x - 22, y - 104, x + 22, y - 120, `stroke="#6c7680" stroke-width="3"`);
      case 'kalem': return R(x - 9, y - 130, 18, 140, 3, o('#f1c40f', 4)) + Pth(`M${f(x - 9)},${f(y - 130)} L${f(x)},${f(y - 158)} L${f(x + 9)},${f(y - 130)} Z`, o('#f5d6a0', 4)) + R(x - 9, y + 4, 18, 14, 3, o('#e8a0a0', 4));
      case 'simit': return Pth(`M${f(x - 52)},${f(y - 52)} a52,52 0 1,0 104,0 a52,52 0 1,0 -104,0 Z M${f(x - 20)},${f(y - 52)} a20,20 0 1,1 40,0 a20,20 0 1,1 -40,0 Z`, `fill="#c8843a" fill-rule="evenodd" stroke="${OUT}" stroke-width="5"`) + [0, 1, 2, 3, 4, 5, 6, 7].map(k => C(x + Math.cos(k * 0.8) * 36, y - 52 + Math.sin(k * 0.8) * 36, 3, `fill="#fff3c4"`)).join('');
    }
    return '';
  }
  // Jest → kol açıları ([üst kol, ön kol] derece). Ön kol = baktığı taraftaki kol.
  function gestureArms(g, t, dir, prop) {
    const rest = [15 + 2 * Math.sin(t * 1.1), 6], hold = [8, 160];
    const w = x => x + 0;
    let F = null, B = null;
    switch (g) {
      case 'isaret': F = [88, 92]; break;
      case 'el_salla': F = [150, 150 + 22 * Math.sin(t * 10)]; break;
      case 'eller_belde': F = B = [40, -78]; break;
      case 'dusunme': F = [-53, 160]; break;
      case 'el_agizda': F = [170, -73]; break;
      case 'omuz_silk': F = B = [42 + 6 * Math.sin(t * 6), -92]; break;
      case 'sevinc': F = [165, 178 + 10 * Math.sin(t * 8)]; B = [165, 178 - 10 * Math.sin(t * 8)]; break;
      case 'yumruk': F = [125, 165 + 16 * Math.sin(t * 13)]; break;
      case 'tutma': F = hold; break;
      default: return null;
    }
    const front = (dir || 1) > 0 ? 'armR' : 'armL', back = front === 'armR' ? 'armL' : 'armR';
    const holdIt = prop && prop !== 'yok' && !['canta', 'tesbih'].includes(prop);
    return { [front]: F.map(w), [back]: B || (holdIt ? hold : rest) };
  }
  // elin karakter içindeki konumu (ayak noktası 0,0; ölçek dahil) — detay planında kamera buraya yaklaşır
  function handPos(spec, state, dir, side) {
    const s = clean(spec), st = Object.assign({ breath: 0.5, armL: [16, 6], armR: [16, 6] }, state || {});
    const W = s.build === 'zayif' ? 0.86 : s.build === 'iri' ? 1.22 : 1, top = -600 - st.breath * 6, tw = 140 * W;
    const [au, al] = side < 0 ? st.armL : st.armR, sx0 = side * (tw - 12), sy0 = top + 70;
    const a1 = au * Math.PI / 180, ex = sx0 + side * Math.sin(a1) * 150, ey = sy0 + Math.cos(a1) * 150, a2 = al * Math.PI / 180;
    const sc = (s.age === 'cocuk' ? 0.74 : 1) * s.height;
    return [(ex + side * Math.sin(a2) * 140) * sc, (ey + Math.cos(a2) * 140) * sc];
  }
  function headPos(spec) { const s = clean(spec); const sc = (s.age === 'cocuk' ? 0.74 : 1) * s.height; return [0, (s.head_mode === 'foto' && s.photo_head ? -760 : -726) * sc]; }

  /* ---------- gerçek fotoğraf kafa (Koca Kafalar tarzı): çene ayrı parça, ağız açılınca aşağı iner ---------- */
  const JAW = { A: 0, B: 0.25, C: 0.55, D: 0.85, E: 0.6, F: 0.3, G: 0.3, H: 0.5, X: 0 };
  function photoHead(s, st, url, uid) {
    const h = s.photo_head, W = h.w, H = h.h;
    const mx = h.mx * W, my = h.my * H, mwh = h.mw * W / 2, chin = h.chin * H, yb = Math.min(H, chin + 0.06 * H);
    const k = 360 / (h.face_w * W);   // yüz genişliği ≈ 360 birim: gövdeye göre büyük kafa
    const d = (JAW[st.mouth] || 0) * 0.55 * mwh;
    // çene parçası: dudak çizgisinden çeneye; kenarları yumuşak (maske + bulanıklık), böylece yanaklarla dikişsiz kaynaşır
    const x1 = mx - 1.15 * mwh, x2 = mx + 1.15 * mwh, cy = my + (yb - my) * 0.62;
    const U = `M${f(x1)},${f(my)} L${f(x2)},${f(my)} C${f(mx + 1.3 * mwh)},${f(cy)} ${f(mx + 0.9 * mwh)},${f(yb)} ${f(mx)},${f(yb)} C${f(mx - 0.9 * mwh)},${f(yb)} ${f(mx - 1.3 * mwh)},${f(cy)} ${f(x1)},${f(my)} Z`;
    const img = `<use href="#i${uid}" xlink:href="#i${uid}"/>`;   // görsel bir kez tanımlanır, iki kez kullanılır
    let o = `<defs><image id="i${uid}" width="${W}" height="${H}" href="${url}" xlink:href="${url}"/>`
      + `<filter id="b${uid}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${f(0.09 * mwh)}"/></filter>`
      + `<mask id="m${uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><path d="${U}" fill="#fff" filter="url(#b${uid})"/></mask></defs>`;
    o += img;   // kafanın tamamı
    if (d > 0.5) {
      o += E(mx, my + d * 0.55, mwh * 0.8, d * 0.55 + mwh * 0.07, `fill="#3a1418"`);   // ağız içi (eski alt dudağı da örter)
      if (d > 0.22 * mwh) o += R(mx - 0.55 * mwh, my - 1, 1.1 * mwh, Math.min(d * 0.3, 0.2 * mwh), 3, `fill="#f2ede4"`);
      o += `<g transform="translate(0 ${f(d)})" mask="url(#m${uid})">${img}</g>`;   // aşağı inen çene
    }
    const ex0 = st.expr || 'normal', fw = h.face_w * W, ecy = h.eyes.length ? h.eyes.reduce((a, e) => a + e[1], 0) / h.eyes.length * H : my - fw * 0.3;
    if (ex0 === 'kizarmis' || ex0 === 'kizgin') o += E(mx, (ecy + my) / 2, fw * 0.46, (chin - ecy) * 0.85 + fw * 0.12, `fill="#e8412c" fill-opacity="${ex0 === 'kizarmis' ? 0.42 : 0.15}"`);
    if (ex0 === 'utangac') for (const e of h.eyes) o += E(e[0] * W, (ecy + my) / 2, fw * 0.12, fw * 0.06, `fill="#ec5f5f" fill-opacity="0.55"`);
    if (st.blink > 0.05) for (const [ex, ey, ew, eh] of h.eyes) o += E(ex * W, ey * H, ew * W * 0.62, Math.max(1, eh * H * 0.85 * st.blink), `fill="${h.skin}"`) + (st.blink > 0.6 ? L(ex * W - ew * W * 0.5, ey * H + eh * H * 0.2, ex * W + ew * W * 0.5, ey * H + eh * H * 0.2, `stroke="#3a2a24" stroke-width="${f(Math.max(1.5, eh * H * 0.18))}" stroke-linecap="round"`) : '');
    if (ex0 === 'terli' || ex0 === 'korkmus' || ex0 === 'kizarmis') o += sweat([[mx - fw * 0.42, ecy - fw * 0.25], [mx + fw * 0.44, ecy - fw * 0.32], [mx + fw * 0.4, my - fw * 0.05], [mx - fw * 0.36, my]], fw * 0.045, st.t || 0, fw * 0.18);
    return `<g transform="scale(${f(k * 1000) / 1000}) translate(${f(-mx)} ${f(-chin)})">${o}</g>`;
  }
  // Tam karakter: ayak noktası (0,0), yükseklik ≈ 760 birim. dir: 1 sağa, -1 sola bakar.
  // opts.headUrl: gerçek kafa görselinin adresi (tarayıcıda imzalı bağlantı, render'da data: adresi); opts.uid: sahnede benzersiz kimlik
  function svg(spec, state, dir, opts) {
    opts = opts || {};
    const s = clean(spec); dir = dir || 1;
    const st = Object.assign({ mouth: 'X', blink: 0, look: [dir * 0.9, 0.1], tilt: 0, nod: 0, brow: 0.15, breath: 0.5, armL: [16, 6], armR: [16, 6], expr: 'normal', t: 0, prop: null, walk: null }, state || {});
    const kid = s.age === 'cocuk', sc = (kid ? 0.74 : 1) * s.height;
    const top = -600 - st.breath * 6, hy = top - 120 - (kid ? -10 : 0);
    const hs = kid ? 1.12 : 1;
    const foto = s.head_mode === 'foto' && s.photo_head && opts.headUrl;
    const head = foto ? `<g transform="translate(0 ${f(top + 26 + st.nod * 0.6)}) rotate(${f(st.tilt * 0.8)})">${photoHead(s, st, opts.headUrl, opts.uid || 'k')}</g>`
      : `<g transform="translate(0 ${f(hy + st.nod)}) rotate(${f(st.tilt)} 0 140) scale(${hs})">${headSVG(s, st, dir)}</g>`;
    const body = bodySVG(s, st, dir);
    return `<g transform="scale(${f(sc * 1000) / 1000})">${body}${head}${st._over || ''}</g>`;
  }
  function standalone(spec, state, dir, w, h, opts) {
    w = w || 420; h = h || 560;
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="-380 -1100 760 1130" width="${w}" height="${h}">${svg(spec, state, dir, opts)}</svg>`;
  }

  /* ---------------- hazır arka planlar (1920x1080) ---------------- */
  const BGS = { atolye: 'Otomotiv atölyesi', sinif: 'Sınıf', studyo: 'Podcast stüdyosu', ofis: 'Ofis', sokak: 'Sokak', salon: 'Ev / salon', sarj: 'Şarj istasyonu', fabrika: 'Fabrika / üretim hattı', park: 'Park / doğa', sade: 'Sade renk' };
  function grad(id, c1, c2) { return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`; }
  function background(name) {
    const W = 1920, H = 1080, FL = 760;
    let d = `<defs>${grad('wall', '#62788d', '#4c5f72')}${grad('floor', '#8c9196', '#6d7277')}${grad('glass', '#d9ecf8', '#a3cbe6')}
      <radialGradient id="vig" cx="0.5" cy="0.45" r="0.75"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></radialGradient>
      <linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffecaa" stop-opacity="0.22"/><stop offset="1" stop-color="#ffecaa" stop-opacity="0"/></linearGradient></defs>`;
    const win = (x, y, w, h) => R(x, y, w, h, 10, `fill="#2c3742"`) + R(x + 14, y + 14, w - 28, h - 28, 4, `fill="url(#glass)"`)
      + [0.08, 0.24, 0.4, 0.6, 0.78].map((k, i) => R(x + 14 + (w - 28) * k, y + h - 14 - (h * (0.3 + (i % 3) * 0.12)), (w - 28) * 0.13, h * (0.3 + (i % 3) * 0.12), 0, `fill="#9fbdd2"`)).join('')
      + R(x + w / 2 - 7, y + 14, 14, h - 28, 0, `fill="#2c3742"`) + R(x + 14, y + h / 2 - 6, w - 28, 12, 0, `fill="#2c3742"`);
    const floorLines = () => { let o = ''; for (let i = -12; i <= 12; i++) o += L(W / 2 + i * 90, FL, W / 2 + i * 300, H, `stroke="#7a7f84" stroke-width="2.5"`); for (const y of [800, 860, 950, 1060]) o += L(0, y, W, y, `stroke="#7a7f84" stroke-width="2.5"`); return o; };
    const lamps = xs => xs.map(cx => Pth(`M${cx - 50},115 L${cx + 50},115 L${cx + 390},980 L${cx - 390},980 Z`, `fill="url(#cone)"`) + L(cx, 0, cx, 75, `stroke="${OUT}" stroke-width="5"`) + Pth(`M${cx - 68},120 L${cx + 68},120 L${cx + 30},72 L${cx - 30},72 Z`, `fill="#2f6f5e" stroke="${OUT}" stroke-width="4"`) + E(cx, 120, 30, 12, `fill="#fff1b8"`)).join('');
    switch (name) {
      case 'sinif':
        d += R(0, 0, W, FL, 0, `fill="#e8dcc0"`) + R(0, FL - 160, W, 160, 0, `fill="#cdb894"`) + R(0, FL - 166, W, 10, 0, `fill="#a88f66"`) + R(0, FL, W, H - FL, 0, `fill="#b98a5a"`);
        for (let i = 0; i < 24; i++) d += L(i * 90, FL, i * 90 - 300 + i * 25, H, `stroke="#a87a4c" stroke-width="3"`);
        d += R(560, 120, 820, 400, 12, `fill="#2f5d46" stroke="#7a5a35" stroke-width="22"`) + `<text x="620" y="230" font-family="Poppins" font-size="44" fill="#e9efe6" opacity="0.85">P = V × I</text>`
          + Pth('M640,330 Q760,260 880,330 T1120,330', `fill="none" stroke="#e9efe6" stroke-width="5" opacity="0.7"`) + R(720, 520, 520, 16, 4, `fill="#7a5a35"`)
          + win(90, 140, 360, 420) + win(1480, 140, 360, 420) + C(1700, 90, 0, '');
        d += R(1580, 40, 120, 120, 60, `fill="#fff" stroke="${OUT}" stroke-width="6"`) + L(1640, 100, 1640, 62, `stroke="${OUT}" stroke-width="6"`) + L(1640, 100, 1668, 112, `stroke="${OUT}" stroke-width="6"`);
        break;
      case 'studyo':
        d += R(0, 0, W, H, 0, `fill="#1d2230"`) + R(0, 0, W, FL, 0, `fill="#252b3c"`);
        for (let i = 0; i < 14; i++) d += R(60 + i * 135, 120, 110, 470, 8, `fill="${i % 2 ? '#2d3549' : '#29304a'}"`);
        d += R(0, 600, W, 10, 0, `fill="#e0a458" opacity="0.8"`) + `<text x="960" y="90" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="54" fill="#e0a458" letter-spacing="8">ON AIR</text>`
          + R(0, FL, W, H - FL, 0, `fill="#141824"`) + E(960, 900, 900, 60, `fill="#e0a458" opacity="0.06"`);
        break;
      case 'ofis':
        d += R(0, 0, W, FL, 0, `fill="#dfe6ea"`) + R(0, FL, W, H - FL, 0, `fill="#9aa4ab"`) + win(120, 110, 620, 440) + R(900, 160, 360, 250, 8, `fill="#fff" stroke="${OUT}" stroke-width="6"`)
          + Pth('M940,370 L1010,300 L1070,340 L1150,230 L1220,260', `fill="none" stroke="#2e86de" stroke-width="10" stroke-linecap="round"`) + R(1450, 200, 300, 520, 10, `fill="#c9a36b" stroke="${OUT}" stroke-width="6"`)
          + [0, 1, 2].map(k => R(1470, 230 + k * 160, 260, 130, 6, `fill="#b38a55"`)).join('') + E(1340, 650, 60, 110, `fill="#3e8e5c"`) + R(1310, 680, 60, 80, 8, `fill="#c0392b" stroke="${OUT}" stroke-width="5"`);
        break;
      case 'sokak':
        d += R(0, 0, W, H, 0, `fill="#bfe3f5"`) + C(1650, 160, 70, `fill="#fff1b8"`);
        [[0, 330, 380, '#d98b6a'], [380, 230, 300, '#e5c07b'], [680, 300, 340, '#8fb3a3'], [1020, 200, 360, '#c97b84'], [1380, 280, 300, '#9aa9d6'], [1680, 240, 260, '#e0a458']].forEach(([x, y, w, c]) => {
          d += R(x, y, w, FL - y, 0, fill(c, 5));
          for (let wy = y + 40; wy < FL - 140; wy += 110) for (let wx = x + 40; wx < x + w - 60; wx += 100) d += R(wx, wy, 54, 70, 6, `fill="#f7f1e1" stroke="${OUT}" stroke-width="4"`);
          d += R(x + w / 2 - 45, FL - 150, 90, 150, 8, `fill="${shade(c, 0.6)}" stroke="${OUT}" stroke-width="5"`);
        });
        d += R(0, FL, W, 70, 0, `fill="#a7a9ac"`) + R(0, FL + 70, W, H - FL - 70, 0, `fill="#6f7378"`);
        for (let x = 40; x < W; x += 260) d += R(x, FL + 175, 140, 14, 4, `fill="#f5f5f5"`);
        break;
      case 'salon':
        d += R(0, 0, W, FL, 0, `fill="#eadbc4"`) + R(0, FL - 30, W, 30, 0, `fill="#d4c0a2"`) + R(0, FL, W, H - FL, 0, `fill="#b07c4f"`);
        for (let x = -200; x < W; x += 150) d += L(x, FL, x - 120, H, `stroke="#9a6a40" stroke-width="3"`);
        d += win(1300, 120, 420, 420) + R(1255, 95, 70, 520, 20, fill('#c0392b', 5)) + R(1695, 95, 70, 520, 20, fill('#c0392b', 5)) + R(1230, 82, 560, 18, 8, `fill="#7a5a35"`);
        d += R(250, 170, 300, 210, 6, `fill="#f7f1e1" stroke="#8a6a40" stroke-width="14"`) + Pth('M280,350 L360,250 L420,310 L470,240 L520,350 Z', `fill="#7fb3a3"`) + C(470, 215, 22, `fill="#f5c542"`);
        d += R(120, 560, 540, 140, 18, fill('#7a5a35', 5)) + R(170, 410, 440, 160, 12, fill('#2b2835', 6)) + R(185, 425, 410, 130, 6, `fill="#4a6a8a"`);
        d += R(700, 470, 560, 200, 60, fill('#2e8b8b', 6)) + R(660, 520, 100, 190, 40, fill('#277a7a', 6)) + R(1200, 520, 100, 190, 40, fill('#277a7a', 6)) + R(760, 560, 440, 110, 30, fill('#33a0a0', 5));
        d += E(980, 900, 640, 110, `fill="#c97b84" opacity="0.55"`) + R(1830, 520, 50, 220, 10, fill('#8a6a40', 4)) + E(1855, 470, 70, 110, `fill="#3e8e5c"`);
        break;
      case 'sarj':
        d += `<defs>${grad('sky2', '#9fd3f2', '#e7f5fc')}</defs>` + R(0, 0, W, FL, 0, `fill="url(#sky2)"`);
        [[0, 520, 260], [240, 470, 200], [420, 540, 240], [1480, 500, 220], [1680, 450, 260]].forEach(([x, y, w]) => { d += R(x, y, w, FL - y, 0, `fill="#b9cfdc"`); });
        d += R(0, FL, W, H - FL, 0, `fill="#5f656b"`) + [300, 760, 1220, 1680].map(x => L(x, FL + 20, x - 60, H, `stroke="#f5f5f5" stroke-width="8"`)).join('');
        d += R(140, 150, 1640, 70, 14, fill('#2b2835', 6)) + R(160, 170, 1600, 14, 6, `fill="#7ee0a1"`) + R(230, 220, 34, 540, 0, fill('#9aa5b0', 4)) + R(1660, 220, 34, 540, 0, fill('#9aa5b0', 4));
        d += R(820, 60, 280, 80, 16, fill('#27ae60', 6)) + `<text x="960" y="114" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="42" fill="#fff">⚡ ŞARJ</text>`;
        for (const x of [420, 900, 1380]) d += R(x, 430, 120, 330, 22, fill('#ecf0f1', 6)) + R(x + 18, 460, 84, 70, 8, `fill="#1f3b4d"`) + R(x + 30, 480, 60, 8, 4, `fill="#7ee0a1"`) + C(x + 60, 590, 20, fill('#27ae60', 4)) + Pth(`M${x + 120},620 C${x + 190},640 ${x + 190},760 ${x + 150},770`, `fill="none" stroke="${OUT}" stroke-width="12" stroke-linecap="round"`);
        break;
      case 'fabrika':
        d += R(0, 0, W, FL, 0, `fill="#4e5d6c"`) + R(0, FL, W, H - FL, 0, `fill="#7b8389"`);
        for (let x = 60; x < W; x += 300) { d += R(x, 70, 240, 200, 6, `fill="#2c3742"`); for (let k = 0; k < 4; k++) d += R(x + 8 + (k % 2) * 116, 78 + Math.floor(k / 2) * 96, 108, 88, 2, `fill="#a9c7da"`); }
        d += Pth(`M0,${FL + 40} L${W},${FL + 40}`, `stroke="#f1c40f" stroke-width="14" stroke-dasharray="40 30"`);
        d += R(140, 560, 1640, 60, 18, fill('#3d4b57', 6)) + [0, 1, 2, 3, 4, 5, 6, 7].map(k => C(200 + k * 220, 590, 22, `fill="#9aa5b0" stroke="${OUT}" stroke-width="4"`)).join('');
        d += [260, 620, 980, 1340].map((x, k) => R(x, 470, 130, 90, 8, fill(['#c8782e', '#d4a35a', '#c8782e', '#b9763b'][k], 5)) + L(x + 20, 515, x + 110, 515, `stroke="#8a4d17" stroke-width="5"`)).join('');
        d += R(1560, 420, 120, 140, 14, fill('#e67e22', 6)) + `<polyline points="1620,430 1560,300 1440,260 1420,330" fill="none" stroke="${OUT}" stroke-width="58" stroke-linecap="round" stroke-linejoin="round"/>` + `<polyline points="1620,430 1560,300 1440,260 1420,330" fill="none" stroke="#e67e22" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/>` + C(1560, 300, 20, fill('#2b2835', 4)) + C(1440, 260, 18, fill('#2b2835', 4));
        d += lamps([560, 1360]);
        break;
      case 'park':
        d += `<defs>${grad('sky3', '#7fc4ec', '#d8f0fb')}</defs>` + R(0, 0, W, H, 0, `fill="url(#sky3)"`) + C(1650, 170, 80, `fill="#fff1b8"`);
        for (const [x, y, k] of [[300, 150, 1], [900, 110, 1.3], [1300, 220, 0.9]]) d += E(x, y, 90 * k, 40 * k, `fill="#fff"`) + E(x + 60 * k, y - 25 * k, 70 * k, 45 * k, `fill="#fff"`) + E(x - 60 * k, y + 5, 60 * k, 32 * k, `fill="#fff"`);
        d += Pth(`M0,560 Q480,430 960,540 T1920,500 L1920,${FL} L0,${FL} Z`, `fill="#8cc78a"`) + R(0, FL, W, H - FL, 0, `fill="#6fb36b"`) + Pth(`M760,${H} C820,940 900,840 960,${FL} L1010,${FL} C1000,840 1120,940 1260,${H} Z`, `fill="#e3c99c"`);
        for (const [x, y, r] of [[180, 520, 150], [520, 560, 110], [1480, 540, 130], [1780, 520, 160]]) d += R(x - 22, y, 44, FL - y + 20, 8, fill('#7a5230', 5)) + C(x, y - r * 0.4, r, fill('#3e8e5c', 6)) + C(x - r * 0.5, y - r * 0.1, r * 0.6, `fill="#46a066"`);
        d += R(1120, 640, 260, 30, 6, fill('#a0522d', 5)) + R(1120, 600, 260, 26, 6, fill('#a0522d', 5)) + R(1140, 670, 18, 70, 0, fill('#5e3f25', 4)) + R(1342, 670, 18, 70, 0, fill('#5e3f25', 4));
        d += R(952, 300, 16, 460, 0, fill('#2b2835', 4)) + E(960, 290, 34, 24, fill('#fff1b8', 5));
        break;
      case 'sade':
        d += `<defs>${grad('sade', '#3a4a6b', '#1f2840')}</defs>` + R(0, 0, W, H, 0, `fill="url(#sade)"`) + E(960, 980, 760, 70, `fill="#000" opacity="0.2"`);
        break;
      default: // atolye
        d += R(0, 0, W, FL, 0, `fill="url(#wall)"`) + R(0, FL, W, H - FL, 0, `fill="url(#floor)"`) + floorLines()
          + R(0, 580, W, FL - 580, 0, `fill="#40525f"`) + R(0, 572, W, 12, 0, `fill="#7f95a6"`) + win(120, 100, 460, 380);
        d += R(760, 130, 540, 360, 8, `fill="#c79f68" stroke="#8a6a40" stroke-width="7"`);
        for (let x = 782; x < 1290; x += 26) for (let y = 152; y < 480; y += 26) d += C(x, y, 3, `fill="#9c7a4c"`);
        for (let i = 0; i < 4; i++) { const x = 810 + i * 48, Lh = 160 - i * 24; d += L(x, 190, x, 190 + Lh, `stroke="#5d6b78" stroke-width="15"`) + C(x, 186, 20, `fill="#5d6b78"`) + C(x, 182, 8, `fill="#c79f68"`); }
        d += R(1020, 180, 18, 175, 0, `fill="#6b4a2b"`) + R(990, 165, 78, 38, 6, `fill="#5d6b78"`);
        ['#d64541', '#2e86de', '#f0b429'].forEach((c, j) => { const x = 1120 + j * 50; d += R(x - 12, 172, 24, 76, 8, `fill="${c}"`) + R(x - 4, 248, 8, 105, 0, `fill="#aab4bd"`); });
        d += R(810, 390, 440, 62, 10, `fill="#3d4b57"`) + `<text x="1030" y="434" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="36" fill="#f0b429">ATÖLYE</text>`;
        d += R(1540, 225, 38, 535, 0, `fill="#f0b429"`); for (let y = 240; y < 750; y += 52) d += Pth(`M1540,${y} L1578,${y + 22} L1578,${y + 40} L1540,${y + 18} Z`, `fill="${OUT}"`);
        d += R(1578, 480, 400, 22, 0, `fill="#7d8a96"`) + R(1598, 352, 430, 128, 52, fill('#c0392b')) + R(1695, 285, 290, 105, 45, fill('#c0392b')) + R(1725, 304, 112, 72, 18, `fill="#a9d2ee"`) + R(1856, 304, 110, 72, 18, `fill="#a9d2ee"`)
          + E(1640, 404, 24, 17, fill('#fff3c4', 4)) + [1718, 1920].map(cx => C(cx, 480, 52, `fill="${OUT}"`) + C(cx, 480, 24, `fill="#9aa5b0"`)).join('');
        d += R(225, 630, 540, 30, 0, fill('#7a5230', 5)) + R(248, 660, 26, 150, 0, fill('#5e3f25', 4)) + R(718, 660, 26, 150, 0, fill('#5e3f25', 4))
          + R(322, 518, 248, 112, 20, fill('#8e9aa6', 5)) + [0, 1, 2, 3, 4, 5, 6].map(k => R(352 + k * 28, 529, 17, 90, 6, `fill="#c8782e" stroke="#8a4d17" stroke-width="2.5"`)).join('') + R(570, 564, 76, 18, 0, fill('#c3ccd4', 4));
        d += lamps([675, 1312]);
    }
    if (!['sade', 'studyo', 'park', 'sarj'].includes(name)) d += R(0, 0, W, H, 0, `fill="url(#vig)"`);
    return d;
  }

  // Rastgele/örnek karakter
  function sample(k) {
    const S = [
      { skin: '#e9b98d', age: 'orta', hair: 'yanlar', hair_color: '#9a9ea4', mustache: 'kalin', hat: 'kasket', hat_color: '#c0392b', outfit: 'tulum', top_color: '#2f4f7f', accent_color: '#e8e2d0' },
      { skin: '#f3cda6', age: 'genc', hair: 'daginik', hair_color: '#2a211c', outfit: 'tulum', top_color: '#e67e22' },
      { skin: '#f6d2b0', age: 'genc', hair: 'atkuyrugu', hair_color: '#6b3e26', outfit: 'gomlek', top_color: '#8e44ad', bottom_color: '#2c3e50', glasses: 'yuvarlak' },
      { skin: '#d9a77c', age: 'yasli', hair: 'kel', beard: 'kisa', hair_color: '#c8c8c8', outfit: 'kazak', top_color: '#27ae60', bottom_color: '#5d4037', glasses: 'kare' },
    ];
    return clean(S[k % S.length]);
  }
  return { OPTIONS, DEFAULT, BGS, EXPRS, GESTURES, PROPS, gestureArms, handPos, headPos, clean, svg, standalone, background, sample, mouth, MOUTHS: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'X'] };
});
