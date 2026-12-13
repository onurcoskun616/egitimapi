// Kukla Stüdyosu render'ı (GitHub Actions, ücretsiz): podcast sesinin konuşma zamanları + kodla çizilen kukla karakterler
// → Rhubarb Lip Sync ile her satırın ağız şekilleri → her kare SVG (public/kukla-char.js) → rsvg-convert → ffmpeg.
// Kullanım: görev modu (TASK_ID/API_BASE/TASK_TOKEN ortamda) ya da yerel deneme: node render.mjs manifest.json çıktı_klasörü
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { motionPrepare, motionFrame } from './motion.mjs';   // YouTube Stüdyosu: hareketli yazı + avatar
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const K = require(path.join(HERE, '..', '..', 'public', 'kukla-char.js'));
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const RHUBARB = process.env.RHUBARB || 'rhubarb';
const W = 1920, H = 1080, FPS = 30;   // sahne (dünya) koordinatları hep 1920x1080; kamera bunun bir penceresini çeker
let OW = W, OH = H, VERT = false;      // çıktı boyutu: yatay 1920x1080 ya da dikey 1080x1920
function fitView(cx, cy, vh) {   // merkez + yükseklik → çıktı oranında, sahne içinde kalan pencere
  let vw = vh * OW / OH; if (vw > W) { vw = W; vh = vw * OH / OW; } if (vh > H) { vh = H; vw = vh * OW / OH; }
  cx = Math.min(Math.max(cx, vw / 2), W - vw / 2); cy = Math.min(Math.max(cy, vh / 2), H - vh / 2);
  return [cx - vw / 2, cy - vh / 2, vw, vh];
}
const OUT = '#2b2835';

const run = (cmd, args, opt = {}) => new Promise((ok, no) => {
  const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], ...opt }); const out = [], err = [];
  p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => err.push(d));
  p.on('error', no); p.on('close', c => c === 0 ? ok(Buffer.concat(out)) : no(new Error(`${path.basename(cmd)} (${c}): ${Buffer.concat(err).toString().slice(-400)}`)));
  if (opt.input) p.stdin.end(opt.input); else p.stdin.end();
});
async function pool(n, items, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }
async function fetchTo(url, file) {
  if (!/^https?:/.test(url)) { fs.copyFileSync(url, file); return; }
  for (let k = 0; k < 4; k++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); return; }
    catch (e) { if (k === 3) throw new Error('İndirilemedi: ' + e.message); await new Promise(z => setTimeout(z, 3000 * (k + 1))); }
  }
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---------------- dudak senkronu: her satır ayrı (paralel) ---------------- */
async function lipsync(m, work, onProg) {
  const wav = path.join(work, 'ses.wav');
  await run(FFMPEG, ['-v', 'error', '-y', '-i', path.join(work, 'ses.mp3'), '-ac', '1', '-ar', '16000', wav]);
  const lines = m.timeline; let done = 0;
  await pool(Math.max(2, os.cpus().length), lines, async (l, k) => {
    const a = Math.max(0, l.t0 - 0.05), b = l.t1 + 0.1, seg = path.join(work, `satir-${k}.wav`), js = path.join(work, `satir-${k}.json`);
    l.cues = []; l.cue0 = a;
    try {
      await run(FFMPEG, ['-v', 'error', '-y', '-ss', a.toFixed(3), '-to', b.toFixed(3), '-i', wav, seg]);
      await run(RHUBARB, ['-q', '-r', 'phonetic', '-f', 'json', '--extendedShapes', 'GHX', '-o', js, seg]);
      l.cues = JSON.parse(fs.readFileSync(js, 'utf8')).mouthCues || [];
    } catch (e) { console.error('Rhubarb satır', k + 1, e.message); }
    onProg && onProg(++done, lines.length);
  });
}

/* ---------------- sahne düzeni ---------------- */
// Video yorumunda ekran ortada: karakterler iki yana, ekrana dönük
function layout(n, yorum) {
  if (yorum) {
    const xs = { 1: [300], 2: [320, 1600], 3: [250, 520, 1640], 4: [230, 490, 1430, 1690] }[Math.min(4, Math.max(1, n))];
    return xs.map(x => ({ x, y: 1010, sc: n > 2 ? 0.6 : 0.68, dir: x < 960 ? 1 : -1 }));
  }
  const xs = (VERT ? { 1: [960], 2: [810, 1110], 3: [730, 960, 1190], 4: [690, 870, 1050, 1230] } : { 1: [960], 2: [600, 1320], 3: [420, 960, 1500], 4: [330, 750, 1170, 1590] })[Math.min(4, Math.max(1, n))];
  const sc = (VERT ? { 1: 0.7, 2: 0.6, 3: 0.5, 4: 0.42 } : { 1: 0.82, 2: 0.78, 3: 0.68, 4: 0.6 })[Math.min(4, Math.max(1, n))];
  return xs.map((x, k) => ({ x, y: 1010, sc, dir: n === 1 ? 1 : x < 960 ? 1 : x > 960 ? -1 : 1 }));
}
const OPEN = { A: 0, B: 0.35, C: 0.75, D: 1, E: 0.7, F: 0.4, G: 0.4, H: 0.6, X: 0 };
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function prepare(m) {
  if (m.motion) return motionPrepare(m);
  if (m.story) return storyPrepare(m);
  const hosts = m.hosts; const L = layout(hosts.length, !!m.Y);
  const total = m.sec;
  // her konuşmacı için göz kırpma zamanları
  const blinks = hosts.map((_, i) => { const r = rng(17 + i * 31); const out = []; let t = 0.6 + r() * 1.5; while (t < total) { out.push(t); t += 2.3 + r() * 2.6; } return out; });
  // konuşmacının açıklık zarfı (jest ve baş hareketi için), kare kare
  const N = Math.ceil(total * FPS) + 2;
  const energy = hosts.map(() => new Float32Array(N));
  for (const l of m.timeline) for (const c of l.cues || []) {
    const a = Math.floor((l.cue0 + c.start) * FPS), b = Math.ceil((l.cue0 + c.end) * FPS);
    for (let i = Math.max(0, a); i < Math.min(N, b); i++) energy[l.h][i] = Math.max(energy[l.h][i], OPEN[c.value] || 0);
  }
  const smooth = energy.map(e => { const o = new Float32Array(N); let v = 0; for (let i = 0; i < N; i++) { v += (e[i] - v) * 0.08; o[i] = v; } return o; });
  // çekim listesi: açılış geniş; uzun satırlarda konuşana yakın plan; arada geniş/ikili plan
  const shots = [{ t: 0, kind: 'wide' }];
  let k = 0;
  for (const l of m.timeline) {
    const d = l.t1 - l.t0; if (l.t0 < 2.5) continue;
    const last = shots[shots.length - 1];
    if (d >= 2.2) { k++; const kind = hosts.length > 1 && k % 4 === 0 ? 'wide' : 'close'; if (!(last.kind === kind && last.h === l.h)) shots.push({ t: Math.max(0, l.t0 - 0.12), kind, h: l.h }); }
  }
  shots.push({ t: Math.max(0, total - 2.5), kind: 'wide' });
  // arka plan değişince önce yeni mekânı geniş açıyla göster (kuruluş planı)
  for (const b of ((m.bg && m.bg.segments) || []).slice(1)) {
    for (let j = shots.length - 1; j >= 0; j--) if (shots[j].t > b.t0 - 0.2 && shots[j].t < b.t0 + 2.4) shots.splice(j, 1);
    shots.push({ t: b.t0, kind: 'wide' });
  }
  shots.sort((a, b) => a.t - b.t);
  if (m.Y) {   // video oynarken kamera ekrana yaklaşır; bitince geniş açıyla karakterlere döner
    for (const w of m.Y.wins) {
      for (let j = shots.length - 1; j >= 0; j--) if (shots[j].t > w.a - 0.3 && shots[j].t < w.b + 2.2) shots.splice(j, 1);
      shots.push({ t: w.a, kind: 'screen' }, { t: w.b + 0.15, kind: 'wide' });
    }
    shots.sort((a, b) => a.t - b.t);
  }
  // altyazı grupları: satır içinde ≤ 6 kelime, noktalamada biter
  const groups = [];
  for (const l of m.timeline) {
    let cur = [];
    (l.w || []).forEach((w, j) => { cur.push(w); if (cur.length >= 6 || /[.!?,;:…]$/.test(w[0]) && cur.length >= 2 || j === l.w.length - 1) { groups.push({ h: l.h, words: cur, t0: cur[0][1], t1: cur[cur.length - 1][2] }); cur = []; } });
  }
  return { L, blinks, smooth, shots, groups, N };
}

function stateAt(m, P, i, t) {
  const n = m.hosts.length; const f = Math.min(P.N - 1, Math.floor(t * FPS));
  const active = m.timeline.filter(l => t >= l.t0 - 0.02 && t <= l.t1 + 0.05);
  const speakerNow = active.length ? active[0].h : null;
  const l = active.find(x => x.h === i);
  let mouth = 'X';
  if (l) { const u = t - l.cue0; const c = (l.cues || []).find(c => u >= c.start && u < c.end); mouth = c ? c.value : 'X'; }
  const g = P.smooth[i][f];
  let blink = 0; for (const b of P.blinks[i]) if (t >= b && t < b + 0.14) blink = Math.sin(Math.PI * (t - b) / 0.14);
  const me = P.L[i];
  // bakış: konuşana; konuşan kişi en yakın dinleyiciye, arada kameraya
  let target = speakerNow != null && speakerNow !== i ? P.L[speakerNow].x : null;
  if (speakerNow === i || speakerNow == null) { const others = P.L.filter((_, j) => j !== i); if (others.length) target = others.reduce((a, b) => Math.abs(b.x - me.x) < Math.abs(a.x - me.x) ? b : a).x; }
  let look = [target == null ? 0 : Math.sign(target - me.x) * 0.9, 0.1];
  if (l && Math.sin(t * 0.6 + i * 2) > 0.6) look = [0, 0.15];
  const playing = m.Y && m.Y.wins.some(w => t >= w.a && t < w.b + 0.3);
  if (playing) look = [Math.sign(960 - me.x) * 0.8, -0.35];
  const speaking = !!l;
  const tilt = 2.2 * Math.sin(t * 1.2 + i * 1.7) + (speaking ? 3.5 * Math.sin(t * 2.5 + i) * g : 0);
  let nod = 2.5 * Math.sin(t * 2 + i);
  if (!speaking && speakerNow != null) { const ph = (t + i * 0.7) % 3.3; if (ph < 0.5) nod += Math.sin(Math.PI * ph / 0.5) * 9; }
  const gs = 0.5 + 0.5 * Math.sin(t * 1.8 + i);
  const up = 16 + g * (30 + 12 * gs), lo = 8 + g * (115 + 30 * gs);
  const rest = [15 + 2 * Math.sin(t * 1.1 + i), 6];
  // konuşurken karşısındakine dönük kol jest yapar; çok coşkuluysa iki kol
  let armL = rest, armR = rest;
  if (speaking) { if (me.dir > 0) armR = [up, lo]; else armL = [up, lo]; if (g > 0.55 && Math.sin(t * 0.9 + i) > 0.3) { armL = [up * 0.9, lo * 0.85]; armR = [up * 0.9, lo * 0.85]; } }
  return { mouth, blink, look, tilt, nod, brow: speaking ? 0.2 + 0.6 * g : 0.12, breath: 0.5 + 0.5 * Math.sin(t * 1.6 + i), armL, armR };
}

function camera(m, P, t) {
  if (m.story) return storyCamera(m, P, t);
  let s = P.shots[0]; for (const x of P.shots) if (x.t <= t) s = x;
  const nx = P.shots.find(x => x.t > s.t); const u = nx ? Math.min(1, (t - s.t) / Math.max(1, nx.t - s.t)) : 0;
  let z, cx, cy;
  if (VERT) {   // dikey: geniş = iki karakter boy boy, yakın = konuşanın üst gövdesi
    if (s.kind === 'close') { const p = P.L[s.h]; return fitView(p.x, p.y - 640 * p.sc, 600 * (1 - 0.05 * u)); }
    return fitView(W / 2, H / 2, H * (1 - 0.04 * u));
  }
  if (s.kind === 'close' && m.hosts.length > 1) { const p = P.L[s.h]; z = 1.55 + 0.07 * u; cx = p.x + p.dir * 170; cy = 560; }
  else if (s.kind === 'close') { const p = P.L[s.h]; z = 1.35 + 0.06 * u; cx = p.x; cy = 600; }
  else if (s.kind === 'screen') { z = 1.72 + 0.04 * u; cx = SCR.x + SCR.w / 2; cy = SCR.y + SCR.h / 2 + 18; }
  else { z = 1.0 + 0.035 * u; cx = W / 2; cy = H / 2; }
  const w = W / z, h = H / z;
  cx = Math.min(Math.max(cx, w / 2), W - w / 2); cy = Math.min(Math.max(cy, h / 2), H - h / 2);
  return [cx - w / 2, cy - h / 2, w, h];
}

/* ---------- hikâye anlatımı: her cümle ayrı çekim (mekân, karakterler, ifade, jest, nesne, çekim türü) ---------- */
const norm = w => String(w).toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]/gu, '');
function storyPrepare(m) {
  const hosts = m.hosts, total = m.sec, N = Math.ceil(total * FPS) + 2;
  const shots = m.story.shots.slice().sort((a, b) => a.t0 - b.t0); shots[0].t0 = 0;
  shots.forEach((x, k) => { x.t1 = k + 1 < shots.length ? shots[k + 1].t0 : total; x.emphSet = new Set((x.emph || []).map(norm).filter(Boolean)); });
  const shotAt = t => { let s = shots[0]; for (const x of shots) if (x.t0 <= t + 1e-6) s = x; return s; };
  const blinks = hosts.map((_, i) => { const r = rng(17 + i * 31); const out = []; let t = 0.6 + r() * 1.5; while (t < total) { out.push(t); t += 2.3 + r() * 2.6; } return out; });
  const energy = hosts.map(() => new Float32Array(N));
  for (const l of m.timeline) for (const c of l.cues || []) {
    const a = l.cue0 + c.start, sp = shotAt(a).speaker; if (sp == null || !energy[sp]) continue;
    for (let i = Math.max(0, Math.floor(a * FPS)); i < Math.min(N, Math.ceil((l.cue0 + c.end) * FPS)); i++) energy[sp][i] = Math.max(energy[sp][i], OPEN[c.value] || 0);
  }
  const smooth = energy.map(e => { const o = new Float32Array(N); let v = 0; for (let i = 0; i < N; i++) { v += (e[i] - v) * 0.08; o[i] = v; } return o; });
  // altyazı: 2 satırlık kısa gruplar; o çekimin vurgu kelimeleri sarı
  const words = m.timeline.flatMap(l => (l.w || []).map(w => ({ w: w[0], t0: w[1], t1: w[2] }))).sort((a, b) => a.t0 - b.t0);
  words.forEach(w => { w.e = shotAt(w.t0).emphSet.has(norm(w.w)); });
  const groups = []; let cur = [];
  words.forEach((w, j) => { cur.push(w); const nx = words[j + 1]; const chars = cur.map(x => x.w).join(' ').length;
    if (!nx || cur.length >= 7 || chars > (VERT ? 30 : 44) || (/[.!?…]$/.test(w.w) && cur.length >= 2) || nx.t0 - w.t1 > 0.6 || shotAt(nx.t0) !== shotAt(w.t0)) { groups.push({ words: cur.map(x => [x.w, x.t0, x.t1, x.e]), t0: cur[0].t0, t1: w.t1 }); cur = []; } });
  return { shots, shotAt, blinks, smooth, groups, N };
}
function storyLayout(sh, t) {   // o çekimdeki karakterlerin yeri
  const n = Math.min(3, sh.chars.length);
  const xs = (VERT ? { 1: [960], 2: [820, 1100], 3: [720, 960, 1200] } : { 1: [960], 2: [640, 1280], 3: [460, 960, 1460] })[Math.max(1, n)] || [960];
  const sc = (VERT ? { 1: 0.8, 2: 0.66, 3: 0.55 } : { 1: 0.86, 2: 0.8, 3: 0.7 })[Math.max(1, n)] || 0.7;
  const u = Math.min(1, Math.max(0, (t - sh.t0) / Math.max(0.5, sh.t1 - sh.t0)));
  return sh.chars.slice(0, 3).map((i, k) => {
    let x = xs[k], dir = n === 1 ? 1 : x < 960 ? 1 : x > 960 ? -1 : (sh.chars.indexOf(sh.focus) === 0 ? -1 : 1), walk = null;
    if (sh.move && sh.move !== 'yok' && i === sh.focus) { const dm = sh.move === 'yuru_sol' ? -1 : 1; x += dm * (u - 0.5) * (VERT ? 460 : 760); dir = dm; walk = t * 8; }
    return { i, x, y: 1010, sc, dir, walk };
  });
}
function storyState(m, P, sh, pos, t) {
  const i = pos.i, h = m.hosts[i], f = Math.min(P.N - 1, Math.floor(t * FPS)), g = P.smooth[i] ? P.smooth[i][f] : 0;
  let mouth = 'X';
  if (sh.speaker === i) { const l = m.timeline.find(x => t >= x.t0 - 0.02 && t <= x.t1 + 0.05); if (l) { const u = t - l.cue0; const c = (l.cues || []).find(c => u >= c.start && u < c.end); mouth = c ? c.value : 'X'; } }
  let blink = 0; for (const b of P.blinks[i]) if (t >= b && t < b + 0.14) blink = Math.sin(Math.PI * (t - b) / 0.14);
  const expr = (sh.expr && sh.expr[i]) || 'normal', prop = (sh.prop && sh.prop[i]) || h.prop || null, gesture = (sh.gesture && sh.gesture[i]) || 'yok';
  const others = storyLayout(sh, t).filter(p => p.i !== i), tgt = others.find(p => p.i === sh.speaker) || others[0];
  let look = tgt ? [Math.sign(tgt.x - pos.x) * 0.9, 0.1] : [0, 0.1];
  if (sh.speaker === i && Math.sin(t * 0.6 + i * 2) > 0.3) look = [0, 0.15];   // anlatan arada kameraya bakar
  if (expr === 'uzgun' || expr === 'utangac') look = [look[0] * 0.4, 0.7];
  const speaking = mouth !== 'X' || g > 0.15, walking = pos.walk != null;
  let arms = K.gestureArms(gesture, t, pos.dir, prop);
  if (!arms) {
    const rest = [15 + 2 * Math.sin(t * 1.1 + i), 6], hold = [8, 160], holdIt = prop && prop !== 'yok' && !['canta', 'tesbih'].includes(prop);
    const front = pos.dir > 0 ? 'armR' : 'armL', back = front === 'armR' ? 'armL' : 'armR';
    const gs = 0.5 + 0.5 * Math.sin(t * 1.8 + i);
    arms = { [front]: speaking && sh.speaker === i ? [16 + g * (30 + 12 * gs), 8 + g * (115 + 30 * gs)] : walking ? [15 + 18 * Math.sin(pos.walk), 6] : rest, [back]: holdIt ? hold : walking ? [15 - 18 * Math.sin(pos.walk), 6] : rest };
  }
  const tilt = 2 * Math.sin(t * 1.2 + i * 1.7) + (sh.speaker === i ? 3 * Math.sin(t * 2.5 + i) * g : 0) + (expr === 'gururlu' ? -4 : 0);
  const nod = 2.5 * Math.sin(t * 2 + i) + (expr === 'korkmus' ? 1.5 * Math.sin(t * 30) : 0);
  return { mouth, blink, look, tilt, nod, brow: 0.15 + 0.5 * g, breath: 0.5 + 0.5 * Math.sin(t * 1.6 + i), ...arms, expr, prop, gesture, walk: pos.walk, t };
}
function storyCamera(m, P, t) {
  const sh = P.shotAt(t), u = Math.min(1, Math.max(0, (t - sh.t0) / Math.max(0.5, sh.t1 - sh.t0)));
  const L = storyLayout(sh, t), fp = L.find(p => p.i === sh.focus) || L[0];
  if (!fp || sh.shot === 'genis') {
    const cx = VERT ? (L.length ? (fp && fp.walk != null ? fp.x : L.reduce((a, p) => a + p.x, 0) / L.length) : W / 2) + (L.length ? 0 : (u - 0.5) * 300) : W / 2;
    return fitView(cx, H / 2, H * (1 - 0.05 * u));
  }
  const h = m.hosts[fp.i], st = storyState(m, P, sh, fp, t), [hx, hy] = K.headPos(h.spec);
  if (sh.shot === 'detay') {
    const prop = st.prop && st.prop !== 'yok';
    const [px, py] = prop ? K.handPos(h.spec, st, fp.dir, -fp.dir) : [hx, hy];
    return fitView(fp.x + px * fp.sc, fp.y + (py + (prop ? (['tesbih', 'canta'].includes(st.prop) ? 70 : -40) : 0)) * fp.sc, (VERT ? 380 : 420) * (prop ? 1 : 0.95) * (1 - 0.06 * u));
  }
  return fitView(fp.x, fp.y + hy * fp.sc + (VERT ? 190 : 200), (VERT ? 640 : 640) * (1 - 0.05 * u));   // yakın: kafa + üst gövde
}
// altyazı: satırlara sarılmış, ortalanmış; vurgu kelimeleri sarı (hikâye) ya da söylenen kelime sarı (sohbet)
function captionSVG(words, t, y, size, karaoke) {
  const maxC = VERT ? 20 : 40, lines = [[]]; let len = 0;
  for (const w of words) { if (len && len + w[0].length > maxC) { lines.push([]); len = 0; } lines[lines.length - 1].push(w); len += w[0].length + 1; }
  const lh = size * 1.18, y0 = y - (lines.length - 1) * lh;
  return lines.map((ln, k) => `<text xml:space="preserve" x="${OW / 2}" y="${(y0 + k * lh).toFixed(1)}" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="${size}" stroke="#14121a" stroke-width="${Math.round(size * 0.2)}" stroke-linejoin="round" paint-order="stroke">`
    + ln.map((w, j) => `<tspan fill="${w[3] || (karaoke && t >= w[1] && t < w[2] + 0.05) ? '#f5c542' : '#ffffff'}">${esc(w[0])}${j < ln.length - 1 ? ' ' : ''}</tspan>`).join('') + '</text>').join('');
}

/* ---------- video yorumu: stüdyo ekranı ---------- */
const SCR = { x: 560, y: 96, w: 800, h: 450 };
const frameCache = new Map();
function frameData(file) {
  if (!frameCache.has(file)) { if (frameCache.size > 8) frameCache.delete(frameCache.keys().next().value); frameCache.set(file, fs.readFileSync(file).toString('base64')); }
  return frameCache.get(file);
}
function tvSVG(Y, t) {
  // hangi kare: oynayan parçanın karesi; aralarda son oynayan parçanın son karesi (duraklatılmış); başta ilk parçanın ilk karesi
  let file = null, state = 'wait', k = -1;
  for (let j = 0; j < Y.wins.length; j++) if (t >= Y.wins[j].a - 0.4) k = j;
  if (k < 0) { file = Y.wins[0].frames[0]; }
  else { const w = Y.wins[k]; if (t < w.a) { file = w.frames[0]; state = 'ready'; } else if (t < w.b) { file = w.frames[Math.min(w.frames.length - 1, Math.floor((t - w.a) * FPS))]; state = 'play'; } else { file = w.frames[w.frames.length - 1]; state = 'pause'; } }
  const { x, y, w, h } = SCR;
  let o = `<rect x="${x - 26}" y="${y - 26}" width="${w + 52}" height="${h + 52}" rx="22" fill="#000" fill-opacity="0.35" transform="translate(10 14)"/>`
    + `<rect x="${x - 22}" y="${y - 22}" width="${w + 44}" height="${h + 44}" rx="20" fill="#16151c" stroke="${OUT}" stroke-width="6"/>`
    + `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#000"/>`;
  if (file) o += `<image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet" href="${file}" xlink:href="${file}"/>`;   // çalışma klasörüne göre göreli yol (rsvg dosyadan okur)
  if (state !== 'play') {
    o += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#000" fill-opacity="${state === 'pause' ? 0.28 : 0.4}"/>`;
    if (state === 'pause') o += `<g opacity="0.9"><rect x="${x + w / 2 - 34}" y="${y + h / 2 - 40}" width="24" height="80" rx="6" fill="#fff"/><rect x="${x + w / 2 + 10}" y="${y + h / 2 - 40}" width="24" height="80" rx="6" fill="#fff"/></g>`;
    else o += `<g opacity="0.92"><circle cx="${x + w / 2}" cy="${y + h / 2}" r="52" fill="#000" fill-opacity="0.4"/><path d="M${x + w / 2 - 18},${y + h / 2 - 30} L${x + w / 2 + 32},${y + h / 2} L${x + w / 2 - 18},${y + h / 2 + 30} Z" fill="#fff"/></g>`;
  } else o += `<g><circle cx="${x + 28}" cy="${y + 28}" r="9" fill="#e74c3c"/><text x="${x + 46}" y="${y + 37}" font-family="Poppins" font-weight="700" font-size="24" fill="#fff" stroke="#000" stroke-width="4" paint-order="stroke">İZLİYORUZ</text></g>`;
  return o + `<rect x="${x + w / 2 - 70}" y="${y + h + 22}" width="140" height="14" rx="6" fill="#16151c" stroke="${OUT}" stroke-width="4"/>`;
}
// Video parçalarını sesin arasına yerleştirir: konuşma zamanlarını kaydırır, yeni ses dosyası ve parça karelerini hazırlar
async function applyYorum(m, work) {
  const Y = m.yorum; const tl = m.timeline; const n = tl.length;
  const src = path.join(work, 'yorum-video'); await fetchTo(Y.url, src);
  const PAD = 0.45;
  const segs = Y.segs.slice().sort((a, b) => a.before - b.before || a.from - b.from);
  const cuts = segs.map(s => {
    const i = Math.max(0, Math.min(n, s.before));
    const T = i === 0 ? 0 : i >= n ? m.sec : Math.min(tl[i].t0, Math.max(tl[i - 1].t1, (tl[i - 1].t1 + tl[i].t0) / 2));
    return { ...s, T, D: (s.to - s.from) + 2 * PAD };
  });
  const shift = t => t + cuts.filter(c => c.T <= t + 1e-6).reduce((a, c) => a + c.D, 0);
  // kareler (30 kare/sn, 1280x720 içine sığdırılmış)
  const wins = []; let acc = 0;
  for (const [k, c] of cuts.entries()) {
    const dir = path.join(work, `yv${k}`); fs.mkdirSync(dir, { recursive: true });
    await run(FFMPEG, ['-v', 'error', '-y', '-ss', c.from.toFixed(2), '-to', c.to.toFixed(2), '-i', src, '-vf', 'fps=30,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:black', '-q:v', '4', path.join(dir, '%05d.jpg')]);
    const frames = fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).sort().map(f => `yv${k}/${f}`);   // göreli yol
    if (!frames.length) throw new Error(`Video parçası ${k + 1} okunamadı (${c.from}–${c.to} sn)`);
    const a = c.T + acc + PAD; wins.push({ a, b: a + (c.to - c.from), frames }); acc += c.D;
  }
  // ses: konuşma parçaları + video parçaları sırayla
  const ins = ['-i', path.join(work, 'ses.mp3'), '-i', src]; const parts = []; const flt = []; let prev = 0;
  cuts.forEach((c, k) => {
    if (c.T > prev + 0.01) { flt.push(`[0:a]atrim=${prev.toFixed(3)}:${c.T.toFixed(3)},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo[p${k}]`); parts.push(`[p${k}]`); }
    const dur = c.to - c.from;
    if (Y.audio !== false) flt.push(`[1:a]atrim=${c.from.toFixed(3)}:${c.to.toFixed(3)},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo,afade=t=in:d=0.15,afade=t=out:st=${Math.max(0, dur - 0.35).toFixed(3)}:d=0.35,adelay=${Math.round(PAD * 1000)}|${Math.round(PAD * 1000)},apad=whole_dur=${c.D.toFixed(3)},atrim=0:${c.D.toFixed(3)}[v${k}]`);
    else flt.push(`anullsrc=r=44100:cl=stereo,atrim=0:${c.D.toFixed(3)}[v${k}]`);
    parts.push(`[v${k}]`); prev = c.T;
  });
  if (m.sec > prev + 0.01) { flt.push(`[0:a]atrim=${prev.toFixed(3)}:${m.sec.toFixed(3)},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo[pz]`); parts.push('[pz]'); }
  flt.push(`${parts.join('')}concat=n=${parts.length}:v=0:a=1[a]`);
  const out = path.join(work, 'ses-yorum.mp3');
  try { await run(FFMPEG, ['-v', 'error', '-y', ...ins, '-filter_complex', flt.join(';'), '-map', '[a]', '-c:a', 'libmp3lame', '-b:a', '192k', out]); }
  catch (e) { if (Y.audio !== false && /matches no streams|Stream specifier/.test(e.message)) { Y.audio = false; return applyYorum(m, work); } throw e; }
  fs.renameSync(out, path.join(work, 'ses.mp3'));
  // zamanları kaydır
  for (const l of tl) { const d = shift(l.t0) - l.t0; l.t0 += d; l.t1 += d; l.w = (l.w || []).map(w => [w[0], +(w[1] + d).toFixed(3), +(w[2] + d).toFixed(3)]); }
  if (m.bg && Array.isArray(m.bg.segments)) m.bg.segments = m.bg.segments.map(x => ({ ...x, t0: x.t0 > 0 ? shift(x.t0) : 0 }));
  m.sec = +(m.sec + acc).toFixed(3);
  m.Y = { wins };
  console.log(`Video yorumu: ${wins.length} parça, toplam ${acc.toFixed(1)} sn eklendi`);
}

function bgAt(BGL, t, cut) {   // sahneye göre arka plan; geçişte 0,6 sn çapraz geçiş (hikâyede keskin kesme)
  let k = 0; for (let j = 0; j < BGL.length; j++) if (BGL[j].t0 <= t + 1e-6) k = j;
  const a = k > 0 && !cut ? (t - BGL[k].t0) / 0.6 : 1;
  return a < 1 ? `${BGL[k - 1].svg}<g opacity="${a.toFixed(3)}">${BGL[k].svg}</g>` : BGL[k].svg;
}
function frameSVG(m, P, BGL, i) {
  if (m.motion) return motionFrame(m, P, i / FPS);
  const t = i / FPS; const bgSVG = bgAt(BGL, t, !!m.story);
  const [vx, vy, vw, vh] = camera(m, P, t);
  const sx = OW / vw;
  let chars = '';
  if (m.Y) chars += tvSVG(m.Y, t);
  if (m.story) {
    const sh = P.shotAt(t);
    for (const p of storyLayout(sh, t)) { const h = m.hosts[p.i]; if (!h) continue; const bob = p.walk != null ? -Math.abs(Math.sin(p.walk)) * 14 : 0;
      chars += `<g transform="translate(${p.x.toFixed(1)} ${(p.y + bob).toFixed(1)}) scale(${p.sc})">${K.svg(h.spec, storyState(m, P, sh, p, t), p.dir, { headUrl: h.headData, uid: 'h' + p.i })}</g>`; }
  } else m.hosts.forEach((h, k) => { const p = P.L[k]; chars += `<g transform="translate(${p.x} ${p.y}) scale(${p.sc})">${K.svg(h.spec, stateAt(m, P, k, t), p.dir, { headUrl: h.headData, uid: 'h' + k })}</g>`; });
  let ui = '';
  // altyazı
  if (m.captions !== false && (m.story || VERT)) {   // hikâye ve dikey: büyük, ortada, 2 satır
    const g = P.groups.find(g => t >= g.t0 - 0.1 && t <= g.t1 + 0.35);
    if (g) { const pop = Math.min(1, (t - g.t0 + 0.1) / 0.12), s = 0.86 + 0.14 * pop, cy = VERT ? 1420 : 960;
      ui += `<g transform="translate(${OW / 2} ${cy}) scale(${s.toFixed(3)}) translate(${-OW / 2} ${-cy})">${captionSVG(g.words.map(w => [w[0], w[1], w[2], m.story ? w[3] : false]), t, cy, VERT ? 76 : 60, !m.story)}</g>`; }
  } else if (m.captions !== false) {
    const g = P.groups.find(g => t >= g.t0 - 0.1 && t <= g.t1 + 0.35);
    if (g) {
      const host = m.hosts[g.h] || {}; const col = host.color || '#e0a458';
      const spans = g.words.map(w => `<tspan fill="${t >= w[1] && t < w[2] + 0.05 ? '#f5c542' : '#ffffff'}">${esc(w[0])} </tspan>`).join('');
      ui += `<text xml:space="preserve" x="960" y="1010" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="50" stroke="#14121a" stroke-width="10" stroke-linejoin="round" paint-order="stroke">${spans}</text>`;
      if (host.name) ui += `<g><rect x="${960 - 14 - host.name.length * 13}" y="912" width="${28 + host.name.length * 26}" height="44" rx="12" fill="${col}"/><text x="960" y="944" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="28" fill="#14121a">${esc(host.name.toLocaleUpperCase('tr'))}</text></g>`;
    }
  }
  // köşede podcast adı (sürekli, küçük); açılışta bölüm başlığı
  const tEnd = m.story && P.shots[1] ? Math.min(4.5, Math.max(2.2, P.shots[1].t0 - 0.05)) : 4.5;   // hikâyede başlık ilk kesmede kalkar
  const show = [m.show, m.episode ? `Bölüm ${m.episode}` : ''].filter(Boolean).join(' · ');
  if (show) ui += `<g opacity="${Math.min(1, t / 0.6).toFixed(3)}"><rect x="${OW - 60 - show.length * 17}" y="${VERT ? 90 : 36}" width="${show.length * 17 + 30}" height="50" rx="12" fill="#14121a" fill-opacity="0.6"/><text x="${OW - 45}" y="${VERT ? 124 : 70}" text-anchor="end" font-family="Poppins" font-weight="700" font-size="28" fill="#ffffff">${esc(show)}</text></g>`;
  if (m.title && t < tEnd && VERT) {   // dikey: başlık üstte ortada, en fazla 2 satır
    const a = Math.min(1, t / 0.4, (tEnd - t) / 0.3); const ws = String(m.title).split(/\s+/), ls = [[]]; for (const w of ws) { if (ls[ls.length - 1].join(' ').length + w.length > 24 && ls[ls.length - 1].length) { if (ls.length === 2) { ls[1].push('…'); break; } ls.push([]); } ls[ls.length - 1].push(w); }
    ui += `<g opacity="${a.toFixed(3)}"><rect x="60" y="170" width="${OW - 120}" height="${40 + ls.length * 64}" rx="22" fill="#14121a" fill-opacity="0.72"/>${ls.map((l, k) => `<text x="${OW / 2}" y="${232 + k * 64}" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="52" fill="#f5c542">${esc(l.join(' '))}</text>`).join('')}</g>`;
  } else if (m.title && t < tEnd) { const a = Math.min(1, t / 0.4, (tEnd - t) / 0.3); ui += `<g opacity="${a.toFixed(3)}"><rect x="40" y="36" width="${Math.min(1840 - (show ? show.length * 17 + 60 : 0), 60 + m.title.length * 24)}" height="70" rx="16" fill="#14121a" fill-opacity="0.72"/><text x="70" y="83" font-family="Poppins" font-weight="700" font-size="40" fill="#f5c542">${esc(m.title)}</text></g>`; }
  const fade = t < 0.4 ? 1 - t / 0.4 : t > m.sec - 0.6 ? Math.min(1, (t - (m.sec - 0.6)) / 0.6) : 0;
  if (fade > 0) ui += `<rect width="${OW}" height="${OH}" fill="#000" fill-opacity="${fade.toFixed(3)}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${OW}" height="${OH}" viewBox="0 0 ${OW} ${OH}">`
    + `<g transform="scale(${sx.toFixed(5)}) translate(${(-vx).toFixed(2)} ${(-vy).toFixed(2)})">${bgSVG}${chars}</g>${ui}</svg>`;
}

/* ---------------- ana akış ---------------- */
export async function render(m, work, onProg = () => {}) {
  const t0 = Date.now();
  VERT = m.format === 'dikey'; OW = VERT ? 1080 : W; OH = VERT ? 1920 : H;
  if (VERT && m.yorum) { console.log('Dikey videoda video yorumu ekranı yok; yorum parçaları atlandı'); m.yorum = null; }
  if (Array.isArray(m.audio_clips) && m.audio_clips.length) {   // sahne sahne seslendirme: her parça kendi zamanına yerleştirilir
    const ins = [], flt = [];
    for (const [k, c] of m.audio_clips.entries()) { const fl = path.join(work, `parca-${k}.mp3`); await fetchTo(c.url, fl); ins.push('-i', fl); flt.push(`[${k}:a]aresample=44100,aformat=channel_layouts=mono,adelay=${Math.round(c.t0 * 1000)}:all=1[a${k}]`); }
    const n = m.audio_clips.length;
    await run(FFMPEG, ['-v', 'error', '-y', ...ins, '-filter_complex', flt.join(';') + ';' + m.audio_clips.map((_, k) => `[a${k}]`).join('') + `amix=inputs=${n}:normalize=0:dropout_transition=0,apad=whole_dur=${m.sec.toFixed(2)}[out]`, '-map', '[out]', '-t', m.sec.toFixed(2), '-c:a', 'libmp3lame', '-b:a', '160k', path.join(work, 'ses.mp3')]);
  } else await fetchTo(m.audio_url, path.join(work, 'ses.mp3'));
  for (const [k, h] of m.hosts.entries()) if (h.head_url) {   // gerçek fotoğraf kafa: bir kez indirilip gömülür
    try { const f_ = path.join(work, `kafa-${k}.png`); await fetchTo(h.head_url, f_); h.headData = `kafa-${k}.png`; }   // göreli yol: SVG aynı klasörden okunur
    catch (e) { console.error('Kafa görseli alınamadı:', e.message); }
  }
  if (m.yorum && Array.isArray(m.yorum.segs) && m.yorum.segs.length) await applyYorum(m, work);
  if (m.motion) for (const [k, sc] of m.motion.scenes.entries()) if (sc.image_url) {   // sahne görselleri: indirilip 1080 genişliğe küçültülür, göreli yolla gömülür
    try { const src = path.join(work, `gorsel-kaynak-${k}`), jpg = path.join(work, `gorsel-${k}.jpg`); await fetchTo(sc.image_url, src);
      await run(FFMPEG, ['-v', 'error', '-y', '-i', src, '-vf', 'scale=1080:1080:force_original_aspect_ratio=increase', '-frames:v', '1', '-q:v', '3', jpg]); sc.image_file = path.basename(jpg); }
    catch (e) { console.error('Sahne görseli alınamadı:', k, e.message); }
  }
  let bgSVG;
  if (m.bg && m.bg.url) {   // kullanıcının görseli: 1920x1080'e kırpılıp gömülür
    const src = path.join(work, 'arka-kaynak'); await fetchTo(m.bg.url, src);
    const jpg = path.join(work, 'arka.jpg');
    await run(FFMPEG, ['-v', 'error', '-y', '-i', src, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`, '-q:v', '3', jpg]);
    bgSVG = `<image width="${W}" height="${H}" href="arka.jpg" xlink:href="arka.jpg"/>`;
  } else bgSVG = K.background((m.bg && m.bg.preset) || 'atolye');
  // kütüphane görselleri (lib:...) indirilip 1920x1080'e kırpılarak gömülür
  const libSVG = {};
  for (const [k, url] of Object.entries((m.bg && m.bg.images) || {})) {
    try {
      const n = Object.keys(libSVG).length, src = path.join(work, `kutuphane-${n}`), jpg = src + '.jpg';
      await fetchTo(url, src);
      await run(FFMPEG, ['-v', 'error', '-y', '-i', src, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`, '-q:v', '3', jpg]);
      libSVG[k] = `<image width="${W}" height="${H}" href="${path.basename(jpg)}" xlink:href="${path.basename(jpg)}"/>`;
    } catch (e) { console.error('Kütüphane arka planı alınamadı:', k, e.message); }
  }
  const BGL = m.bg && Array.isArray(m.bg.segments) && m.bg.segments.length
    ? m.bg.segments.map(x => ({ t0: +x.t0 || 0, svg: x.preset === 'gorsel' ? bgSVG : libSVG[x.preset] || K.background(/^lib:/.test(x.preset) ? 'atolye' : x.preset) })).sort((a, b) => a.t0 - b.t0)
    : [{ t0: 0, svg: bgSVG }];
  BGL[0].t0 = 0;
  await lipsync(m, work, (d, n) => onProg(d, n * 6));
  const P = prepare(m);
  const N = Math.ceil(m.sec * FPS);
  console.log(`Kareler: ${N} (${m.sec.toFixed(1)} sn), ${OW}x${OH}, ${m.hosts.length} karakter${m.story ? ', ' + m.story.shots.length + ' çekim (hikâye)' : ''}, dudak senkronu ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
  const video = path.join(work, 'kukla.mp4');
  const ff = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-i', path.join(work, 'ses.mp3'),
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', video], { stdio: ['pipe', 'inherit', 'inherit'] });
  let ffClosed = false; ff.stdin.on('error', () => { ffClosed = true; });   // ses bitince ffmpeg (-shortest) erken kapanabilir
  const ffDone = new Promise((ok, no) => ff.on('close', c => { ffClosed = true; c === 0 ? ok() : no(new Error('ffmpeg kodlama hatası ' + c)); }));
  // kareler paralel çizilir, sırayla yazılır
  const ready = new Map(); let next = 0, produced = 0; const workers = Math.max(2, os.cpus().length);
  const flush = async () => { while (ready.has(next)) { const b = ready.get(next); ready.delete(next); next++; if (ffClosed) continue; if (!ff.stdin.write(b)) await new Promise(z => { ff.stdin.once('drain', z); ff.once('close', z); }); } };
  let idx = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (idx < N && !ffClosed) {
      const i = idx++;
      while (i - next > workers * 6) await new Promise(z => setTimeout(z, 5));   // bellek sınırı
      // SVG çalışma klasörüne yazılır: görseller (kafa, arka plan, video kareleri) göreli yolla, tekrar tekrar gömülmeden okunur
      const sf = path.join(work, `kare-${i}.svg`); fs.writeFileSync(sf, frameSVG(m, P, BGL, i));
      const png = await run('rsvg-convert', ['-f', 'png', sf]); fs.unlinkSync(sf);
      ready.set(i, png); await flush();
      if (++produced % 150 === 0) { onProg(N / 6 + produced, N / 6 + N); console.log(`  ${produced}/${N} kare (${((Date.now() - t0) / 1000).toFixed(0)} sn)`); }
    }
  }));
  await flush(); if (!ffClosed) ff.stdin.end(); await ffDone;
  const cover = path.join(work, 'kapak.jpg');
  const best = m.motion ? ((m.motion.scenes[1] || m.motion.scenes[0]).t0 + 1.0) : m.story ? ((P.shots.find(s => s.shot === 'yakin' && s.t0 > 1) || P.shots[Math.min(1, P.shots.length - 1)]).t0 + 0.8) : (P.shots.find(s => s.kind === 'close') || { t: Math.min(3, m.sec / 2) }).t + 1.2;
  await run(FFMPEG, ['-v', 'error', '-y', '-ss', Math.min(m.sec - 0.5, best).toFixed(2), '-i', video, '-frames:v', '1', '-q:v', '3', cover]);
  console.log(`Bitti: ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
  return { video, cover };
}

async function http(url, opt = {}) {
  for (let k = 0; k < 4; k++) {
    try { const r = await fetch(url, opt); if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200)); return r; }
    catch (e) { if (k === 3) throw e; await new Promise(z => setTimeout(z, 3000 * (k + 1))); }
  }
}
async function taskMain() {
  const base = process.env.API_BASE.replace(/\/$/, ''), api = p => `${base}/api/task/${process.env.TASK_ID}${p}?token=${process.env.TASK_TOKEN}`;
  const post = (p, o) => http(api(p), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  try {
    const m = (await (await http(api(''))).json()).items[0];
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kukla-'));
    let last = 0;
    const { video, cover } = await render(m, work, (d, t) => { if (Date.now() - last > 5000) { last = Date.now(); post('/progress', { done: Math.round(d), total: Math.round(t) }).catch(() => {}); } });
    const fk = m.format === 'dikey' ? 'dikey' : 'yatay', u = m.uploads[fk] || m.uploads.yatay;
    await http(u.video.url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: fs.readFileSync(video) });
    await http(u.cover.url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: fs.readFileSync(cover) });
    await post('/result', { results: [{ [fk]: { video: u.video.path, cover: u.cover.path, mb: +(fs.statSync(video).size / 1048576).toFixed(1) } }] });
  } catch (e) {
    console.error(e);
    await post('/result', { error: String(e.message || e).slice(0, 800) }).catch(() => {});
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (process.argv[2]) {
    const m = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); const out = path.resolve(process.argv[3] || '.');
    fs.mkdirSync(out, { recursive: true });
    render(m, out, (d, t) => {}).then(r => console.log(r)).catch(e => { console.error(e); process.exit(1); });
  } else taskMain();
}
