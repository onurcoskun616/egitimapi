// YouTube Stüdyosu: "hareketli yazı + konuşan avatar" dikey video (1080x1920) sahneleri.
// Siyah zemin, vurgu rengi (varsayılan kırmızı), büyük başlıklar, numaralı maddeler, onay listeleri, mini grafikler, çağrı (CTA) kartı.
// render.mjs kare kare çağırır: motionPrepare(m) bir kez, motionFrame(m, P, t) her karede.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const K = require('../../public/kukla-char.js');
import { tarzFor, sceneFilter, torn } from './tarz.mjs';
let T = tarzFor('varsayilan');   // aktif görsel tarz (renk jetonları, yazı tipi…); motionPrepare ayarlar, motionFrame sahneye göre değiştirebilir

const OW = 1080, OH = 1920, FPS = 30;
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const f = n => (Math.round(n * 10) / 10).toString();
const clamp01 = x => Math.max(0, Math.min(1, x));
const eo = x => 1 - Math.pow(1 - clamp01(x), 3);                       // yumuşak çıkış
const back = x => { x = clamp01(x); const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };   // hafif taşan giriş
// dil: büyük harf (Türkçe i/İ), sayı biçimi ve "GÜN N" rozeti dile göre
const LOCALES = { tr: 'tr-TR', en: 'en-US', es: 'es-ES', pt: 'pt-BR', de: 'de-DE', fr: 'fr-FR' };
const DAYW = { tr: 'GÜN', en: 'DAY', es: 'DÍA', pt: 'DIA', de: 'TAG', fr: 'JOUR' };
const PILLW = (l, w) => ({ tr: `Yorumlara ${w} yaz`, en: `Comment "${w}"`, es: `Comenta "${w}"`, pt: `Comente "${w}"`, de: `Kommentiere "${w}"`, fr: `Commente « ${w} »` })[l] || `Yorumlara ${w} yaz`;
const CTAW = { tr: 'YORUMA YAZ', en: 'COMMENT', es: 'COMENTA', pt: 'COMENTE', de: 'KOMMENTIERE', fr: 'COMMENTE' };
let LANG = 'tr';
const up = s => T.upper ? String(s || '').toLocaleUpperCase(LANG) : String(s || '');
const THEMES = { kirmizi: '#ff2d2d', turuncu: '#ff8a1f', mavi: '#2d8cff', yesil: '#22c55e', mor: '#a855f7', sari: '#facc15' };
const GOOD = '#22c55e';
const FONT = 'Poppins';

function wrap(text, max) {   // kelimeleri satırlara böl (en fazla 3 satır)
  const ws = String(text || '').split(/\s+/).filter(Boolean), out = [''];
  for (const w of ws) { const c = out[out.length - 1]; if (c && (c + ' ' + w).length > max) { if (out.length === 3) { out[2] += ' ' + w; continue; } out.push(w); } else out[out.length - 1] = c ? c + ' ' + w : w; }
  const L = out.filter(Boolean);
  // *vurgu* satır sonunda bölündüyse her satırda kapat/aç (yıldızlar her satırda çift kalsın)
  for (let i = 0; i < L.length; i++) if (((L[i].match(/\*/g) || []).length) % 2 === 1) { L[i] += '*'; if (L[i + 1]) L[i + 1] = '*' + L[i + 1]; }
  return L;
}
// *yıldızlı* kelimeleri vurgu rengiyle yazan tspan'lar
const rich = (s, A, base = T.fg) => String(s || '').split(/(\*[^*]+\*)/).filter(Boolean).map(p => /^\*.*\*$/.test(p) ? `<tspan fill="${A}">${esc(p.slice(1, -1))}</tspan>` : `<tspan fill="${base}">${esc(p)}</tspan>`).join('');
let ACCENT = '#ff2d2d';
const text = (x, y, s, size, o = {}) => { if (!o.raw && /\*[^*]+\*/.test(String(s))) { s = rich(s, ACCENT, o.fill || T.fg); o = { ...o, raw: true }; } else if (!o.raw) s = String(s == null ? '' : s).replace(/\*/g, ''); return text0(x, y, s, size, o); };
const text0 = (x, y, s, size, o = {}) => `<text xml:space="preserve" x="${f(x)}" y="${f(y)}" text-anchor="${o.anchor || 'middle'}" font-family="'${T.font}'" font-weight="${T.fw || o.w || 800}" font-size="${Math.round(size * T.fs)}"${(o.ls || 0) + T.ls ? ` letter-spacing="${(o.ls || 0) + T.ls}"` : ''} fill="${o.fill || T.fg}"${o.op != null ? ` opacity="${f(o.op)}"` : ''}>${o.raw ? s : esc(s)}</text>`;

/* ---------- küçük çizim ikonları (emoji yazı tipine gerek yok) ---------- */
function icon(name, x, y, s, A) {
  const g = c => `<g transform="translate(${f(x)} ${f(y)}) scale(${(s / 100).toFixed(3)})">${c}</g>`;
  switch (name) {
    case 'play': return g(`<rect x="-50" y="-36" width="100" height="72" rx="20" fill="${A}"/><path d="M-14,-18 L22,0 L-14,18 Z" fill="${T.onA}"/>`);
    case 'para': return g(`<circle r="46" fill="#facc15"/><circle r="36" fill="none" stroke="#b58900" stroke-width="5"/><text y="20" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="56" fill="#7a5c00">₺</text>`);
    case 'yuz_yok': return g(`<rect x="-50" y="-50" width="100" height="100" rx="18" fill="${T.dim}"/><circle cy="-12" r="20" fill="${T.mute}"/><path d="M-34,40 C-30,10 30,10 34,40 Z" fill="${T.mute}"/><text y="-2" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="34" fill="#fff">?</text>`);
    case 'mikrofon': return g(`<rect x="-18" y="-50" width="36" height="62" rx="18" fill="${T.fg}"/><path d="M-32,0 C-32,34 32,34 32,0" fill="none" stroke="${T.fg}" stroke-width="8"/><rect x="-4" y="28" width="8" height="18" fill="${T.fg}"/><rect x="-22" y="44" width="44" height="8" rx="4" fill="${T.fg}"/>`);
    case 'ekran': return g(`<rect x="-52" y="-40" width="104" height="70" rx="8" fill="none" stroke="${T.fg}" stroke-width="8"/><path d="M-10,-18 L16,-5 L-10,8 Z" fill="${A}"/><rect x="-30" y="38" width="60" height="8" rx="4" fill="${T.fg}"/>`);
    case 'grafik': return g(`<rect x="-50" y="-44" width="100" height="88" rx="12" fill="${T.panel}"/><polyline points="-36,26 -14,4 4,14 34,-26" fill="none" stroke="${T.good}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`);
    case 'ampul': return g(`<circle cy="-10" r="34" fill="#facc15"/><rect x="-16" y="22" width="32" height="22" rx="5" fill="#bbb"/><path d="M-10,-6 L0,8 L10,-6" fill="none" stroke="#b58900" stroke-width="5"/>`);
    case 'saat': return g(`<circle r="46" fill="none" stroke="${T.fg}" stroke-width="8"/><path d="M0,-28 L0,0 L20,14" fill="none" stroke="${A}" stroke-width="8" stroke-linecap="round"/>`);
    case 'kilit': return g(`<rect x="-36" y="-6" width="72" height="54" rx="10" fill="${T.fg}"/><path d="M-22,-6 L-22,-26 C-22,-54 22,-54 22,-26 L22,-6" fill="none" stroke="${T.fg}" stroke-width="9"/><circle cy="18" r="8" fill="${A}"/>`);
    case 'hedef': return g(`<circle r="46" fill="${T.fg}"/><circle r="32" fill="${A}"/><circle r="18" fill="${T.fg}"/><circle r="7" fill="${A}"/>`);
    case 'kalp': return g(`<path d="M0,40 C-60,0 -40,-46 0,-20 C40,-46 60,0 0,40 Z" fill="${A}"/>`);
    case 'yildiz': return g(`<path d="M0,-48 L14,-14 L50,-14 L21,8 L32,44 L0,22 L-32,44 L-21,8 L-50,-14 L-14,-14 Z" fill="#facc15"/>`);
    case 'kullanici': return g(`<circle cy="-16" r="24" fill="${T.fg}"/><path d="M-42,44 C-38,6 38,6 42,44 Z" fill="${T.fg}"/>`);
    case 'arac': return g(`<path d="M-50,14 L-40,-14 C-36,-24 -28,-28 -18,-28 L20,-28 C30,-28 38,-22 42,-14 L52,14 L52,30 L-50,30 Z" fill="${A}"/><circle cx="-28" cy="32" r="13" fill="${T.fg}"/><circle cx="30" cy="32" r="13" fill="${T.fg}"/><rect x="-30" y="-20" width="56" height="18" rx="4" fill="${T.bg}"/>`);
    case 'anahtar': return g(`<rect x="-9" y="-30" width="18" height="80" rx="6" fill="#cfd4da"/><circle cy="-36" r="24" fill="#cfd4da"/><rect x="-9" y="-62" width="18" height="30" fill="${T.bg}"/>`);
    case 'tik': return g(`<circle r="46" fill="${T.good}"/><path d="M-20,2 L-4,18 L24,-14" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`);
    case 'carpi': return g(`<circle r="46" fill="${A}"/><path d="M-18,-18 L18,18 M18,-18 L-18,18" stroke="#fff" stroke-width="10" stroke-linecap="round"/>`);
    case 'soru': default: return g(`<circle r="46" fill="${T.dim}"/><text y="20" text-anchor="middle" font-family="${FONT}" font-weight="800" font-size="56" fill="${T.fg}">?</text>`);
  }
}
const ICONS = ['play', 'para', 'yuz_yok', 'mikrofon', 'ekran', 'grafik', 'ampul', 'saat', 'kilit', 'hedef', 'kalp', 'yildiz', 'kullanici', 'arac', 'anahtar', 'tik', 'carpi', 'soru'];

/* ---------- arka plan: siyah, ince ızgara, yıldızlar, altta vurgu renginde ışıma ---------- */
function backgroundSVG(A, t) {
  let st = ''; let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 70; k++) { const x = r() * OW, y = r() * OH, s = 0.8 + r() * 2.2, ph = r() * 6.3; st += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(s)}" fill="${T.fg}" opacity="${(0.15 + 0.35 * (0.5 + 0.5 * Math.sin(t * 1.3 + ph))).toFixed(2)}"/>`; }
  let grid = ''; for (let x = 0; x <= OW; x += 72) grid += `<line x1="${x}" y1="0" x2="${x}" y2="${OH}"/>`; for (let y = 0; y <= OH; y += 72) grid += `<line x1="0" y1="${y}" x2="${OW}" y2="${y}"/>`;
  return `<defs><radialGradient id="glow" cx="50%" cy="100%" r="70%"><stop offset="0" stop-color="${A}" stop-opacity="0.34"/><stop offset="0.55" stop-color="${A}" stop-opacity="0.07"/><stop offset="1" stop-color="${A}" stop-opacity="0"/></radialGradient>
    <radialGradient id="spot" cx="50%" cy="30%" r="55%"><stop offset="0" stop-color="${T.fg}" stop-opacity="0.05"/><stop offset="1" stop-color="${T.fg}" stop-opacity="0"/></radialGradient></defs>
    <rect width="${OW}" height="${OH}" fill="#0a0a0d"/><rect width="${OW}" height="${OH}" fill="url(#spot)"/><g stroke="${T.fg}" stroke-opacity="0.028" stroke-width="1">${grid}</g>${st}<rect width="${OW}" height="${OH}" fill="url(#glow)"/>`;
}

/* ---------- sahneler: u = sahne içi saniye, d = sahne süresi ---------- */
let HANDLE = '';
const TOP = 230;   // içerik alanının başı (rozetin altı)
function appear(u, delay, dur = 0.38) { const a = eo((u - delay) / dur); return { op: a, dy: (1 - a) * 40 }; }
const G = (a, inner, extra = '') => `<g opacity="${f(a.op)}" transform="translate(0 ${f(a.dy)})${extra}">${inner}</g>`;

function sceneSVG(s, u, d, A) {
  const out = []; const late = k => Math.min(d * 0.7, k);
  switch (s.type) {
    case 'sayi': {   // büyük rakam: sayarak artar
      if (s.top) out.push(G(appear(u, 0), text(540, TOP + 40, up(s.top), 42, { fill: T.mute, ls: 2 })));
      const m = String(s.value || '').match(/^(\D*?)([\d.,]+)(.*)$/); const k = eo(u / 0.9);
      let shown = s.value;
      if (m) { const D = LANG === 'en' ? '.' : ',', T = D === '.' ? ',' : '.', raw = m[2], n = +raw.split(T).join('').replace(D, '.'); if (Number.isFinite(n)) { const dec = (raw.split(D)[1] || '').length; shown = m[1] + (n * k).toLocaleString(LOCALES[LANG] || 'tr-TR', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3]; } }
      const sz = String(s.value || '').length > 9 ? 120 : 150;
      out.push(G(appear(u, 0.05, 0.3), text(540, TOP + 230, shown, sz, { fill: A, w: 800 })));
      if (s.label) wrap(up(s.label), 28).slice(0, 2).forEach((l, i) => out.push(G(appear(u, 0.5 + i * 0.08), text(540, TOP + 300 + i * 44, l, 34, { fill: T.sub, w: 600, ls: 1 }))));
      break;
    }
    case 'baslik': {
      if (s.ust) out.push(G(appear(u, 0), text(540, TOP + 120, up(s.ust), 46, { fill: T.mute, ls: 2 })));
      const ls = wrap(up(s.ana), 15); const sz = ls.some(l => l.length > 12) ? 78 : 92;
      ls.forEach((l, i) => out.push(G(appear(u, 0.25 + i * 0.12), text(540, TOP + 230 + i * (sz + 12), l, sz, { ls: 1 }))));
      break;
    }
    case 'vurgu': {   // büyük cümle; *kelime* vurgu renginde
      const ls = wrap(s.text, 17);
      ls.forEach((l, i) => out.push(G(appear(u, 0.1 + i * 0.14), text(540, TOP + 200 + i * 92, rich(up(l), A), 78, { raw: true }))));
      break;
    }
    case 'kart': {   // ürün / eğitim kartı
      const a = appear(u, 0, 0.45), y0 = TOP + 40;
      out.push(G(a, `<rect x="140" y="${y0}" width="800" height="330" rx="28" fill="${T.panel}" stroke="${A}" stroke-width="4"/><rect x="140" y="${y0}" width="800" height="110" rx="28" fill="${A}" fill-opacity="0.16"/>${icon(s.icon || 'play', 540, y0 + 58, 90, A)}
        ${text(540, y0 + 200, s.title || '', 56)}${s.sub ? text(540, y0 + 262, s.sub, 50, { fill: A }) : ''}${s.foot ? text(540, y0 + 308, up(s.foot), 22, { fill: T.mute, ls: 4, w: 600 }) : ''}`));
      if (s.alt) wrap(up(s.alt), 30).slice(0, 2).forEach((l, i) => out.push(G(appear(u, 0.5 + i * 0.08), text(540, y0 + 410 + i * 42, l, 32, { fill: T.sub, w: 700 }))));
      break;
    }
    case 'adimlar': {   // numaralı adım çizgisi; sırayla yanar
      const it = (s.items || []).slice(0, 6), n = it.length || 1, x0 = 140, x1 = 940, y = TOP + 330;
      if (s.title) wrap(up(s.title), 18).forEach((l, i) => out.push(G(appear(u, 0), text(540, TOP + 110 + i * 82, l, 72))));
      const act = s.active == null ? n : Math.max(0, Math.min(n, +s.active));
      const prog = eo((u - 0.3) / Math.max(0.8, Math.min(d - 0.6, 0.45 * n)));
      out.push(`<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="${T.dim}" stroke-width="6" opacity="${f(eo(u / 0.3))}"/><line x1="${x0}" y1="${y}" x2="${f(x0 + (x1 - x0) * prog * (act >= n ? 1 : Math.max(0, act - 0.5) / Math.max(1, n - 1)))}" y2="${y}" stroke="${A}" stroke-width="6"/>`);
      it.forEach((lab, i) => {
        const x = n === 1 ? 540 : x0 + (x1 - x0) * i / (n - 1), on = prog * n > i + 0.2 && i < act, done = on && (i < act - 1 || act >= n);
        const a = appear(u, 0.2 + i * 0.12);
        const last = s.final && i === n - 1;
        out.push(G(a, `<circle cx="${f(x)}" cy="${y}" r="38" fill="${on ? (last ? '#facc15' : A) : T.panel}" stroke="${on ? T.fg : T.dim}" stroke-width="4"/>`
          + (done && s.check ? `<path d="M${f(x - 15)},${y} l11,12 l21,-24" fill="none" stroke="${T.onA}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>` : text(x, y + 13, last ? String(s.final).slice(0, 3) : String(i + 1), 36, { fill: on && last ? '#3d2f00' : on ? T.onA : T.fg }))
          + wrap(lab, 10).slice(0, 2).map((l, k) => text(x, y + 84 + k * 30, l, 25, { w: 700, fill: on ? T.fg : T.mute })).join('')));
      });
      break;
    }
    case 'madde': {   // "01" + soru başlığı + görsel
      out.push(G(appear(u, 0, 0.3), text(540, TOP + 70, s.no || '01', 110, { fill: A })));
      const tl = wrap(up(s.title), 21).slice(0, 3);
      tl.forEach((l, i) => out.push(G(appear(u, 0.15 + i * 0.1), text(540, TOP + 160 + i * 72, l, 64))));
      out.push(visualSVG(s, u, d, A, TOP + 230 + (tl.length - 1) * 72));
      break;
    }
    case 'grafik': out.push(visualSVG({ ...s, visual: s.visual || 'trend' }, u, d, A, TOP + 60)); break;
    case 'liste': {   // onay listesi: maddeler sırayla tiklenir
      const it = (s.items || []).slice(0, 5), y0 = TOP + 40, gap = 112;
      if (s.title) out.push(G(appear(u, 0), text(540, y0 + 40, up(s.title), 52)));
      const off = s.title ? 90 : 0, step = Math.max(0.35, Math.min(0.9, (d - 1.2) / Math.max(1, it.length + 1)));
      it.forEach((x, i) => {
        const a = appear(u, 0.1 + i * 0.12), ck = eo((u - 0.5 - i * step) / 0.25);
        out.push(G(a, `<rect x="120" y="${y0 + off + i * gap}" width="840" height="88" rx="18" fill="${T.panel}" stroke="${T.line}" stroke-width="2"/>${text(160, y0 + off + i * gap + 56, `${String(i + 1).padStart(2, '0')}  ${x}`, 36, { anchor: 'start', w: 700 })}
          <g transform="translate(895 ${y0 + off + i * gap + 44}) scale(${f(Math.max(0.01, back(ck)))})"><circle r="30" fill="${T.good}"/><path d="M-13,1 l9,10 l18,-20" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></g>`));
      });
      if (s.sonuc) { const t0 = 0.5 + it.length * step; const a = eo((u - t0) / 0.35); out.push(`<g opacity="${f(a)}" transform="translate(540 ${y0 + off + it.length * gap + 120}) scale(${f(0.6 + 0.4 * back(a))})">${text(0, 0, up(s.sonuc), 96, { fill: s.sonuc_renk === 'vurgu' ? A : T.good })}</g>`); }
      break;
    }
    case 'ikonlar': out.push(visualSVG({ ...s, visual: 'ikonlar' }, u, d, A, TOP + 40, true)); break;
    case 'gorsel': if (T.kolaj && s.image_file) { out.push(collageSVG(s, u, d, A)); break; }
    // fall through
    case 'gorsel_': {   // büyük gerçek fotoğraf / teknik çizim, yavaş yakınlaşma, üstte başlık, üzerinde sırayla beliren etiketler
      if (!s.image_file) {   // görsel bulunamadı: boş kart yerine büyük başlık + etiketler
        const L = wrap(up(s.title || ''), 15); L.forEach((l, i) => out.push(G(appear(u, 0.05 + i * 0.1), text(540, TOP + 200 + i * 96, l, 88))));
        (s.points || []).slice(0, 3).forEach((pt, i) => { const a = appear(u, 0.5 + i * 0.35), w = Math.min(820, 110 + String(pt).length * 24), yy = TOP + 260 + L.length * 96 + i * 92;
          out.push(G(a, `<rect x="${f(540 - w / 2)}" y="${yy - 40}" width="${w}" height="74" rx="37" fill="${T.panel}" stroke="${A}" stroke-width="3"/><circle cx="${f(540 - w / 2 + 40)}" cy="${yy - 3}" r="11" fill="${A}"/>${text(540 + 14, yy + 10, up(pt), 34, { w: 700 })}`)); });
        break;
      }
      const tl = wrap(up(s.title || ''), 22).slice(0, 2);
      tl.forEach((l, i) => out.push(G(appear(u, 0.05 + i * 0.08), text(540, TOP + 40 + i * 70, l, 60))));
      const y0 = TOP + 80 + (tl.length - 1) * 70 + (tl.length ? 0 : -60);
      out.push(imageCard(s, u, d, A, 80, y0, 920, 540, 'g' + (s.line == null ? '' : s.line)));
      (s.points || []).slice(0, 3).forEach((pt, i) => { const a = eo((u - 0.7 - i * Math.max(0.5, (d - 1.4) / 3)) / 0.3); if (a <= 0) return; const w = Math.min(560, 70 + String(pt).length * 19), yy = y0 + 540 - 34 - (s.points.length - 1 - i) * 70;
        out.push(`<g opacity="${f(a)}" transform="translate(${f(110 - (1 - a) * 30)} ${f(yy)})"><rect x="0" y="-30" width="${w}" height="58" rx="29" fill="${T.bg}" fill-opacity="0.82" stroke="${A}" stroke-width="3"/><circle cx="30" cy="-1" r="9" fill="${A}"/>${text(52, 11, up(pt), 28, { anchor: 'start', w: 700 })}</g>`); });
      break;
    }
    case 'terminal': {   // terminal: komut harf harf yazılır, sonra ✓ satırları düşer
      const ls = (s.lines || []).slice(0, 4), h = 150 + ls.length * 62, y0 = TOP + 30, cmd = '> ' + (s.cmd || ''), ty = cmd.slice(0, Math.ceil(cmd.length * eo((u - 0.25) / 0.8)));
      out.push(G(appear(u, 0), `<rect x="90" y="${y0}" width="900" height="${h}" rx="22" fill="${T.panel}" stroke="${T.line}" stroke-width="2"/><rect x="90" y="${y0}" width="900" height="54" rx="22" fill="${T.dim}" fill-opacity="0.5"/>`
        + ['#ff5f57', '#febc2e', '#28c840'].map((c, i) => `<circle cx="${130 + i * 34}" cy="${y0 + 27}" r="10" fill="${c}"/>`).join('')
        + `<text x="130" y="${y0 + 112}" font-family="'IBM Plex Mono', monospace" font-weight="600" font-size="38" fill="${A}" xml:space="preserve">${esc(ty)}${Math.sin(u * 9) > 0 || ty.length < cmd.length ? '▌' : ' '}</text>`));
      ls.forEach((x, i) => { const a = appear(u, 1.15 + i * 0.4, 0.25); out.push(G(a, `<text x="130" y="${y0 + 178 + i * 62}" font-family="'IBM Plex Mono', monospace" font-size="32" fill="${T.sub}" xml:space="preserve"><tspan fill="${T.good}">✓ </tspan>${esc(x)}</text>`)); });
      break;
    }
    case 'dalga': {   // ses dalgası: boşluklar işaretlenir → KES! → kısalır; süre önce → sonra
      const y0 = TOP + 40, cut = eo((u - 1.1) / 0.6), N = 64, gaps = [9, 21, 33, 45, 56];
      if (s.title) out.push(G(appear(u, 0), text(110, y0, up(s.title), 30, { anchor: 'start', fill: T.mute, ls: 3 })));
      const shrink = 1 - 0.18 * cut, W0 = 860 * shrink, x0 = 540 - W0 / 2; let bars = '';
      for (let i = 0; i < N; i++) { const g = gaps.includes(i), hgt = g ? 6 : 30 + 110 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)); if (g && cut > 0.95) continue;
        const x = x0 + (i / (N - 1)) * W0; bars += `<rect x="${f(x - 5)}" y="${f(y0 + 150 - hgt / 2)}" width="10" height="${f(hgt)}" rx="5" fill="${g ? '#9aa0a6' : A}" opacity="${g ? f(1 - cut) : 1}"/>`; }
      out.push(G(appear(u, 0.1), `<rect x="80" y="${y0 + 40}" width="920" height="220" rx="22" fill="${T.panel}" stroke="${T.line}" stroke-width="2"/>${bars}`));
      const ks = eo((u - 0.75) / 0.25), kf = u > 1.6 ? Math.max(0, 1 - (u - 1.6) / 0.6) : 1;
      if (ks > 0) out.push(`<g opacity="${f(kf)}" transform="translate(860 ${y0 + 60}) rotate(-12) scale(${f(0.4 + 0.6 * back(ks))})"><path d="${Array.from({ length: 20 }, (_, i) => { const a = i * Math.PI / 10, r = i % 2 ? 62 : 90; return `${i ? 'L' : 'M'}${f(r * Math.cos(a))},${f(r * Math.sin(a) * 0.75)}`; }).join(' ')} Z" fill="#ffd84d" stroke="#1b1b1b" stroke-width="4"/>${text(0, 14, up(s.kes || 'KES!'), 40, { fill: '#1b1b1b', w: 900 })}</g>`);
      if (s.etiket) out.push(G(appear(u, 1.3), text(540, y0 + 320, s.etiket, 40, { fill: A })));
      if (s.once || s.sonra) { const a = appear(u, 1.6); out.push(G(a, `<rect x="210" y="${y0 + 360}" width="260" height="76" rx="38" fill="none" stroke="#ff4d4d" stroke-width="4"/>${text(340, y0 + 410, s.once || '', 36, { fill: '#ff6b6b' })}<path d="M500,${y0 + 398} h70 m-18,-16 l18,16 l-18,16" fill="none" stroke="${T.fg}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><rect x="610" y="${y0 + 360}" width="260" height="76" rx="38" fill="${T.good}" fill-opacity="0.15" stroke="${T.good}" stroke-width="4"/>${text(740, y0 + 410, s.sonra || '', 36, { fill: T.good })}`)); }
      break;
    }
    case 'paket': {   // kilitli paket + gönderi kartı: el dokunur → kalp dolar → kelime yazılır → kilit açılır
      const y0 = TOP + 20, tap = eo((u - 1.0) / 0.2), typed = up(s.kelime || '').slice(0, Math.ceil(up(s.kelime || '').length * eo((u - 1.5) / 0.6))), open = eo((u - 2.3) / 0.3);
      out.push(G(appear(u, 0), `<g transform="translate(540 ${y0 + 120})"><rect x="-190" y="-60" width="380" height="190" rx="18" fill="#f08a24" stroke="#b55d0c" stroke-width="6"/><rect x="-210" y="-95" width="420" height="60" rx="14" fill="#ff9e3d" stroke="#b55d0c" stroke-width="6"/>${text(0, 50, up(s.title || 'PAKET'), Math.min(44, Math.floor(700 / Math.max(6, (s.title || '').length))), { fill: '#fff4e0', w: 900 })}`
        + `<g transform="translate(230 -40)"><path d="M-22,-10 v-18 a22,22 0 0 1 44,0 v${f(-14 * open)}" fill="none" stroke="#ffd84d" stroke-width="9" stroke-linecap="round" transform="${open > 0 ? `rotate(${f(-35 * open)} 22 -10)` : ''}"/><rect x="-32" y="-12" width="64" height="52" rx="10" fill="#ffd84d" stroke="#8a6d00" stroke-width="4"/></g></g>`));
      out.push(G(appear(u, 0.4), `<rect x="110" y="${y0 + 300}" width="860" height="200" rx="24" fill="${T.panel}" stroke="${T.line}" stroke-width="2"/><circle cx="180" cy="${y0 + 360}" r="34" fill="${A}"/>${text(232, y0 + 352, (HANDLE || '@kanal'), 30, { anchor: 'start', w: 700 })}${text(232, y0 + 390, s.alt || '', 24, { anchor: 'start', w: 500, fill: T.mute })}`
        + `<g transform="translate(900 ${y0 + 365}) scale(${f(1 + 0.25 * Math.sin(Math.min(1, tap) * Math.PI))})"><path d="M0,14 C-26,-6 -24,-26 -10,-26 C-3,-26 0,-20 0,-16 C0,-20 3,-26 10,-26 C24,-26 26,-6 0,14 Z" fill="${tap > 0.5 ? '#ff3b5c' : 'none'}" stroke="${tap > 0.5 ? '#ff3b5c' : T.fg}" stroke-width="4"/></g>`
        + `<rect x="150" y="${y0 + 418}" width="780" height="60" rx="30" fill="${T.bg}" stroke="${T.line}" stroke-width="2"/>${text(180, y0 + 458, typed || '…', 30, { anchor: 'start', w: 800, fill: typed ? T.fg : T.mute })}`));
      const hx = 900 + 120 * (1 - eo(u / 0.9)) - (u > 1.3 ? 640 * eo((u - 1.3) / 0.4) : 0), hy = y0 + 400 + 180 * (1 - eo(u / 0.9)) + (u > 1.3 ? 70 * eo((u - 1.3) / 0.4) : 0) - 14 * Math.max(0, Math.sin(tap * Math.PI));
      out.push(`<g transform="translate(${f(hx)} ${f(hy)}) rotate(-20)" opacity="${f(eo(u / 0.3) * (u > 2.4 ? Math.max(0, 1 - (u - 2.4) / 0.4) : 1))}"><rect x="-16" y="0" width="32" height="150" rx="16" fill="#f2c9a0" stroke="#b9875a" stroke-width="3"/><circle cy="4" r="16" fill="#f2c9a0" stroke="#b9875a" stroke-width="3"/></g>`);
      break;
    }
    case 'cta': {   // yoruma yaz + kelime + bağlantı
      out.push(G(appear(u, 0), text(540, TOP + 70, up(s.ust || CTAW[LANG] || CTAW.tr), 70)));
      const w = up(s.kelime || ''), typed = w.slice(0, Math.ceil(w.length * eo((u - 0.35) / 0.6)));
      out.push(G(appear(u, 0.2), `<rect x="140" y="${TOP + 120}" width="800" height="150" rx="24" fill="${T.panel}" stroke="${T.line}" stroke-width="3"/><circle cx="215" cy="${TOP + 195}" r="22" fill="${T.dim}"/>${text(265, TOP + 218, typed, 72, { anchor: 'start', fill: A })}<rect x="${f(270 + typed.length * 46)}" y="${TOP + 160}" width="5" height="72" fill="${T.fg}" opacity="${Math.sin(u * 9) > 0 ? 1 : 0}"/>`));
      if (s.alt) out.push(G(appear(u, 0.9), `<rect x="190" y="${TOP + 330}" width="700" height="92" rx="20" fill="none" stroke="${A}" stroke-width="4"/>${icon('kalp', 255, TOP + 376, 40, A)}${text(300, TOP + 388, s.alt, Math.max(22, Math.min(34, Math.floor(1050 / Math.max(1, String(s.alt).length)))), { anchor: 'start', w: 700 })}`));
      const ar = eo((u - 1.3) / 0.3), bob = Math.sin(u * 6) * 10;
      if (s.son) out.push(`<g opacity="${f(ar)}"><path d="M540,${f(TOP + 450 + bob)} l0,60 M515,${f(TOP + 490 + bob)} l25,25 l25,-25" fill="none" stroke="${A}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></g>`, G(appear(u, 1.5), text(540, TOP + 620, up(s.son), 66, { fill: A })));
      break;
    }
  }
  return out.join('');
}
// yuvarlak köşeli görsel kartı; görsel yavaşça yakınlaşır (Ken Burns), yoksa yer tutucu ikon
function imageCard(s, u, d, A, x, y, w, h, id) {
  const a = appear(u, 0.1, 0.45), k = 1 + 0.08 * clamp01(u / Math.max(1, d)), cx = x + w / 2, cy = y + h / 2, dx = -14 * clamp01(u / Math.max(1, d));
  const inner = s.image_file ? `<g clip-path="url(#clip-${id})"><g transform="translate(${f(cx + dx)} ${f(cy)}) scale(${k.toFixed(4)}) translate(${-cx} ${-cy})"><image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" href="${s.image_file}" xlink:href="${s.image_file}"/></g></g>`
    : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${T.panel}"/>${icon('ekran', cx, cy, 160, A)}`;
  return G(a, `<defs><clipPath id="clip-${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="26"/></clipPath></defs>${inner}<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="26" fill="none" stroke="${A}" stroke-opacity="0.85" stroke-width="4"/>`);
}
// KOLAJ (Vox tarzı): yırtık kâğıt katmanlar + figürün arkasında dev başlık + kesilmiş figür (ya da yırtık kenarlı baskı) + el yazısı not; katmanlar farklı hızda kayar
function collageSVG(s, u, d, A) {
  const p = clamp01(u / Math.max(1, d)), id = 'k' + (s.line == null ? 'x' : s.line), seed = (s.line || 0) + 3, o = [];
  const lay = (dx, inner, a = 1) => `<g opacity="${f(a)}" transform="translate(${f(dx)} 0)">${inner}</g>`;
  const pts = (s.points || []).slice(0, 3), cut = !!s.cut_file, script = cut ? pts[0] : '', notes = cut ? pts.slice(1) : pts;
  // 1) kâğıt tabaka + gazete parçası
  const a1 = eo(u / 0.35);
  o.push(lay(-14 * p, `<g transform="translate(0 ${f(30 * (1 - a1))}) rotate(-3 540 900)"><path d="${torn(150, 430, 780, 860, seed, 8)}" fill="#000" opacity="0.28" transform="translate(12 16)"/><path d="${torn(150, 430, 780, 860, seed, 8)}" fill="#ece0c2"/>`
    + `<g transform="rotate(5 760 500)"><path d="${torn(600, 400, 330, 230, seed + 1, 5)}" fill="#d9d2c0"/>${Array.from({ length: 7 }, (_, i) => `<rect x="${625 + (i % 2) * 10}" y="${425 + i * 27}" width="${270 - (i % 3) * 30}" height="9" fill="#6d675a" opacity="0.45"/>`).join('')}</g></g>`, a1));
  // 2) dev başlık (figürün arkasında) + el yazısı
  const title = up(s.title || ''), words = title.split(/\s+/).filter(Boolean);
  const lines = title.length > 11 && words.length > 1 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [title];
  let big = Math.min(250, Math.floor(880 / Math.max(3, Math.max(...lines.map(l => l.length)) * 0.5)));
  const ty = cut ? 860 : 600, a2 = eo((u - 0.15) / 0.3);
  big = Math.min(big, Math.floor((ty - 300) / Math.max(1, lines.length - 1 + 0.9)));   // başlık rozetin altında kalsın
  if (title) o.push(lay(-26 * p, `<g transform="translate(540 ${ty}) scale(${f(0.85 + 0.15 * back(a2))}) translate(-540 ${-ty})">${lines.map((l, i) => `<text x="540" y="${f(ty - (lines.length - 1 - i) * big * 0.92)}" text-anchor="middle" font-family="'Anton'" font-size="${big}" fill="${A}" stroke="#7a0f0c" stroke-width="3" letter-spacing="2">${esc(l)}</text>`).join('')}</g>`, a2));
  if (script) { const a3 = eo((u - 0.45) / 0.35); o.push(lay(-30 * p, `<text x="${f(540 - big * 0.6)}" y="${f(ty - (lines.length - 1) * big * 0.92 - big * 0.95)}" font-family="'Caveat'" font-weight="700" font-size="84" fill="${A}" transform="rotate(-7 400 ${ty - big})" opacity="${f(a3)}">${esc(script)}</text>`)); }
  // 3) figür: kesilmiş (gölgeli) ya da yırtık kenarlı fotoğraf baskısı + bant
  const a4 = eo((u - 0.25) / 0.45);
  if (cut) {
    const ar = +s.cut_ar || 0.6; let hh = 1080, ww = hh * ar; if (ww > 860) { ww = 860; hh = ww / ar; }
    const x = 540 - ww / 2, yb = 1640, y = yb - hh, sc = 0.94 + 0.06 * eo(u / 0.6) + 0.03 * p;
    o.push(lay(-44 * p, `<defs><filter id="sh${id}" x="-10%" y="-10%" width="130%" height="130%"><feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.55 0"/><feGaussianBlur stdDeviation="9"/><feOffset dx="14" dy="18" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`
      + `<ellipse cx="540" cy="${yb - 6}" rx="${f(ww * 0.42)}" ry="26" fill="#000" opacity="0.3"/><g transform="translate(540 ${yb}) scale(${f(sc)}) translate(-540 ${-yb})"><image x="${f(x)}" y="${f(y + 40 * (1 - a4))}" width="${f(ww)}" height="${f(hh)}" href="${s.cut_file}" xlink:href="${s.cut_file}" filter="url(#sh${id})"/></g>`, a4));
  } else {
    const x = 170, y = 640, w = 740, h = 560, k = 1 + 0.06 * p;
    o.push(lay(-40 * p, `<g transform="translate(0 ${f(40 * (1 - a4))}) rotate(2.5 540 920)"><path d="${torn(x, y, w, h, seed + 5, 6)}" fill="#000" opacity="0.3" transform="translate(12 16)"/><path d="${torn(x - 14, y - 14, w + 28, h + 28, seed + 6, 6)}" fill="#f4ecd6"/>`
      + `<defs><clipPath id="cp${id}"><path d="${torn(x, y, w, h, seed + 5, 6)}"/></clipPath></defs><g clip-path="url(#cp${id})"><g transform="translate(540 ${y + h / 2}) scale(${f(k)}) translate(-540 ${-(y + h / 2)})"><image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" href="${s.image_file}" xlink:href="${s.image_file}"/></g></g>`
      + `<rect x="${x - 30}" y="${y - 22}" width="150" height="46" fill="#efe6cf" opacity="0.8" transform="rotate(-28 ${x + 45} ${y})"/><rect x="${x + w - 110}" y="${y + h - 26}" width="150" height="46" fill="#efe6cf" opacity="0.8" transform="rotate(-28 ${x + w - 35} ${y + h})"/></g>`, a4));
  }
  // 4) el yazısı not kâğıdı (tikli maddeler)
  if (notes.length) {
    const nx = cut ? 700 : 600, ny = cut ? 1150 : 1250, nh = 70 + notes.length * 62, a5 = eo((u - 0.7) / 0.35);
    let n = `<g transform="rotate(4 ${nx + 150} ${ny})"><path d="${torn(nx, ny, 320, nh, seed + 9, 5)}" fill="#000" opacity="0.25" transform="translate(8 10)"/><path d="${torn(nx, ny, 320, nh, seed + 9, 5)}" fill="#f3ead2"/>`;
    notes.forEach((t, i) => { const c = eo((u - 1.0 - i * Math.max(0.4, (d - 1.6) / Math.max(1, notes.length))) / 0.25), yy = ny + 62 + i * 62;
      n += `<rect x="${nx + 24}" y="${yy - 30}" width="32" height="32" fill="none" stroke="#3b2f2a" stroke-width="3"/>${c > 0 ? `<path d="M${nx + 28},${yy - 14} l9,10 l18,-22" fill="none" stroke="${A}" stroke-width="5" stroke-linecap="round" opacity="${f(c)}"/>` : ''}<text x="${nx + 70}" y="${yy}" font-family="'Caveat'" font-weight="700" font-size="40" fill="#2a2420">${esc(String(t).slice(0, 18))}</text>`; });
    o.push(lay(-58 * p, n + '</g>', a5));
  }
  return o.join('');
}
// "madde"/"grafik" sahnelerinin görseli
function visualSVG(s, u, d, A, y0, big) {
  const v = s.visual || 'yok';
  if (v === 'gorsel') return s.image_file ? imageCard(s, u, d, A, 130, y0 + 10, 820, 470, 'm' + (s.line == null ? '' : s.line)) : '';
  if (v === 'izgara') {   // 10x10 kutu; ilk "value" kadarı dolar
    const N = Math.max(1, Math.min(100, Math.round(+s.value || 10))), fill = Math.floor(N * eo((u - 0.3) / Math.min(1.6, d * 0.5)));
    let g = ''; for (let k = 0; k < 100; k++) { const x = 290 + (k % 10) * 52, y = y0 + 10 + Math.floor(k / 10) * 36; g += k < fill ? `<rect x="${x}" y="${y}" width="42" height="28" rx="6" fill="${A}"/><path d="M${x + 17},${y + 7} l11,7 l-11,7 z" fill="${T.onA}"/>` : `<rect x="${x}" y="${y}" width="42" height="28" rx="6" fill="${T.panel}" stroke="${T.line}"/>`; }
    return g + text(540, y0 + 410, `${fill}/100`, 40);
  }
  if (v === 'trend' || v === 'trend_up' || v === 'trend_down' || v === 'carpi') {
    const it = (s.items && s.items.length ? s.items : [{ label: 'KANAL 1', trend: v === 'trend_down' ? 'down' : 'up' }, { label: 'KANAL 2', trend: v === 'trend_down' ? 'down' : 'up' }]).slice(0, 2);
    let g = ''; const pr = eo((u - 0.2) / 1.0);
    it.forEach((x, i) => {
      const cx = it.length === 1 ? 540 : 300 + i * 480, y = y0 + 20, upT = x.trend !== 'down' && x.trend !== 'flat';
      const pts = upT ? [[0, 80], [40, 66], [80, 72], [120, 44], [160, 52], [200, 20], [240, 6]] : x.trend === 'flat' ? [[0, 50], [40, 56], [80, 48], [120, 54], [160, 50], [200, 52], [240, 50]] : [[0, 10], [40, 22], [80, 18], [120, 46], [160, 40], [200, 66], [240, 80]];
      const L = 300; const a = appear(u, 0.1 + i * 0.15);
      g += G(a, `<rect x="${cx - 190}" y="${y}" width="380" height="200" rx="18" fill="${T.panel}" stroke="${T.line}" stroke-width="2"/>${text(cx - 165, y + 40, up(x.label || ''), 22, { anchor: 'start', w: 700, fill: T.mute })}
        <polyline points="${pts.map(p => `${cx - 130 + p[0]},${y + 70 + p[1]}`).join(' ')}" fill="none" stroke="${upT ? '#38bdf8' : x.trend === 'flat' ? T.mute : A}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="${L}" stroke-dashoffset="${f(L * (1 - pr))}"/>
        <g transform="translate(${cx + 150} ${y + 28}) scale(${f(Math.max(0.01, back((u - 1 - i * 0.15) / 0.3)))})"><circle r="24" fill="${upT ? T.good : x.trend === 'flat' ? T.dim : A}"/><path d="${upT ? 'M0,-11 L11,3 M0,-11 L-11,3 M0,-11 L0,12' : x.trend === 'flat' ? 'M-12,0 L12,0' : 'M0,11 L11,-3 M0,11 L-11,-3 M0,11 L0,-12'}" stroke="#fff" stroke-width="5" stroke-linecap="round"/></g>`);
    });
    if (v === 'carpi' || s.verdict) {   // "talep yok" kartı: büyük X
      const a = eo((u - 1.1) / 0.3);
      g += `<g opacity="${f(a)}" transform="translate(540 ${y0 + 360}) scale(${f(0.5 + 0.5 * back(a))})"><rect x="-200" y="-110" width="400" height="220" rx="20" fill="${T.panel}" stroke="${T.line}" stroke-width="2"/>${text(-175, -72, up(s.verdict || 'TALEP YOK'), 22, { anchor: 'start', w: 700, fill: T.mute })}<path d="M-60,-40 L60,70 M60,-40 L-60,70" stroke="${A}" stroke-width="18" stroke-linecap="round"/></g>`;
    }
    return g;
  }
  if (v === 'ikonlar') {
    const it = (s.items || []).slice(0, 3); let g = '';
    if (big && s.title) g += G(appear(u, 0), text(540, y0 + 40, up(s.title), 58));
    const yy = y0 + (big && s.title ? 110 : 20);
    it.forEach((x, i) => { const cx = it.length === 1 ? 540 : 230 + i * (620 / Math.max(1, it.length - 1)); const a = appear(u, 0.25 + i * 0.25);
      g += G(a, `<rect x="${cx - 130}" y="${yy}" width="260" height="250" rx="22" fill="${T.panel}" stroke="${i === it.length - 1 && s.son_vurgu ? A : T.line}" stroke-width="3"/>${icon(x.icon || 'soru', cx, yy + 105, 100, A)}${(() => { const L = wrap(up(x.label || ''), 13).slice(0, 2); return L.map((l, k) => text(cx, yy + (L.length > 1 ? 200 : 215) + k * 30, l, L.length > 1 ? 24 : 28, { w: 700 })).join(''); })()}`); });
    return g;
  }
  if (v === 'tik' || v === 'carpi_tek') { const a = eo((u - 0.3) / 0.3); return `<g transform="translate(540 ${y0 + 160}) scale(${f(Math.max(0.01, back(a)) * 2)})">${icon(v === 'tik' ? 'tik' : 'carpi', 0, 0, 100, A)}</g>`; }
  if (v && v.startsWith('ikon:')) { const a = eo((u - 0.2) / 0.3); return `<g transform="translate(540 ${y0 + 170}) scale(${f(Math.max(0.01, back(a)) * 2.2)})">${icon(v.slice(5), 0, 0, 100, A)}</g>`; }
  return '';
}

/* ---------- hazırlık ve kare ---------- */
// Sahnenin içerik yüksekliğine göre aşağı kaydırma: içerik üstte yığılmasın, avatarın üstündeki alanın ortasına otursun
function shiftOf(s) {
  const n = (s.items || []).length;
  switch (s.type) {
    case 'baslik': return 190; case 'vurgu': return 170; case 'sayi': return 160; case 'kart': return 70; case 'cta': return 30;
    case 'adimlar': return 140; case 'liste': return Math.max(20, 60 + (5 - n) * 50 - (s.title ? 40 : 0)); case 'grafik': return 110; case 'ikonlar': return 120;
    case 'gorsel': return 0; case 'terminal': return Math.max(60, 150 - (s.lines || []).length * 30); case 'dalga': return 90; case 'paket': return 20;
    case 'madde': return s.visual === 'izgara' || s.visual === 'gorsel' ? 0 : /^(trend|carpi)/.test(s.visual || '') ? 30 : s.visual === 'yok' ? 170 : 70;
    default: return 0;
  }
}
export function motionPrepare(m) {
  const mo = m.motion, total = m.sec; LANG = LOCALES[mo.lang] ? mo.lang : 'tr';
  const sc = mo.scenes.slice().sort((a, b) => a.t0 - b.t0); sc[0].t0 = 0; sc.forEach((s, k) => { s.t1 = k + 1 < sc.length ? sc[k + 1].t0 : total; });
  // altyazı grupları: sahne içinde en fazla 6 kelime; o sahnenin vurgu kelimeleri renkli
  const norm = w => String(w).toLocaleLowerCase(LANG).replace(/[^\p{L}\p{N}]/gu, '');
  const groups = [];
  m.timeline.forEach((l, li) => {
    const emph = new Set(((sc.find(s => s.line === li) || {}).emph || []).flatMap(e => String(e).split(/\s+/)).map(norm).filter(Boolean));
    const ws = (l.w || []).map(w => [w[0], w[1], w[2], emph.has(norm(w[0]))]);
    // önce cümlelere böl (. ! ? … ile biten kelimede), sonra her cümleyi ~30 karakterlik dengeli parçalara ayır
    const sents = []; let cur = [];
    ws.forEach((w, j) => { cur.push(w); if (/[.!?…]["'”»)]*$/.test(w[0]) || j === ws.length - 1) { sents.push(cur); cur = []; } });
    for (const se of sents) {
      const len = se.reduce((a, w) => a + w[0].length + 1, 0), n = Math.max(1, Math.ceil(len / 32)), target = len / n;
      let part = [], acc = 0, made = 0;
      se.forEach((w, j) => {
        part.push(w); acc += w[0].length + 1;
        const rest = se.length - j - 1, soft = /[,;:]$/.test(w[0]);
        if (j === se.length - 1 || (made < n - 1 && rest >= 2 && (acc >= target * (made + 1) || (soft && acc >= target * (made + 1) * 0.7)))) { groups.push({ t0: part[0][1], t1: part[part.length - 1][2], words: part }); part = []; made++; }
      });
      if (part.length) groups.push({ t0: part[0][1], t1: part[part.length - 1][2], words: part });
    }
  });
  // avatarın enerjisi (konuşurken jest büyür)
  const N = Math.ceil(total * FPS) + 2, e = new Float32Array(N);
  for (const l of m.timeline) for (const c of l.cues || []) { const OPEN = { X: 0, A: 0.1, B: 0.45, C: 0.7, D: 1, E: 0.6, F: 0.35, G: 0.4, H: 0.55 }; for (let i = Math.max(0, Math.floor((l.cue0 + c.start) * FPS)); i < Math.min(N, Math.ceil((l.cue0 + c.end) * FPS)); i++) e[i] = Math.max(e[i], OPEN[c.value] || 0); }
  const smooth = new Float32Array(N); let v = 0; for (let i = 0; i < N; i++) { v += (e[i] - v) * 0.1; smooth[i] = v; }
  const blinks = []; { let t = 0.8; let seed = 3; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647; while (t < total) { blinks.push(t); t += 2.2 + r() * 2.8; } }
  T = tarzFor(mo.tarz || m.tarz); HANDLE = mo.handle || '';
  const A = T.id !== 'varsayilan' && T.A ? T.A : THEMES[mo.theme] || (/^#[0-9a-f]{6}$/i.test(mo.theme || '') ? mo.theme : THEMES.kirmizi); ACCENT = A;
  return { scenes: sc, groups, smooth, blinks, N, A, T0: T };
}

function avatarSVG(m, P, s, t) {
  const h = m.hosts[0]; if (!h || m.motion.avatar === false) return '';
  if (T.kolaj && s.type === 'gorsel' && s.image_file) return '';   // kolajda figür sahnesi avatarsız
  const u = t - s.t0, side = s.side === 'sol' ? 'sol' : 'sag', x = side === 'sol' ? 210 : 870, dir = side === 'sol' ? 1 : -1;
  const fr = Math.min(P.N - 1, Math.floor(t * FPS)), g = P.smooth[fr];
  let mouth = 'X'; const l = m.timeline.find(x => t >= x.t0 - 0.02 && t <= x.t1 + 0.05);
  if (l) { const uu = t - l.cue0; const c = (l.cues || []).find(c => uu >= c.start && uu < c.end); mouth = c ? c.value : 'X'; }
  let blink = 0; for (const b of P.blinks) if (t >= b && t < b + 0.14) blink = Math.sin(Math.PI * (t - b) / 0.14);
  const gesture = s.gesture || 'isaret', arms = K.gestureArms(gesture, t, dir, null) || {};
  const st = { mouth, blink, look: [dir * 0.6, 0.05], tilt: 3 * Math.sin(t * 1.3) + 4 * g * Math.sin(t * 2.6), nod: 3 * Math.sin(t * 2.1), brow: 0.15 + 0.5 * g, breath: 0.5 + 0.5 * Math.sin(t * 1.6), expr: s.expr || 'mutlu', t, ...arms };
  const pop = back(u / 0.35), sc = 0.84 * (0.92 + 0.08 * pop), bob = Math.sin(t * 2.2) * 6;
  return `<g transform="translate(${x} ${f(1650 + bob)}) scale(${f(sc)})">${K.svg(h.spec, st, dir, { headUrl: h.headData, uid: 'av' })}</g>`;
}

// sahneye göre tarz jetonları (flaş kesmeleri, renk kodu, casus jeneriği sahne sahne değişir)
const tokensFor = (P, k) => { const B = P.T0; if (!B.per) return { T: B, A: P.A }; const x = { ...B, ...B.per(k, B) }; return { T: x, A: x.A || P.A }; };
const RX = (svg, k) => k === 1 ? svg : svg.replace(/ rx="([\d.]+)"/g, (_, v) => ` rx="${f(+v * k)}"`);
export function motionFrame(m, P, t) {
  const mo = m.motion;
  let s = P.scenes[0]; for (const x of P.scenes) if (x.t0 <= t + 1e-6) s = x;
  const u = t - s.t0, d = s.t1 - s.t0, k = P.scenes.indexOf(s), prev = k > 0 ? P.scenes[k - 1] : null, X = 0.35;
  const cur = tokensFor(P, k); T = cur.T; const A = cur.A; ACCENT = A;
  const ctx = { lang: LANG, series: mo.series, title: m.title };
  let o = T.back ? T.back(t, k, T, ctx) : backgroundSVG(A, t);
  const flt = sceneFilter(T, t); if (flt) o += flt;
  const wrapF = svg => flt ? `<g filter="url(#tzf)">${svg}</g>` : svg;
  // üst satır: seri rozeti (GÜN N + seri adı) ve kanal adı
  if (mo.day || mo.series) { const lab = mo.day ? `${DAYW[LANG] || DAYW.tr} ${mo.day}${mo.total ? '/' + mo.total : ''}` : ''; const w = lab.length * 19 + 34;
    o += (lab ? `<rect x="44" y="56" width="${w}" height="50" rx="${f(12 * T.rx)}" fill="${A}"/>${text(44 + w / 2, 92, lab, 28, { fill: T.onA })}` : '') + (mo.series ? text(lab ? 44 + w + 16 : 44, 90, mo.series, 26, { anchor: 'start', w: 500, fill: T.sub }) : ''); }
  if (mo.handle) o += text(OW - 44, 90, mo.handle, 26, { anchor: 'end', w: 600, fill: T.mute });
  // kalıcı yorum rozeti ("Yorumlara PAKET yaz"): 2. saniyeden sonra sol üstte, kapanış sahnesinde gizlenir
  if (mo.pill && mo.cta_word && t > 2 && !['cta', 'paket'].includes(s.type)) { const tx = PILLW(LANG, up(mo.cta_word)), w = tx.length * 15 + 70, a = eo((t - 2) / 0.4);
    o += `<g opacity="${f(a)}" transform="translate(44 ${mo.day || mo.series ? 122 : 56})"><rect width="${w}" height="46" rx="23" fill="${T.bg}" fill-opacity="0.85" stroke="${A}" stroke-width="3"/>${icon('kalp', 30, 23, 22, A)}${text(52, 32, tx, 24, { anchor: 'start', w: 700, fill: T.fg })}</g>`; }
  if (prev && u < X && !P.T0.per) { const pd = prev.t1 - prev.t0; o += wrapF(`<g opacity="${f(1 - eo(u / X))}" transform="translate(0 ${shiftOf(prev)})">${RX(sceneSVG(prev, pd + u, pd, A), T.rx)}</g>`); }
  o += wrapF(`<g transform="translate(0 ${shiftOf(s)})">${RX(sceneSVG(s, u, d, A), T.rx)}</g>`);
  o += avatarSVG(m, P, s, t);
  // altyazı (alt orta, iki satır; vurgu kelimeleri renkli)
  if (m.captions !== false) {
    const g = P.groups.find(g => t >= g.t0 - 0.08 && t <= g.t1 + 0.3);
    if (g) {
      const lines = [[]]; let len = 0; for (const w of g.words) { if (len && len + w[0].length > 22) { lines.push([]); len = 0; } lines[lines.length - 1].push(w); len += w[0].length + 1; }
      const pop = eo((t - g.t0 + 0.08) / 0.12), y = 1745 - (lines.length - 1) * 31, cfs = T.capFs || (T.capFont === T.font ? T.fs : 1);
      o += `<g transform="translate(540 ${y}) scale(${f(0.9 + 0.1 * pop)}) translate(-540 ${-y})">` + lines.map((ln, k) => `<text xml:space="preserve" x="540" y="${y + k * 62}" text-anchor="middle" font-family="'${T.capFont}'" font-weight="${T.capFont === 'Poppins' ? 800 : (T.fw || 800)}" font-size="${Math.round(52 * cfs)}" stroke="${T.capStroke}" stroke-width="10" stroke-linejoin="round" paint-order="stroke">${ln.map((w, j) => `<tspan fill="${w[3] ? (T.capEmph || A) : T.capFill}">${esc(w[0])}${j < ln.length - 1 ? ' ' : ''}</tspan>`).join('')}</text>`).join('') + '</g>';
    }
  }
  if (T.over) o += T.over(t, k, T, ctx);
  const fade = t < 0.25 ? 1 - t / 0.25 : t > m.sec - 0.5 ? Math.min(1, (t - (m.sec - 0.5)) / 0.5) : 0;
  if (fade > 0) o += `<rect width="${OW}" height="${OH}" fill="#000" opacity="${f(fade)}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${OW}" height="${OH}" viewBox="0 0 ${OW} ${OH}">${o}</svg>`;
}
export const MOTION = { ICONS, THEMES, TYPES: ['sayi', 'baslik', 'vurgu', 'kart', 'adimlar', 'madde', 'grafik', 'liste', 'ikonlar', 'cta'], VISUALS: ['izgara', 'trend_up', 'trend_down', 'carpi', 'ikonlar', 'tik', 'ikon:<ad>'] };
