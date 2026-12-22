// Prosedürel hayvan: tek parça silüet (tüp gövde), 3 eklemli bacak + ters kinematik, ayak yere basarken kaymaz
import { createCanvas, Path2D } from '@napi-rs/canvas';
const TAU = Math.PI * 2, sin = Math.sin, cos = Math.cos;
export const cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k, sm = x => { x = cl(x); return x * x * (3 - 2 * x); };
const V = (x, y) => ({ x, y }), rot = (p, a) => V(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)), add = (a, b) => V(a.x + b.x, a.y + b.y);
function spline(P, W, n = 9) { const o = []; for (let i = 0; i < P.length - 1; i++) { const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)];
  for (let j = 0; j < n; j++) { const t = j / n, t2 = t * t, t3 = t2 * t, f = k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3); const u = t * t * (3 - 2 * t); o.push({ x: f('x'), y: f('y'), w: lerp(W[i], W[i + 1], u) }); } }
  const e = P[P.length - 1]; o.push({ x: e.x, y: e.y, w: W[W.length - 1] }); return o; }
export function tube(P, W, n = 9) { const S = spline(P, W, n), L = [], R = [], p = new Path2D(); let ang = [];
  S.forEach((s, i) => { const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)], t = Math.atan2(b.y - a.y, b.x - a.x); ang.push(t); L.push(V(s.x + s.w * sin(t), s.y - s.w * cos(t))); R.push(V(s.x - s.w * sin(t), s.y + s.w * cos(t))); });
  p.moveTo(L[0].x, L[0].y); for (const q of L) p.lineTo(q.x, q.y); const e = S[S.length - 1], te = ang[ang.length - 1]; p.arc(e.x, e.y, Math.max(.01, e.w), te - Math.PI / 2, te + Math.PI / 2);
  for (let i = R.length - 1; i >= 0; i--) p.lineTo(R[i].x, R[i].y); const s = S[0]; p.arc(s.x, s.y, Math.max(.01, s.w), ang[0] + Math.PI / 2, ang[0] + Math.PI * 1.5); p.closePath(); return p; }
function ik(r, t, a, b, dir) { let dx = t.x - r.x, dy = t.y - r.y, d = Math.hypot(dx, dy) || 1; const m = (a + b) * .998; if (d > m) { t = V(r.x + dx / d * m, r.y + dy / d * m); d = m; } d = Math.max(d, Math.abs(a - b) + 1);
  const A = Math.acos(cl((a * a + d * d - b * b) / (2 * a * d), -1, 1)), g = Math.atan2(t.y - r.y, t.x - r.x); return { k: V(r.x + a * cos(g + dir * A), r.y + a * sin(g + dir * A)), e: t }; }

/* ---------- türler ---------- */
export const TUR = {
  ceylan: { len: 104, hipY: 116, shY: 112, F: [46, 52, 50], O: [30, 42, 46], hipJ: V(-6, 6), shJ: V(8, 14),
    kos: { T: .43, duty: .2, s: 86, lift: 44, off: [0, .1, .42, .54], bob: 11, flex: 1, pitch: .09 }, yuru: { T: 1.15, duty: .62, s: 34, lift: 15, off: [0, .5, .25, .75], bob: 2, flex: .1, pitch: .01 } },
  aslan: { len: 132, hipY: 112, shY: 110, F: [50, 50, 38], O: [40, 46, 32], hipJ: V(-4, 8), shJ: V(4, 14),
    kos: { T: .5, duty: .23, s: 92, lift: 38, off: [0, .11, .43, .55], bob: 10, flex: 1.15, pitch: .1 }, yuru: { T: 1.5, duty: .66, s: 40, lift: 14, off: [0, .5, .25, .75], bob: 2, flex: .12, pitch: .012 } },
};
export const hiz = (tur, g = 'kos') => { const G = TUR[tur][g]; return 2 * G.s / (G.duty * G.T); };
// duruş: ayaklar gövde merkezine göre (yer y=0), gövde yüksekliği, eğim, esneme
export function yuruyus(tur, g, ph) { const T = TUR[tur], G = T[g], half = T.len / 2, o = { by: 0, pitch: 0, flex: 0, ay: [], fold: [] };
  G.off.forEach((of, i) => { const p = ((ph - of) % 1 + 1) % 1, hind = i < 2, cx = hind ? -half + (g === 'kos' ? 20 : 2) : half + (g === 'kos' ? 6 : 4); let x, y = 0, u = 0;
    if (p < G.duty) x = lerp(G.s, -G.s, p / G.duty); else { u = (p - G.duty) / (1 - G.duty); const e = u < .5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u); x = lerp(-G.s, G.s, e) - (g === 'kos' ? 16 * sin(Math.PI * cl(u * 2.2)) : 0) + (g === 'kos' ? 10 * sin(Math.PI * cl(u * 2 - 1)) : 0); y = -G.lift * Math.pow(sin(Math.PI * Math.pow(u, hind ? .8 : .9)), 1.1); }
    o.ay.push(V(cx + x, y)); o.fold.push(u > 0 ? sin(Math.PI * Math.pow(u, .85)) * (g === 'kos' ? 1 : .55) : 0); });
  const w = TAU * ph; o.by = -G.bob * cos(2 * (w - TAU * .37)); o.flex = G.flex * cos(w - TAU * .37); o.pitch = -G.pitch * cos(w - TAU * .2); return o; }
export function durus(tur, k = {}) { const T = TUR[tur], h = T.len / 2; return { by: k.by || 0, pitch: k.pitch || 0, flex: k.flex || 0, ay: k.ay || [V(-h - 10, 0), V(-h + 14, 0), V(h + 10, 0), V(h - 8, 0)], fold: [0, 0, 0, 0] }; }
export function atla(tur, k) { // 0 itiş → .45 havada toplu → 1 iniş; ayak y'si gövdeyle birlikte taşınır (hava)
  const T = TUR[tur], h = T.len / 2; const A = { by: 6, pitch: -.3, flex: .9, ay: [V(-h - 88, -2), V(-h - 74, -6), V(h + 34, -78), V(h + 46, -66)], fold: [.1, .1, .95, .85] }, B = { by: 0, pitch: -.02, flex: .35, ay: [V(-h - 92, -66), V(-h - 78, -54), V(h + 66, -70), V(h + 80, -58)], fold: [.1, .1, .35, .3] }, C = { by: 0, pitch: .24, flex: .1, ay: [V(-h - 26, -66), V(-h - 10, -58), V(h + 52, -4), V(h + 70, -12)], fold: [.7, .6, .05, .1] };
  return k < .5 ? karis(A, B, sm(k * 2)) : karis(B, C, sm(k * 2 - 1)); }
export function karis(a, b, k) { return { by: lerp(a.by, b.by, k), pitch: lerp(a.pitch, b.pitch, k), flex: lerp(a.flex, b.flex, k), ay: a.ay.map((p, i) => V(lerp(p.x, b.ay[i].x, k), lerp(p.y, b.ay[i].y, k))), fold: a.fold.map((f, i) => lerp(f, b.fold[i], k)) }; }

function iskelet(tur, P, o) { const T = TUR[tur], f = P.flex, L = T.len * (1 + .075 * f), h = L / 2, low = o.alcak || 0;
  const hip = add(rot(V(-h, 0), P.pitch), V(0, -T.hipY + P.by + low + (f < 0 ? -f * 5 : 0))), sh = add(rot(V(h, 0), P.pitch), V(0, -T.shY + P.by + low * 1.05));
  const mid = V((hip.x + sh.x) / 2, (hip.y + sh.y) / 2 + (f < 0 ? f * 13 : f * 4)); const legs = P.ay.map((ft, i) => { const hind = i < 2, seg = hind ? T.F : T.O, r0 = hind ? add(hip, rot(T.hipJ, P.pitch - f * .12)) : add(sh, rot(T.shJ, P.pitch + f * .1)), r = i % 2 ? add(r0, V(hind ? 5 : 6, 0)) : r0;
    let foot = V(ft.x, ft.y); const base = Math.atan2(r.x - foot.x, foot.y - r.y); const a = hind ? (base > 0 ? base * 1.3 : base * .7) - .24 * cl(1 - base * 2.6) - P.fold[i] * .75 * cl(1 - base * 1.1) : (base < 0 ? base * 1.12 : base * .85) + P.fold[i] * 1.45;
    const M = seg[2]; let hk = V(foot.x + M * sin(a), foot.y - M * cos(a)); const s = ik(r, hk, seg[0], seg[1], hind ? -1 : 1); const dx = s.e.x - hk.x, dy = s.e.y - hk.y; foot = V(foot.x + dx, foot.y + dy); return { r, k: s.k, h: s.e, f: foot, a }; });
  return { hip, sh, mid, legs, L }; }

/* ---------- çizim ---------- */
const g2 = (c, x0, y0, x1, y1, ...st) => { const g = c.createLinearGradient(x0, y0, x1, y1); st.forEach(([o, k]) => g.addColorStop(o, k)); return g; };
function bacak(c, l, W, col, hind, sok, soc) { const mid1 = V(lerp(l.r.x, l.k.x, .5) + (hind ? -5 : 0), lerp(l.r.y, l.k.y, .5)); const p = tube([l.r, mid1, l.k, V(lerp(l.k.x, l.h.x, .5), lerp(l.k.y, l.h.y, .5)), l.h, V(lerp(l.h.x, l.f.x, .55), lerp(l.h.y, l.f.y, .55)), V(lerp(l.h.x, l.f.x, .94), lerp(l.h.y, l.f.y, .94))], W, 7); c.fillStyle = col; c.fill(p); return p; }

function ceylan(c, S, P, o, t) { const C = o.renk || {}, F1 = '#c9793a', F2 = '#a85c28', BEL = '#f7ead2', DK = '#3a2013', FAR = '#7e4522'; const { hip, sh, mid, legs } = S;
  const WH = [21, 20, 11.5, 7.5, 4.6, 3.5, 3.6], WF = [15, 12, 7.6, 5.6, 4, 3.1, 3.4];
  const toy = (l, a, dark) => { c.save(); c.translate(l.f.x, l.f.y); c.rotate(cl(a * .6, -1.1, 1.1)); c.fillStyle = dark; c.beginPath(); c.moveTo(-4, -9); c.lineTo(3.4, -9); c.lineTo(8, 0); c.lineTo(-4, 0); c.closePath(); c.fill(); c.restore(); };
  for (const i of [1, 3]) { toy(legs[i], legs[i].a, '#1a0f0a'); bacak(c, legs[i], i < 2 ? WH : WF, FAR, i < 2); }
  // kuyruk
  const kt = o.kuyruk ?? -.4, tb = V(hip.x - 21, hip.y - 6), td = V(-cos(kt), -sin(kt)); 
  c.fillStyle = BEL; c.fill(tube([V(tb.x + 4, tb.y + 4), V(tb.x + td.x * 10, tb.y + td.y * 10 + 3)], [9, 7])); c.fillStyle = DK; c.fill(tube([tb, V(tb.x + td.x * 14, tb.y + td.y * 12), V(tb.x + td.x * 25, tb.y + td.y * 25 + 5)], [4, 5, 1.2]));
  // gövde + boyun
  const na = o.boyun ?? -.95, NL = o.boyunL || 74, nb = V(sh.x + 10, sh.y - 4), nt = V(nb.x + cos(na) * NL, nb.y + sin(na) * NL), bend = o.boyunK ?? 9, nm = V((nb.x + nt.x) / 2 + sin(-na) * bend, (nb.y + nt.y) / 2 + cos(na) * bend);
  const body = tube([V(hip.x - 15, hip.y + 2), V(hip.x + 3, hip.y + 1), V(mid.x - 4, mid.y + 1), V(sh.x - 12, sh.y + 4), V(sh.x + 13, sh.y + 7)], [15, 25, 21.5, 27, 17]), neck = tube([V(sh.x - 8, sh.y + 3), nb, nm, nt], [24, 21, 12.5, 9.5]);
  c.fillStyle = F1; c.fill(body); c.fill(neck);
  c.save(); c.clip(body); c.fillStyle = BEL; c.fill(tube([V(hip.x + 2, hip.y + 33), V(mid.x, mid.y + 29), V(sh.x - 4, sh.y + 38), V(sh.x + 26, sh.y + 26)], [9, 13, 14, 10])); c.fillStyle = DK; c.fill(tube([V(hip.x + 12, hip.y + 13), V(mid.x, mid.y + 11), V(sh.x - 6, sh.y + 15)], [2.5, 6.5, 3.5])); 
  c.fillStyle = BEL; c.fill(tube([V(hip.x - 34, hip.y - 10), V(hip.x - 28, hip.y + 24)], [10, 9])); c.restore();
  c.save(); c.clip(neck); c.fillStyle = BEL; c.globalAlpha = .92; const ox = -sin(na) * 13, oy = cos(na) * 13; c.fill(tube([V(sh.x + 26, sh.y + 26), V(nb.x + ox * 1.55, nb.y + oy * 1.55), V(nm.x + ox, nm.y + oy), V(nt.x + ox * .8, nt.y + oy * .8)], [11, 9, 6, 5])); c.restore();
  for (const i of [0, 2]) { const l = legs[i], W = i < 2 ? WH : WF; c.save(); c.clip(body); c.globalAlpha = .28; c.translate(i < 2 ? 4 : -4, 2); bacak(c, l, W, '#4a200c', i < 2); c.restore(); toy(l, l.a, '#22130c'); const p = bacak(c, l, W, i < 2 ? g2(c, l.r.x, l.r.y - 18, l.h.x, l.h.y, [0, F1], [.45, F1], [1, F2]) : g2(c, l.r.x, l.r.y - 12, l.h.x, l.h.y, [0, F1], [1, F2]), i < 2);
    c.save(); c.clip(p); c.fillStyle = BEL; c.globalAlpha = .55; c.fill(tube([V(l.k.x - 6, l.k.y + 6), V(l.h.x - 5, l.h.y), V(l.f.x - 4, l.f.y - 12)], [3, 2.6, 2])); c.restore(); }
  // baş
  const ha = o.bas ?? .25; c.save(); c.translate(nt.x, nt.y); c.rotate(ha); const ear = o.kulak ?? 0;
  const E = (dx, rr, col, ic) => { c.save(); c.translate(-3 + dx, -9); c.rotate(rr); c.fillStyle = col; c.beginPath(); c.moveTo(0, 4); c.bezierCurveTo(-10, -4, -24, -10, -33, -5); c.bezierCurveTo(-28, 5, -12, 11, 0, 7); c.fill(); if (ic) { c.fillStyle = ic; c.beginPath(); c.moveTo(-4, 3); c.bezierCurveTo(-12, -2, -22, -6, -28, -4); c.bezierCurveTo(-22, 3, -12, 6, -4, 5); c.fill(); } c.restore(); };
  E(5, .75 + ear, FAR); const horn = (dx, col) => { const H = [V(8 + dx, -13), V(3 + dx, -33), V(-7 + dx, -52), V(-10 + dx, -70), V(-1 + dx, -87)]; const hp = tube(H, [4.6, 4.2, 3.4, 2.4, .6]); c.fillStyle = col; c.fill(hp); c.save(); c.clip(hp); c.strokeStyle = 'rgba(214,178,130,.5)'; c.lineWidth = 1.3; for (let i = 0; i < 11; i++) { const y = -18 - i * 4.6; c.beginPath(); c.moveTo(-22 + dx, y + 3); c.quadraticCurveTo(0 + dx, y - 3, 18 + dx, y + 2); c.stroke(); } c.restore(); };
  if (!o.yavru) horn(7, '#1d120c');
  c.fillStyle = F1; c.beginPath(); c.moveTo(-9, 4); c.bezierCurveTo(-10, -12, 2, -19, 13, -16); c.bezierCurveTo(24, -12, 36, -3, 46, 4); c.bezierCurveTo(51, 8, 50, 14, 44, 15); c.bezierCurveTo(33, 16, 24, 17, 14, 19); c.bezierCurveTo(2, 20, -8, 14, -9, 4); c.fill();
  c.fillStyle = BEL; c.beginPath(); c.moveTo(4, 18); c.bezierCurveTo(16, 12, 30, 11, 44, 11); c.bezierCurveTo(50, 13, 47, 16, 42, 16); c.bezierCurveTo(30, 17, 18, 20, 4, 18); c.fill();
  c.strokeStyle = BEL; c.lineWidth = 3.6; c.lineCap = 'round'; c.beginPath(); c.moveTo(10, -11); c.quadraticCurveTo(24, -7, 36, 1); c.stroke(); c.strokeStyle = DK; c.lineWidth = 4; c.beginPath(); c.moveTo(18, -2.5); c.quadraticCurveTo(28, 2, 37, 8); c.stroke();
  c.fillStyle = '#140b07'; c.beginPath(); c.ellipse(46.5, 7.2, 3.6, 3, .5, 0, TAU); c.fill(); c.strokeStyle = 'rgba(40,18,8,.8)'; c.lineWidth = 1.3; c.beginPath(); c.moveTo(47, 12 + (o.agiz || 0)); c.quadraticCurveTo(40, 13.5, 33, 13); c.stroke();
  // göz
  const kp = o.kirp || 0; c.fillStyle = BEL; c.beginPath(); c.ellipse(14, -4.6, 7.2, 6 * (1 - kp * .6), .2, 0, TAU); c.fill(); c.fillStyle = '#130906'; c.beginPath(); c.ellipse(14.6, -4.4, 5.6, Math.max(.7, 5 * (1 - kp)), .2, 0, TAU); c.fill(); if (kp < .5) { c.fillStyle = '#fff6df'; c.beginPath(); c.arc(16.4, -6.4, 1.6, 0, TAU); c.fill(); c.globalAlpha = .5; c.beginPath(); c.arc(12.6, -2.6, .8, 0, TAU); c.fill(); c.globalAlpha = 1; }
  if (!o.yavru) horn(0, '#33200f'); E(0, .28 + ear, F2, '#f0cfa8'); c.restore(); }

function aslan(c, S, P, o, t) { const F1 = '#dba04c', F2 = '#b87a2e', BEL = '#f3d9a4', FAR = '#8f5c25', DK = '#3b1c0c'; const { hip, sh, mid, legs } = S;
  const WH = [30, 28, 17, 13, 9.5, 8.6, 9.5], WF = [25, 21, 14.5, 12.5, 9.6, 9, 10];
  const pati = (l, a, col) => { c.save(); c.translate(l.f.x, l.f.y); c.rotate(cl(a * .7, -1.2, 1.2)); c.fillStyle = col; c.beginPath(); c.moveTo(-9, -12); c.bezierCurveTo(-12, -2, -10, 0, -4, 0); c.lineTo(14, 0); c.bezierCurveTo(21, -1, 20, -11, 11, -13); c.closePath(); c.fill(); c.strokeStyle = 'rgba(60,28,10,.6)'; c.lineWidth = 1.4; for (const x of [6, 11.5]) { c.beginPath(); c.moveTo(x, -1); c.quadraticCurveTo(x + 2, -5, x, -8); c.stroke(); } c.restore(); };
  for (const i of [1, 3]) { bacak(c, legs[i], i < 2 ? WH : WF, FAR, i < 2); pati(legs[i], legs[i].a, FAR); }
  const kt = o.kuyruk ?? .1, w = o.kuyrukS ?? 1, tb = V(hip.x - 26, hip.y - 10), tp = [tb]; for (let i = 1; i <= 5; i++) { const a = Math.PI + kt + .35 * w * sin(t * 6 * w - i * .8) - i * .06; const q = tp[i - 1]; tp.push(V(q.x + cos(a) * 25, q.y + sin(a) * 25 + i * (o.kuyrukD ?? 1.5))); }
  c.fillStyle = F2; c.fill(tube(tp, [8, 6, 5, 4.2, 3.8, 3.5])); { const e = tp[5], d = tp[4], a = Math.atan2(e.y - d.y, e.x - d.x); c.fillStyle = '#54260f'; c.fill(tube([V(d.x + 6 * cos(a), d.y + 6 * sin(a)), V(e.x + 6 * cos(a), e.y + 6 * sin(a)), V(e.x + 26 * cos(a + .15), e.y + 26 * sin(a + .15))], [4, 9.5, .5])); }
  const body = tube([V(hip.x - 20, hip.y + 4), V(hip.x + 4, hip.y + 1), V(mid.x - 4, mid.y + 5), V(sh.x - 14, sh.y + 5), V(sh.x + 18, sh.y + 6)], [20, 33, 30, 38, 28]); c.fillStyle = F1; c.fill(body);
  c.save(); c.clip(body); c.fillStyle = BEL; c.globalAlpha = .85; c.fill(tube([V(hip.x + 10, hip.y + 41), V(mid.x, mid.y + 41), V(sh.x, sh.y + 48)], [8, 12, 12])); c.globalAlpha = .13; c.strokeStyle = '#5a2c0a'; c.lineWidth = 5; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(mid.x + 4 + i * 13, mid.y - 12); c.quadraticCurveTo(mid.x - 4 + i * 13, mid.y + 8, mid.x + 2 + i * 13, mid.y + 25); c.stroke(); } c.restore();
  for (const i of [0, 2]) { const l = legs[i], W = i < 2 ? WH : WF; c.save(); c.clip(body); c.globalAlpha = .26; c.translate(i < 2 ? 5 : -5, 2); bacak(c, l, W, '#5a2a08', i < 2); c.restore(); bacak(c, l, W, g2(c, l.r.x, l.r.y - 26, l.h.x, l.h.y, [0, F1], [.45, F1], [1, F2]), i < 2); pati(l, l.a, F1); }
  // yele + baş
  const na = o.boyun ?? -.42, NL = o.boyunL || 58, hx = sh.x + 14 + cos(na) * NL, hy = sh.y - 2 + sin(na) * NL, ha = o.bas ?? .08, wind = o.ruzgar ?? .8;
  c.fillStyle = '#6b2f12'; c.fill(tube([V(sh.x - 10, sh.y + 4), V(sh.x + 14, sh.y + 2), V(hx - 8, hy + 4)], [34, 38, 30]));
  const lock = (x, y, a, L, w0, col) => { const nx = -sin(a), ny = cos(a), bx = x + cos(a) * L, by = y + sin(a) * L; c.fillStyle = col; c.beginPath(); c.moveTo(x + nx * w0, y + ny * w0); c.quadraticCurveTo(x + cos(a) * L * .55 + nx * w0 * 1.15, y + sin(a) * L * .55 + ny * w0 * 1.15, bx, by); c.quadraticCurveTo(x + cos(a) * L * .5 - nx * w0 * .8, y + sin(a) * L * .5 - ny * w0 * .8, x - nx * w0, y - ny * w0); c.closePath(); c.fill(); };
  const lay = (n, cx, cy, r, L, w0, cols, a0, a1, sd) => { for (let i = 0; i < n; i++) { const k = i / (n - 1), a = lerp(a0, a1, k), j = sin(i * 12.9 + sd) * .5 + .5, ex = cx + cos(a) * r, ey = cy + sin(a) * r * 1.05; let d = a; const back = -Math.PI; const da = back - a; d = a + da * wind * .55 + .09 * sin(t * 13 + i * .9 + sd) * (.3 + wind); lock(ex, ey, d, L * (.8 + .4 * j), w0 * (.85 + .3 * j), cols[i % cols.length]); } };
  const U = Math.PI; c.save(); lay(17, hx - 34, hy + 16, 24, 62, 11, ['#4a1d0b', '#572410'], -U * .62, -U * 1.62, 1); lay(16, hx - 26, hy + 12, 22, 52, 10.5, ['#71320f', '#7d3a14'], -U * .56, -U * 1.62, 2); lay(16, hx - 14, hy + 8, 20, 44, 9.5, ['#95481a', '#a25220'], -U * .52, -U * 1.62, 3); c.restore();
  c.save(); c.translate(hx, hy); c.rotate(ha); const jw = o.cene || 0;
  // çene
  c.save(); c.translate(10, 9); c.rotate(jw * .55); c.fillStyle = '#e9c78c'; c.beginPath(); c.moveTo(-10, 0); c.bezierCurveTo(4, 1, 20, 2, 32, 3); c.bezierCurveTo(37, 6, 33, 13, 26, 14); c.bezierCurveTo(12, 17, -4, 15, -12, 8); c.fill(); if (jw > .15) { c.fillStyle = '#5d1212'; c.beginPath(); c.moveTo(-4, 1); c.lineTo(30, 3); c.lineTo(22, 7); c.lineTo(0, 6); c.fill(); c.fillStyle = '#fff7e4'; c.beginPath(); c.moveTo(25, 4); c.lineTo(27.5, -5); c.lineTo(30, 4); c.fill(); } c.restore();
  if (jw > .1) { c.fillStyle = '#4a0d0d'; c.beginPath(); c.moveTo(8, 4); c.lineTo(42, 6); c.lineTo(10 + 30 * cos(jw * .55), 10 + 30 * sin(jw * .55)); c.lineTo(8, 14); c.fill(); }
  c.fillStyle = g2(c, 0, -30, 6, 18, [0, '#e6ad58'], [1, '#cb8c3a']); c.beginPath(); c.moveTo(-20, 12); c.bezierCurveTo(-28, -8, -20, -30, 2, -31); c.bezierCurveTo(14, -31, 20, -24, 26, -18); c.bezierCurveTo(33, -14, 43, -14, 48, -9); c.bezierCurveTo(52, -4, 51, 4, 46, 8); c.bezierCurveTo(36, 12, 20, 9, 8, 13); c.bezierCurveTo(0, 18, -12, 20, -20, 12); c.fill();
  c.fillStyle = '#f6e2b6'; c.beginPath(); c.moveTo(27, -4); c.bezierCurveTo(34, -8, 46, -7, 50, -2); c.bezierCurveTo(51, 5, 46, 9, 40, 9.5); c.bezierCurveTo(30, 10, 22, 8, 27, -4); c.fill();
  c.fillStyle = '#2b120b'; c.beginPath(); c.moveTo(42, -13); c.bezierCurveTo(48, -13, 53, -9, 51.5, -4); c.bezierCurveTo(48, -4, 44, -6, 42, -13); c.fill(); if (jw > .15) { c.fillStyle = '#fff7e4'; c.beginPath(); c.moveTo(38, 8); c.lineTo(41, 18); c.lineTo(44, 7.5); c.fill(); } else { c.strokeStyle = DK; c.lineWidth = 1.8; c.lineCap = 'round'; c.beginPath(); c.moveTo(48, 5); c.quadraticCurveTo(38, 10, 24, 9); c.stroke(); }
  c.fillStyle = 'rgba(70,30,10,.75)'; for (const [x, y] of [[33, -1], [36.5, 2], [32, 3.5]]) { c.beginPath(); c.arc(x, y, .95, 0, TAU); c.fill(); }
  // göz + kaş
  const kp = o.kirp || 0; c.fillStyle = '#3b1c0c'; c.beginPath(); c.moveTo(9, -10); c.quadraticCurveTo(18, -19, 26, -9); c.quadraticCurveTo(18, -6, 9, -10); c.fill(); if (kp < .6) { c.fillStyle = '#f7c437'; c.beginPath(); c.ellipse(18.5, -11, 4.6, 3.3 * (1 - kp), .12, 0, TAU); c.fill(); c.fillStyle = '#120704'; c.beginPath(); c.ellipse(19.6, -11, o.bebek || 1.8, 2.7 * (1 - kp), 0, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(20.8, -12.2, .8, 0, TAU); c.fill(); }
  c.strokeStyle = '#6e3511'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(8, -18); c.quadraticCurveTo(17, -20, 27, -13); c.stroke(); c.strokeStyle = 'rgba(110,55,20,.45)'; c.lineWidth = 2; c.beginPath(); c.moveTo(29, -13); c.quadraticCurveTo(35, -11, 41, -11); c.stroke();
  c.restore(); c.save(); // yüzü çevreleyen ön yele
  lay(12, hx - 10, hy + 1, 17, 30, 7.5, ['#bb6526', '#cc7830'], -U * .46, -U * 1.58, 4); c.restore();
  c.save(); c.translate(hx, hy); c.rotate(ha); const ek = o.kulak || 0; c.translate(-9, -25); c.rotate(-.35 - ek); c.fillStyle = '#c98a3c'; c.beginPath(); c.ellipse(0, -5, 9.5, 10.5, 0, 0, TAU); c.fill(); c.fillStyle = '#6b2f12'; c.beginPath(); c.ellipse(1.5, -4, 5, 6.5, .1, 0, TAU); c.fill(); c.restore(); }

/* ---------- ışıklandırılmış hayvan: ayrı tuval + kenar ışığı + ton ---------- */
const CV = {}; const cv = (k, w, h) => { const o = CV[k]; if (o && o.width >= w && o.height >= h) { const c = o.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, o.width, o.height); return o; } return CV[k] = createCanvas(Math.ceil(w), Math.ceil(h)); };
// yer: ekran (x,y) = gövde merkezinin altındaki yer noktası; sc ölçek
export function hayvan(ctx, tur, P, o, x, y, sc, t, L = {}) { const S = iskelet(tur, P, o), W = Math.min(2600, 560 * sc), H = Math.min(2200, 420 * sc), ox = W * .5, oy = H * .84; const A = cv('a', W, H), c = A.getContext('2d'); c.save(); c.translate(ox, oy); c.scale(sc, sc); if (o.egim) c.rotate(o.egim); (tur === 'aslan' ? aslan : ceylan)(c, S, P, o, t); c.restore();
  c.globalCompositeOperation = 'source-atop'; let g = c.createLinearGradient(0, oy - 215 * sc, 0, oy); g.addColorStop(0, L.ust || 'rgba(255,214,130,.30)'); g.addColorStop(.42, 'rgba(255,214,130,0)'); g.addColorStop(.5, 'rgba(20,40,50,0)'); g.addColorStop(1, L.alt || 'rgba(16,38,46,.42)'); c.fillStyle = g; c.fillRect(0, 0, W, H); if (L.ton) { c.fillStyle = L.ton; c.fillRect(0, 0, W, H); } c.globalCompositeOperation = 'source-over';
  if (L.kenar !== null) { const B = cv('b', W, H), b = B.getContext('2d'); b.drawImage(A, 0, 0, W, H, 0, 0, W, H); b.globalCompositeOperation = 'destination-out'; const d = Math.max(1.3, 2.5 * sc); b.drawImage(A, 0, 0, W, H, (L.kx ?? -.35) * d, d, W, H); b.globalCompositeOperation = 'source-in'; b.fillStyle = L.kenar || '#ffe9a8'; b.fillRect(0, 0, W, H); b.globalCompositeOperation = 'source-over'; c.globalCompositeOperation = 'source-atop'; c.globalAlpha = L.kg ?? .95; c.drawImage(B, 0, 0, W, H, 0, 0, W, H); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }
  ctx.save(); if (L.bul) ctx.filter = `blur(${L.bul}px)`; ctx.translate(x, y); if (o.sol) ctx.scale(-1, 1); ctx.drawImage(A, 0, 0, W, H, -ox, -oy, W, H); ctx.restore(); return S; }
