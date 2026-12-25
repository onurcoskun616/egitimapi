// Film motoru çekirdeği: matematik, zaman bükme, tüp çizim, iki eklemli ters kinematik, ışıklandırılmış figür,
// döşenebilir parallax şeritleri, hız/alan derinliği bulanıklığı, atmosfer ve yazı. Konudan bağımsızdır.
import { createCanvas, Path2D, GlobalFonts, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs'; import path from 'node:path';
export { createCanvas, Path2D, GlobalFonts, loadImage };
export const TAU = Math.PI * 2;
export const cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k;
export const sm = x => { x = cl(x); return x * x * (3 - 2 * x); };                       // yumuşak başla-dur
export const cikis = k => 1 - Math.pow(1 - cl(k), 3), giris = k => Math.pow(cl(k), 3);    // hızlı başla / hızlan
export const geri = k => { k = cl(k) - 1; return 1 + 2.70158 * k * k * k + 1.70158 * k * k; };   // hedefi az aşıp oturur
export const yay = (k, n = 3, s = 5) => 1 - Math.exp(-s * Math.max(0, k)) * Math.cos(TAU * n * Math.max(0, k)); // yaylanarak oturur
export const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const h1 = (i, k = 1) => { const q = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return q - Math.floor(q); };   // sabit "rastgele" 0..1
export const gurultu = (t, k = 0) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return lerp(h1(i, k), h1(i + 1, k), u) * 2 - 1; };   // yumuşak gürültü -1..1
export const sars = (t, a) => [a * (gurultu(t * 9, 1) + .5 * gurultu(t * 19, 2)), a * .8 * (gurultu(t * 10, 3) + .5 * gurultu(t * 21, 4))];   // el kamerası / darbe sarsıntısı
export const kirp = (t, o = 0) => { const p = (t + o) % 3.1; return p < .14 ? Math.sin(p / .14 * Math.PI) : 0; };       // göz kırpma 0..1
// zaman bükme (ağır çekim): r(u) hız çarpanı → birikmiş dünya zamanı döndüren işlev
export const bukme = (dur, r) => { const n = Math.ceil(dur * 240) + 2, a = [0]; for (let i = 1; i < n; i++) a.push(a[i - 1] + r(i / 240) / 240); return u => { const p = cl(u * 240, 0, n - 1.01), i = Math.floor(p); return lerp(a[i], a[i + 1], p - i); }; };
export const V = (x, y) => ({ x, y });

/* ---------- biçim ---------- */
function spline(P, W, n) { const o = []; for (let i = 0; i < P.length - 1; i++) { const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)];
  for (let j = 0; j < n; j++) { const t = j / n, t2 = t * t, t3 = t2 * t, f = k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3); o.push({ x: f('x'), y: f('y'), w: lerp(W[i], W[i + 1], t * t * (3 - 2 * t)) }); } }
  const e = P[P.length - 1]; o.push({ x: e.x, y: e.y, w: W[W.length - 1] }); return o; }
// değişken kalınlıklı tüp: P omurga noktaları, W yarıçaplar → Path2D (gövde, uzuv, dal, kuyruk, kol, hortum… için)
export function tube(P, W, n = 9) { const S = spline(P, W, n), L = [], R = [], p = new Path2D(), ang = [];
  S.forEach((s, i) => { const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)], t = Math.atan2(b.y - a.y, b.x - a.x); ang.push(t); L.push(V(s.x + s.w * Math.sin(t), s.y - s.w * Math.cos(t))); R.push(V(s.x - s.w * Math.sin(t), s.y + s.w * Math.cos(t))); });
  p.moveTo(L[0].x, L[0].y); for (const q of L) p.lineTo(q.x, q.y); const e = S[S.length - 1], te = ang[ang.length - 1]; p.arc(e.x, e.y, Math.max(.01, e.w), te - Math.PI / 2, te + Math.PI / 2);
  for (let i = R.length - 1; i >= 0; i--) p.lineTo(R[i].x, R[i].y); const s = S[0]; p.arc(s.x, s.y, Math.max(.01, s.w), ang[0] + Math.PI / 2, ang[0] + Math.PI * 1.5); p.closePath(); return p; }
// iki eklemli ters kinematik: kök r, hedef t, kemikler a,b, bükülme yönü ±1 → {k: diz/dirsek, e: ulaşılan uç}
export function ik(r, t, a, b, yon = 1) { let dx = t.x - r.x, dy = t.y - r.y, d = Math.hypot(dx, dy) || 1; const m = (a + b) * .998; if (d > m) { t = V(r.x + dx / d * m, r.y + dy / d * m); d = m; } d = Math.max(d, Math.abs(a - b) + 1);
  const A = Math.acos(cl((a * a + d * d - b * b) / (2 * a * d), -1, 1)), g = Math.atan2(t.y - r.y, t.x - r.x); return { k: V(r.x + a * Math.cos(g + yon * A), r.y + a * Math.sin(g + yon * A)), e: t }; }
// yürüyüş/koşu ayağı: faz ph (0..1), basma oranı duty, yarım adım s, kaldırma h → {x,y,yerde}. Basarken x doğrusal geri gider:
// gövde hızı = 2*s/(duty*T) seçilirse ayak yerde KAYMAZ (T: adım çevrimi süresi).
export function adim(ph, duty, s, h) { ph = (ph % 1 + 1) % 1; if (ph < duty) return { x: lerp(s, -s, ph / duty), y: 0, yerde: true, u: 0 }; const u = (ph - duty) / (1 - duty), e = u < .5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u); return { x: lerp(-s, s, e), y: -h * Math.pow(Math.sin(Math.PI * Math.pow(u, .85)), 1.1), yerde: false, u }; }
export const adimHizi = (duty, s, T) => 2 * s / (duty * T);
// fazdan ayak basma anları (ses eşleme): f(u) faz ya da null, off ayak ofsetleri → [t,…]
export function basmalar(f, off, t0, sure) { const o = []; let a = f(0); for (let u = 1 / 240; u < sure; u += 1 / 240) { const b = f(u); if (a != null && b != null) for (const k of off) if (Math.floor(b - k) > Math.floor(a - k)) o.push(+(t0 + u).toFixed(3)); a = b; } return o; }
export const gecis = (c, x0, y0, x1, y1, ...st) => { const g = c.createLinearGradient(x0, y0, x1, y1); st.forEach(([o, k]) => g.addColorStop(o, k)); return g; };
export const golge = (x, px, py, w, a = .4, renk = '8,20,24') => { x.save(); x.translate(px, py); x.scale(w, w * .085); const g = x.createRadialGradient(0, 0, .1, 0, 0, 1); g.addColorStop(0, `rgba(${renk},${a})`); g.addColorStop(.6, `rgba(${renk},${a * .6})`); g.addColorStop(1, `rgba(${renk},0)`); x.fillStyle = g; x.beginPath(); x.arc(0, 0, 1, 0, TAU); x.fill(); x.restore(); };   // yere temas gölgesi

/* ---------- ışıklandırılmış figür: ayrı tuvale çizilir, üst ışık + alt gölge + kenar ışığı eklenip sahneye basılır ---------- */
const CV = {}; const cv = (k, w, h) => { const o = CV[k]; if (o && o.width >= w && o.height >= h) { const c = o.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.filter = 'none'; c.clearRect(0, 0, o.width, o.height); return o; } return CV[k] = createCanvas(Math.ceil(w), Math.ceil(h)); };
// ciz(c): figürü kendi biriminde çizer (0,0 = yere basma noktası, y yukarı eksi). kutu: figürün birim kutusu {w,h,ox,oy}; (x,y) ekran, sc ölçek
// L: ust/alt (gradyan rgba), ton (tüm figüre rgba), kenar (kenar ışığı rengi ya da null), kx (ışık yönü -1..1), kg (kenar gücü), bul (px bulanıklık), sol (ayna), don (radyan)
export function isikli(ctx, ciz, kutu, x, y, sc, L = {}) { const W = Math.min(3000, kutu.w * sc), H = Math.min(2600, kutu.h * sc), ox = W * (kutu.ox ?? .5), oy = H * (kutu.oy ?? .92), A = cv('a', W, H), c = A.getContext('2d'); c.save(); c.translate(ox, oy); c.scale(sc, sc); ciz(c); c.restore();
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-atop'; const g = c.createLinearGradient(0, 0, 0, oy); g.addColorStop(0, L.ust || 'rgba(255,220,150,.28)'); g.addColorStop(.45, 'rgba(255,220,150,0)'); g.addColorStop(.52, 'rgba(20,34,54,0)'); g.addColorStop(1, L.alt || 'rgba(16,30,48,.40)'); c.fillStyle = g; c.fillRect(0, 0, W, H); if (L.ton) { c.fillStyle = L.ton; c.fillRect(0, 0, W, H); } c.globalCompositeOperation = 'source-over';
  if (L.kenar !== null) { const B = cv('b', W, H), b = B.getContext('2d'); b.drawImage(A, 0, 0, W, H, 0, 0, W, H); b.globalCompositeOperation = 'destination-out'; const d = Math.max(1.3, 2.5 * sc); b.drawImage(A, 0, 0, W, H, (L.kx ?? -.35) * d, d, W, H); b.globalCompositeOperation = 'source-in'; b.fillStyle = L.kenar || '#ffe9a8'; b.fillRect(0, 0, W, H); b.globalCompositeOperation = 'source-over'; c.globalCompositeOperation = 'source-atop'; c.globalAlpha = L.kg ?? .9; c.drawImage(B, 0, 0, W, H, 0, 0, W, H); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }
  ctx.save(); if (L.bul) ctx.filter = `blur(${L.bul}px)`; ctx.translate(x, y); if (L.don) ctx.rotate(L.don); if (L.sol) ctx.scale(-1, 1); ctx.drawImage(A, 0, 0, W, H, -ox, -oy, W, H); ctx.restore(); }

/* ---------- parallax şeritleri (bir kez çizilir, her karede kaydırılır) ---------- */
export const SW = 4096;   // şerit genişliği; içerik her öge x ve x±SW'de çizilerek döşenebilir olur
export function serit(h, fn, tohum = 1, sw = SW) { const c = createCanvas(sw, h), x = c.getContext('2d'); for (const d of [-sw, 0, sw]) { x.save(); x.translate(d, 0); fn(x, rng(tohum), sw); x.restore(); } return c; }
export function yatayBulanik(c, len, n = 44) { const w = c.width, o = createCanvas(w, c.height), x = o.getContext('2d'); for (let i = 0; i < n; i++) { x.globalAlpha = 1 / (i + 1); const d = (i / (n - 1) - .5) * len; for (const k of [-w, 0, w]) x.drawImage(c, d + k, 0); } return o; }   // hız bulanıklığı (önceden pişirilir)
export function bulanik(c, r) { const w = c.width, o = createCanvas(w, c.height), x = o.getContext('2d'); x.filter = `blur(${r}px)`; for (const k of [-w, 0, w]) x.drawImage(c, k, 0); return o; }   // alan derinliği
// şeridi bas: cam dünya konumu (katman hızı çarpanıyla), z yakınlaştırma, cy: dünyadaki yer çizgisinin ekran y'si, yer: şeritte yer çizgisinin y'si
export function kaydir(x, s, cam, z, cy, yer, W) { const w = s.width * z; let o = -((cam * z) % w); if (o > 0) o -= w; o += W / 2 * (1 - z); while (o > 0) o -= w; for (; o < W; o += w) x.drawImage(s, o, cy - yer * z, w, s.height * z); }

/* ---------- atmosfer ---------- */
export const pus = (x, W, H, renk) => { x.fillStyle = renk; x.fillRect(0, 0, W, H); };   // katmanlar arasına hava perspektifi: 'rgba(250,228,170,.14)'
const RY = createCanvas(480, 270);
export function huzme(x, W, H, t, a, gx = W * .6, renk = '255,240,190', egim = -.4) { const c = RY.getContext('2d'); c.clearRect(0, 0, 480, 270); const k = 480 / W; for (let i = 0; i < 9; i++) { const b = .5 + .5 * Math.sin(t * .5 + i * 2.1), px = gx * k - 190 + i * 50 + 8 * Math.sin(t * .2 + i), w = 7 + (i * 7 % 5) * 6, d = 230 * egim; c.fillStyle = gecis(c, 0, -10, 0, 235, [0, `rgba(${renk},${.34 * b + .08})`], [1, `rgba(${renk},0)`]); c.beginPath(); c.moveTo(px, -10); c.lineTo(px + w, -10); c.lineTo(px + d + w * 2.6, 235); c.lineTo(px + d - w, 235); c.fill(); } x.save(); x.globalCompositeOperation = 'screen'; x.globalAlpha = a; x.filter = 'blur(9px)'; x.drawImage(RY, 0, 0, W, H); x.restore(); }
export function toz(x, W, H, t, n, v = 0, tohum = 0, renk = '#fff0b8') { for (let i = 0; i < n; i++) { const a = h1(i, tohum + 1), b = h1(i, tohum + 2), d = .3 + b, S = W + 180, px = ((a * S * 1.3 - t * (v * d + 12 * (a - .5)) + 30 * Math.sin(t * .6 + i)) % S + S) % S - 90, py = H * (.12 + b * .76) + 22 * Math.sin(t * .8 + i * 1.7); x.globalAlpha = (.2 + .5 * a) * (.5 + .5 * Math.sin(t * 1.4 + i)); x.fillStyle = renk; x.beginPath(); x.ellipse(px, py, 1.2 + 2.2 * a + v * .006 * d, 1.2 + 2 * a, 0, 0, TAU); x.fill(); } x.globalAlpha = 1; }
export function yagmur(x, W, H, t, n, egim = .12, g = .35) { x.strokeStyle = '#dbe8f5'; for (let i = 0; i < n; i++) { const a = h1(i, 5), b = h1(i, 6), d = .5 + b, py = ((a * 1.7 + t * (1.5 + d)) % 1.2 - .1) * H, px = (h1(i, 7) * 1.3 - .15) * W - py * egim; x.globalAlpha = g * d * .7; x.lineWidth = 1 + d; x.beginPath(); x.moveTo(px, py); x.lineTo(px + 44 * d * egim, py - 44 * d); x.stroke(); } x.globalAlpha = 1; }
export function kar(x, W, H, t, n, v = 0) { x.fillStyle = '#fff'; for (let i = 0; i < n; i++) { const a = h1(i, 8), b = h1(i, 9), d = .3 + b, S = W + 80, px = ((h1(i, 10) * S - t * v * d + 40 * Math.sin(t * .7 + i)) % S + S) % S - 40, py = ((a + t * .07 * (1 + d)) % 1.1 - .05) * H; x.globalAlpha = .35 + .55 * b; x.beginPath(); x.arc(px, py, 1.4 + 3.6 * b * b, 0, TAU); x.fill(); } x.globalAlpha = 1; }
const VG = {}; export function vinyet(x, W, H, g = .7, renk = '4,12,18') { const k = [W, H, g, renk].join(); if (!VG[k]) { const c = VG[k] = createCanvas(W, H), v = c.getContext('2d'), R = Math.hypot(W, H) / 2, q = v.createRadialGradient(W / 2, H / 2, R * .38, W / 2, H / 2, R * 1.07); q.addColorStop(0, `rgba(${renk},0)`); q.addColorStop(1, `rgba(${renk},${g})`); v.fillStyle = q; v.fillRect(0, 0, W, H); } x.drawImage(VG[k], 0, 0); }
export const bant = (x, W, H, oran = 2.39) => { const b = Math.max(0, Math.round((H - W / oran) / 2)); x.fillStyle = '#000'; x.fillRect(0, 0, W, b); x.fillRect(0, H - b, W, b); return b; };   // yatayda sinema bandı
export const karart = (x, W, H, a, renk = '0,0,0') => { if (a > 0) { x.fillStyle = `rgba(${renk},${cl(a)})`; x.fillRect(0, 0, W, H); } };

/* ---------- yazı ---------- */
for (const d of (process.env.FILM_FONT || '').split(':').filter(Boolean)) try { for (const f of fs.readdirSync(d)) if (/\.ttf$/i.test(f)) GlobalFonts.registerFromPath(path.join(d, f), f.replace(/(-Variable|-Regular|-SemiBold|-Bold|-Medium|-Black|-ExtraBold)?\.ttf$/i, '')); } catch { }
export const fontlar = () => GlobalFonts.families.map(f => f.family);
// o: font ("600 80px PlayfairDisplay"), renk, golge, aralik (px), en (satır genişliği; aşarsa küçülür), hiza
export function yazi(x, metin, px, py, a = 1, o = {}) { if (a <= 0) return; x.save(); x.globalAlpha *= cl(a); x.textAlign = o.hiza || 'center'; x.font = o.font || '600 80px PlayfairDisplay'; x.letterSpacing = `${o.aralik || 0}px`; if (o.golge !== null) { x.shadowColor = o.golge || 'rgba(6,14,18,.8)'; x.shadowBlur = o.bulanik ?? 20; } x.fillStyle = o.renk || '#fff6de'; const w = x.measureText(metin).width; if (o.en && w > o.en) { x.translate(px, py); x.scale(o.en / w, o.en / w); x.fillText(metin, 0, 0); } else x.fillText(metin, px, py); x.restore(); }
