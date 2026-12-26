// Kukla Stüdyosu render'ı (GitHub Actions, ücretsiz): podcast sesinin konuşma zamanları + kodla çizilen kukla karakterler
// → Rhubarb Lip Sync ile her satırın ağız şekilleri → her kare SVG (public/kukla-char.js) → rsvg-convert → ffmpeg.
// Kullanım: görev modu (TASK_ID/API_BASE/TASK_TOKEN ortamda) ya da yerel deneme: node render.mjs manifest.json çıktı_klasörü
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { motionPrepare, motionFrame } from './motion.mjs';
import { geziFetch, geziPrepare, geziFrame } from './gezi.mjs';   // yer tanıtımı: kendi klipleri + harita
import { tarzFor, dokuSVG } from './tarz.mjs';   // görsel tarzlar: renk, doku, film efekti   // YouTube Stüdyosu: hareketli yazı + avatar
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const K = require(path.join(HERE, '..', '..', 'public', 'kukla-char.js'));
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const RHUBARB = process.env.RHUBARB || 'rhubarb';
const W = 1920, H = 1080, FPS = 30;   // sahne (dünya) koordinatları hep 1920x1080; kamera bunun bir penceresini çeker
let OW = W, OH = H, VERT = false;      // çıktı boyutu: yatay 1920x1080 ya da dikey 1080x1920
// KOLAJ: figür sahnelerinin fotoğraflarından kişi/nesne arka planından ayrılır (rembg, ücretsiz, koşucuda); olmazsa yırtık kenarlı baskı kullanılır
async function kolajCutouts(m, work) {
  const list = m.motion.scenes.filter(sc => sc.type === 'gorsel' && sc.image_file); if (!list.length) return;
  const KES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'py', 'kes.py');
  try { await run('python3', ['-c', 'import rembg, cv2']); }
  catch { console.log('Kolaj: rembg kuruluyor…'); try { await run('python3', ['-m', 'pip', 'install', '--quiet', '--break-system-packages', 'rembg[cpu,cli]', 'opencv-python-headless']); } catch { try { await run('python3', ['-m', 'pip', 'install', '--quiet', 'rembg[cpu,cli]', 'opencv-python-headless']); } catch (e) { console.error('rembg kurulamadı, yırtık baskı kullanılacak:', e.message); return; } } }
  for (const sc of list) {
    const k = m.motion.scenes.indexOf(sc), raw = path.join(work, `kes-ham-${k}.png`), cut = path.join(work, `kes-${k}.png`);
    try {
      let okRun = false; for (const model of ['isnet-general-use', 'u2netp']) { try { await run('rembg', ['i', '-m', model, path.join(work, sc.image_file), raw]); okRun = true; break; } catch (e) { console.error('rembg', model, e.message); } }
      if (!okRun) continue;
      const r = JSON.parse(String(await run('python3', [KES, raw, cut])).trim().split('\n').pop());
      if (r.ok) { sc.cut_file = path.basename(cut); sc.cut_ar = r.ar; } console.log(`Kolaj sahne ${k + 1}: ${r.ok ? 'figür kesildi' : 'yırtık baskı'} (kaplama ${r.cov})`);
    } catch (e) { console.error('Kolaj kesme', k + 1, e.message); }
  }
}
// Tempo: kelime zamanlarına göre uzun boşlukları kısaltır (+ isteğe bağlı hızlandırma); bütün zamanlar yeni sese göre kaydırılır
async function tightAudio(m, work) {
  const G = +m.tight.gap || 0.26, S = Math.max(1, Math.min(1.15, +m.tight.speed || 1));
  const W = []; (m.timeline || []).forEach(l => (l.w || []).forEach(w => W.push([+w[1], +w[2]]))); W.sort((a, b) => a[0] - b[0]);
  if (W.length < 3) return;
  const cuts = [];
  if (W[0][0] > 0.4) cuts.push([0.08, W[0][0] - 0.15]);
  for (let i = 0; i + 1 < W.length; i++) { const e = Math.max(W[i][1], i ? W[i - 1][1] : 0), n = W[i + 1][0]; if (n - e > G + 0.12) cuts.push([e + G * 0.45, n - G * 0.55]); }
  const last = Math.max(...W.map(w => w[1])); if (m.sec - last > 0.9) cuts.push([last + 0.7, m.sec]);
  const removed = cuts.reduce((a, c) => a + c[1] - c[0], 0); if (removed < 0.3 && S === 1) return;
  const keep = []; let p = 0; for (const [a, b] of cuts) { if (a > p) keep.push([p, a]); p = b; } if (p < m.sec) keep.push([p, m.sec]);
  const out = path.join(work, 'ses-tempo.mp3');
  await run(FFMPEG, ['-v', 'error', '-y', '-i', path.join(work, 'ses.mp3'), '-af', `aselect=expr='${keep.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join('+')}',asetpts=N/SR/TB${S > 1.001 ? `,atempo=${S.toFixed(3)}` : ''}`, '-c:a', 'libmp3lame', '-b:a', '192k', out]);
  fs.renameSync(out, path.join(work, 'ses.mp3'));
  const map = t => { let d = 0; for (const [a, b] of cuts) { if (t >= b) d += b - a; else if (t > a) d += t - a; } return +((t - d) / S).toFixed(3); };
  (m.timeline || []).forEach(l => { l.t0 = map(l.t0); l.t1 = map(l.t1); if (l.cue0 != null) l.cue0 = map(l.cue0); (l.w || []).forEach(w => { w[1] = map(w[1]); w[2] = map(w[2]); }); });
  for (const sc of [...((m.motion && m.motion.scenes) || []), ...((m.gezi && m.gezi.scenes) || []), ...((m.mek && m.mek.scenes) || []), ...((m.masal && m.masal.scenes) || []), ...((m.haber && m.haber.scenes) || []), ...((m.teknik && m.teknik.scenes) || []), ...((m.yapi && m.yapi.scenes) || [])]) { if (sc.t0 != null) sc.t0 = map(sc.t0); if (sc.t1 != null) sc.t1 = map(sc.t1); }
  const old = m.sec; m.sec = map(m.sec); console.log(`Tempo: ${cuts.length} boşluk kısaltıldı, ${old.toFixed(1)} sn → ${m.sec.toFixed(1)} sn${S > 1 ? ` (×${S})` : ''}`);
}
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
  if (m.gezi) return geziPrepare(m);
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
let LANGR = 'tr';   // bölümün dili: büyük/küçük harf dönüşümü (Türkçe i/İ) buna göre
const norm = w => String(w).toLocaleLowerCase(LANGR).replace(/[^\p{L}\p{N}]/gu, '');
function storyPrepare(m) {
  const hosts = m.hosts, total = m.sec, N = Math.ceil(total * FPS) + 2;
  const shots = m.story.shots.slice().sort((a, b) => a.t0 - b.t0); shots[0].t0 = 0;
  shots.forEach((x, k) => { x.t1 = k + 1 < shots.length ? shots[k + 1].t0 : total; x.emphSet = new Set((x.emph || []).map(norm).filter(Boolean)); });
  const shotAt = t => { let s = shots[0]; for (const x of shots) if (x.t0 <= t + 1e-6) s = x; return s; };
  const blinks = hosts.map((_, i) => { const r = rng(17 + i * 31); const out = []; let t = 0.6 + r() * 1.5; while (t < total) { out.push(t); t += 2.3 + r() * 2.6; } return out; });
  const energy = hosts.map(() => new Float32Array(N));
  for (const l of m.timeline) if (!l.ic) for (const c of l.cues || []) {   // iç seste ağız oynamaz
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
  return { shots, shotAt, blinks, smooth, groups, N, words };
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
  if (sh.speaker === i) { const l = m.timeline.find(x => t >= x.t0 - 0.02 && t <= x.t1 + 0.05); if (l && !l.ic) { const u = t - l.cue0; const c = (l.cues || []).find(c => u >= c.start && u < c.end); mouth = c ? c.value : 'X'; } }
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
    if (!prop) return fitView(fp.x + hx * fp.sc, fp.y + hy * fp.sc + 40, (VERT ? 520 : 420) * (1 - 0.06 * u));
    // eşya + yüz birlikte: kafa kesilmez (dikeyde dar kadraj yüzü dışarıda bırakıyordu)
    const ax = fp.x + px * fp.sc, ay = fp.y + (py + (['tesbih', 'canta'].includes(st.prop) ? 70 : -40)) * fp.sc, bx = fp.x + hx * fp.sc, by = fp.y + hy * fp.sc;
    const AR = VERT ? 9 / 16 : 16 / 9, need = Math.max(Math.abs(ay - by) + 360 * fp.sc, (Math.abs(ax - bx) + 300 * fp.sc) / AR, VERT ? 560 : 420);
    return fitView((ax + bx) / 2, (ay + by) / 2 - 20 * fp.sc, need * (1 - 0.05 * u));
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

/* ---------- skeç: düşünce balonu ve konuşan etiketi ---------- */
function bubbleIcon(b) {   // balonun içi: simge adı, kısa yazı ya da ? ! …
  const L = 'stroke="#111" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"';
  switch (b) {
    case 'kalp': return `<path d="M0,38 C-60,0 -40,-44 0,-18 C40,-44 60,0 0,38 Z" fill="#e8413c" ${L}/>`;
    case 'makas': return `<circle cx="-30" cy="22" r="16" fill="none" ${L} stroke="#e8413c"/><circle cx="-30" cy="-22" r="16" fill="none" ${L} stroke="#e8413c"/><path d="M-16,14 L48,-26 M-16,-14 L48,26" ${L}/>`;
    case 'para': return `<circle r="38" fill="#f5c542" ${L}/><text y="20" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="52" fill="#111">$</text>`;
    case 'saat': return `<circle r="38" fill="#fff" ${L}/><path d="M0,-22 L0,0 L16,12" fill="none" ${L}/>`;
    case 'ampul': return `<circle cy="-10" r="30" fill="#ffe066" ${L}/><rect x="-14" y="18" width="28" height="18" rx="4" fill="#bbb" ${L}/>`;
    case 'kilit': return `<rect x="-30" y="-4" width="60" height="44" rx="8" fill="#f5c542" ${L}/><path d="M-18,-4 L-18,-20 C-18,-44 18,-44 18,-20 L18,-4" fill="none" ${L}/>`;
    case 'yildiz': return `<path d="M0,-40 L12,-12 L42,-12 L18,6 L26,36 L0,18 L-26,36 L-18,6 L-42,-12 L-12,-12 Z" fill="#f5c542" ${L}/>`;
    case 'kafatasi': return `<path d="M-32,8 C-36,-40 36,-40 32,8 L22,16 L22,32 L-22,32 L-22,16 Z" fill="#fff" ${L}/><circle cx="-12" cy="-4" r="8" fill="#111"/><circle cx="12" cy="-4" r="8" fill="#111"/>`;
    case 'ates': return `<path d="M0,40 C-34,40 -36,8 -14,-14 C-12,4 -2,4 0,-40 C22,-14 34,4 30,16 C28,32 16,40 0,40 Z" fill="#ff7a1a" ${L}/>`;
    case 'uyku': return `<text y="18" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="56" fill="#4a6cf7">Zzz</text>`;
    case 'yemek': return `<ellipse cy="14" rx="44" ry="16" fill="#fff" ${L}/><path d="M-26,8 C-26,-30 26,-30 26,8 Z" fill="#c8843a" ${L}/>`;
    case 'ev': return `<path d="M-38,0 L0,-34 L38,0 L38,36 L-38,36 Z" fill="#fff" ${L}/><rect x="-10" y="12" width="20" height="24" fill="#c8843a"/>`;
    case 'araba': return `<path d="M-44,14 L-34,-10 C-30,-18 -22,-22 -12,-22 L16,-22 C26,-22 32,-16 36,-10 L46,14 L46,26 L-44,26 Z" fill="#e8413c" ${L}/><circle cx="-24" cy="28" r="10" fill="#111"/><circle cx="26" cy="28" r="10" fill="#111"/>`;
  }
  const s = String(b || '…'), sz = s.length <= 1 ? 92 : s.length <= 3 ? 64 : s.length <= 5 ? 46 : 38;
  return `<text y="${(sz * 0.35).toFixed(0)}" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="${sz}" fill="${/^[?!.…]+$/.test(s) ? '#111' : '#1f9d55'}">${esc(s)}</text>`;
}
function thoughtBubble(hx, hy, sc, side, b, a, t, V) {   // başın üstünde bulut balon; a: belirme (0–1); V: kamera görüşü (balon kadrajda kalsın)
  if (a <= 0) return '';
  let k = sc * (0.6 + 0.4 * Math.min(1, a * 1.3)) * (1 + 0.02 * Math.sin(t * 3)), cx = hx + side * 150 * sc, cy = hy - 330 * sc;
  if (V) { const [vx, vy, vw, vh] = V; k = Math.min(k, vw * 0.34 / 300); const rx = 160 * k, ry = 130 * k;
    cx = Math.max(vx + rx + vw * 0.03, Math.min(vx + vw - rx - vw * 0.03, cx)); cy = Math.max(vy + ry + vh * 0.06, Math.min(vy + vh * 0.45, cy)); }
  const C = [[-70, 6, 62], [0, -24, 74], [72, 4, 62], [-34, 44, 54], [36, 46, 54]];
  const circ = (fill, extra) => C.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r + extra}" fill="${fill}"/>`).join('');
  return `<g opacity="${Math.min(1, a * 1.6).toFixed(2)}">`
    + [[0.25, 30], [0.55, 18], [0.8, 11]].map(([u, r]) => `<circle cx="${(hx + (cx - hx) * u * 0.62).toFixed(1)}" cy="${(hy - 120 * sc + (cy - hy + 120 * sc) * u * 0.6).toFixed(1)}" r="${(r * sc).toFixed(1)}" fill="#fff" stroke="#111" stroke-width="${(6 * sc).toFixed(1)}"/>`).join('')
    + `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${k.toFixed(3)})">${circ('#111', 7)}${circ('#fff', 0)}<g transform="translate(0 10)">${bubbleIcon(b)}</g></g></g>`;
}
function tagPill(tag, y, inner) {   // konuşan etiketi: "PATRON" / iç seste "PATRONUN İÇİ"
  const T = String(tag).toLocaleUpperCase(LANGR), w = T.length * (VERT ? 19 : 15) + 40, h = VERT ? 48 : 38, fs = VERT ? 28 : 22;
  return `<g transform="translate(${(OW / 2).toFixed(0)} ${y.toFixed(0)})"><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${h / 2}" fill="${inner ? '#cdbbff' : '#ffd84d'}" stroke="#111" stroke-width="4"${inner ? ' stroke-dasharray="8 6"' : ''}/><text y="${(fs * 0.36).toFixed(0)}" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="${fs}" fill="#1a1530">${esc(T)}</text></g>`;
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
  if (m.gezi) return geziFrame(m, P, i / FPS);
  const t = i / FPS; const bgSVG = bgAt(BGL, t, !!m.story);
  const [vx, vy, vw, vh] = camera(m, P, t);
  const sx = OW / vw;
  let chars = '';
  if (m.Y) chars += tvSVG(m.Y, t);
  if (m.story) {
    const sh = P.shotAt(t);
    for (const p of storyLayout(sh, t)) { const h = m.hosts[p.i]; if (!h) continue; const bob = p.walk != null ? -Math.abs(Math.sin(p.walk)) * 14 : 0;
      chars += `<g transform="translate(${p.x.toFixed(1)} ${(p.y + bob).toFixed(1)}) scale(${p.sc})">${K.svg(h.spec, storyState(m, P, sh, p, t), p.dir, { headUrl: h.headData, uid: 'h' + p.i })}</g>`; }
    // iç ses: düşünen kişinin başının üstünde düşünce balonu
    const il = m.timeline.find(x => x.ic && t >= x.t0 - 0.1 && t <= x.t1 + 0.35);
    if (il) { const L = storyLayout(sh, t), p = L.find(q => q.i === sh.speaker) || L.find(q => q.i === sh.focus) || L[0];
      if (p && m.hosts[p.i]) { const [hx, hy] = K.headPos(m.hosts[p.i].spec); chars += thoughtBubble(p.x + hx * p.sc, p.y + hy * p.sc, p.sc, p.x < 960 ? 1 : -1, il.b || '…', Math.min(1, (t - il.t0 + 0.1) / 0.22), t, [vx, vy, vw, vh]); } }
  } else m.hosts.forEach((h, k) => { const p = P.L[k]; chars += `<g transform="translate(${p.x} ${p.y}) scale(${p.sc})">${K.svg(h.spec, stateAt(m, P, k, t), p.dir, { headUrl: h.headData, uid: 'h' + k })}</g>`; });
  let ui = '';
  // altyazı
  const curL = m.story ? m.timeline.find(x => t >= x.t0 - 0.05 && t <= x.t1 + 0.3) : null;
  if (m.captions !== false && m.story && m.capstyle === 'kelime') {   // kelime kelime: ortada tek (kısa ise iki) büyük kelime + konuşan etiketi
    const ws = P.words; let k = -1; for (let j = 0; j < ws.length; j++) if (ws[j].t0 <= t + 0.03) k = j; else break;
    const w = ws[k];
    if (w && t <= w.t1 + 0.3) {
      const show = [w]; const nx = ws[k + 1]; if (nx && w.w.replace(/[^\p{L}]/gu, '').length <= 3 && nx.t0 - w.t1 < 0.25) show.push(nx);
      const size = VERT ? 124 : 88, cy = VERT ? 1330 : 900, pop = Math.min(1, (t - w.t0 + 0.03) / 0.1), sc = 0.78 + 0.22 * pop;
      ui += `<g transform="translate(${OW / 2} ${cy}) scale(${sc.toFixed(3)})"><text xml:space="preserve" x="0" y="0" text-anchor="middle" font-family="Bebas Neue, Poppins" font-size="${size}" letter-spacing="2" stroke="#111" stroke-width="${Math.round(size * 0.12)}" stroke-linejoin="round" paint-order="stroke">${show.map((x, j) => `<tspan fill="${x.e ? '#ffd84d' : '#ffffff'}">${esc(x.w.toLocaleUpperCase(LANGR))}${j < show.length - 1 ? ' ' : ''}</tspan>`).join('')}</text></g>`;
      if (curL && curL.tag) ui += tagPill(curL.tag, cy - size * 0.95, !!curL.ic);
    }
  } else if (m.captions !== false && (m.story || VERT)) {   // hikâye ve dikey: büyük, ortada, 2 satır
    const g = P.groups.find(g => t >= g.t0 - 0.1 && t <= g.t1 + 0.35);
    if (g) { const pop = Math.min(1, (t - g.t0 + 0.1) / 0.12), s = 0.86 + 0.14 * pop, cy = VERT ? 1420 : 960;
      if (curL && curL.tag) ui += tagPill(curL.tag, cy - (VERT ? 150 : 120), !!curL.ic);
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
  if (m.kurgu) return kurguRender(m, work, onProg, t0);
  if (m.film) return filmRender(m, work, onProg, t0);
  if (VERT && m.yorum) { console.log('Dikey videoda video yorumu ekranı yok; yorum parçaları atlandı'); m.yorum = null; }
  if (m.sessiz) await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', String(Math.ceil(m.sec + 1)), '-c:a', 'libmp3lame', '-b:a', '64k', path.join(work, 'ses.mp3')]);   // anlatıcısız kısa film
  else if (Array.isArray(m.audio_clips) && m.audio_clips.length) {   // sahne sahne seslendirme: her parça kendi zamanına yerleştirilir
    const ins = [], flt = [];
    for (const [k, c] of m.audio_clips.entries()) { const fl = path.join(work, `parca-${k}.mp3`); await fetchTo(c.url, fl); ins.push('-i', fl); flt.push(`[${k}:a]aresample=44100,aformat=channel_layouts=mono,adelay=${Math.round(c.t0 * 1000)}:all=1[a${k}]`); }
    const n = m.audio_clips.length;
    await run(FFMPEG, ['-v', 'error', '-y', ...ins, '-filter_complex', flt.join(';') + ';' + m.audio_clips.map((_, k) => `[a${k}]`).join('') + `amix=inputs=${n}:normalize=0:dropout_transition=0,apad=whole_dur=${m.sec.toFixed(2)}[out]`, '-map', '[out]', '-t', m.sec.toFixed(2), '-c:a', 'libmp3lame', '-b:a', '160k', path.join(work, 'ses.mp3')]);
  } else await fetchTo(m.audio_url, path.join(work, 'ses.mp3'));
  if (m.tight) { try { await tightAudio(m, work); } catch (e) { console.error('Tempo sıkılaştırma atlandı:', e.message); } }
  if (m.mek) return mekRender(m, work, onProg, t0);
  if (m.masal) return masalRender(m, work, onProg, t0);
  if (m.haber) return haberRender(m, work, onProg, t0);
  if (m.teknik) return teknikRender(m, work, onProg, t0);
  if (m.yapi) return yapiRender(m, work, onProg, t0);
  for (const [k, h] of (m.hosts || []).entries()) if (h.head_url) {   // gerçek fotoğraf kafa: bir kez indirilip gömülür
    try { const f_ = path.join(work, `kafa-${k}.png`); await fetchTo(h.head_url, f_); h.headData = `kafa-${k}.png`; }   // göreli yol: SVG aynı klasörden okunur
    catch (e) { console.error('Kafa görseli alınamadı:', e.message); }
  }
  LANGR = ['tr', 'en', 'es', 'pt', 'de', 'fr'].includes(m.lang) ? m.lang : 'tr';
  const inner = (m.timeline || []).filter(l => l.ic && l.t1 > l.t0);
  if (inner.length) {   // iç ses: yalnız o aralıklarda hafif yankılı ve ince ses (kafanın içinden konuşuyormuş gibi)
    const E = `min(1,${inner.map(l => `between(t,${(l.t0 - 0.05).toFixed(2)},${(l.t1 + 0.25).toFixed(2)})`).join('+')})`, out = path.join(work, 'ses-ic.mp3');
    try { await run(FFMPEG, ['-v', 'error', '-y', '-i', path.join(work, 'ses.mp3'), '-filter_complex', `[0:a]asplit=2[a][b];[a]volume='1-${E}':eval=frame[d];[b]highpass=f=180,aecho=0.8:0.55:45|95:0.35|0.22,volume='${E}':eval=frame[w];[d][w]amix=inputs=2:normalize=0[o]`, '-map', '[o]', '-c:a', 'libmp3lame', '-b:a', '160k', out]);
      fs.renameSync(out, path.join(work, 'ses.mp3')); } catch (e) { console.error('İç ses efekti uygulanamadı:', e.message); }
  }
  if (m.yorum && Array.isArray(m.yorum.segs) && m.yorum.segs.length) await applyYorum(m, work);
  if (m.motion) for (const [k, sc] of m.motion.scenes.entries()) if (sc.image_url) {   // sahne görselleri: indirilip 1080 genişliğe küçültülür, göreli yolla gömülür
    try { const src = path.join(work, `gorsel-kaynak-${k}`), jpg = path.join(work, `gorsel-${k}.jpg`); await fetchTo(sc.image_url, src);
      const TI = tarzFor(m.motion.tarz).img;   // tarza göre fotoğraf dönüşümü (çizgi çizim, duotone, halftone…)
      try { await run(FFMPEG, ['-v', 'error', '-y', '-i', src, '-vf', 'scale=1080:1080:force_original_aspect_ratio=increase' + (TI ? ',' + TI + ',format=yuvj420p' : ''), '-frames:v', '1', '-q:v', '3', jpg]); }
      catch (e) { if (!TI) throw e; console.error('Tarz görsel dönüşümü olmadı, düz görsel:', e.message); await run(FFMPEG, ['-v', 'error', '-y', '-i', src, '-vf', 'scale=1080:1080:force_original_aspect_ratio=increase', '-frames:v', '1', '-q:v', '3', jpg]); }
      sc.image_file = path.basename(jpg); }
    catch (e) { console.error('Sahne görseli alınamadı:', k, e.message); }
  }
  if (m.motion && tarzFor(m.motion.tarz).kolaj) await kolajCutouts(m, work);
  if (m.motion && m.motion.yonetmen !== false) {   // YÖNETMEN: ses — sahne girişlerine kodla üretilmiş efektler (ek maliyet yok)
    const S = m.motion.scenes, LIST = ['liste', 'adimlar', 'kartlar', 'ikonlar', 'secici', 'dosyalar', 'karsilastir', 'profil'], NUM = ['sayi', 'grafik', 'cubuk', 'zaman', 'takvim', 'yuzde', 'sayac'];
    const cues = S.map((sc, k) => { let tip = sc.ses || (k === 0 ? 'darbe' : NUM.includes(sc.type) ? 'tik' : LIST.includes(sc.type) ? 'pop' : k % 2 ? 'whoosh' : 'yok');
      if (!sc.ses && S[k + 1] && ['cta', 'paket'].includes(S[k + 1].type)) tip = 'yukselen'; return { t: tip === 'yukselen' && S[k + 1] ? +S[k + 1].t0 - 1.5 : +sc.t0 + (tip === 'whoosh' ? -0.2 : 0.06), tip }; });
    await sesTasarimi(work, cues, m.sec);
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
  if (m.gezi) await geziFetch(m, work, run, fetchTo, FFMPEG); else await lipsync(m, work, (d, n) => onProg(d, n * 6));
  const P = prepare(m);
  const N = Math.ceil(m.sec * FPS);
  console.log(`Kareler: ${N} (${m.sec.toFixed(1)} sn), ${OW}x${OH}, ${(m.hosts || []).length} karakter${m.story ? ', ' + m.story.shots.length + ' çekim (hikâye)' : ''}, dudak senkronu ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
  const video = path.join(work, 'kukla.mp4');
  // görsel tarz: doku (kâğıt, tebeşir…) çarp/ekran karışımıyla bindirilir, ardından film efekti (gren, titreme, siyah-beyaz…)
  const TZ = tarzFor(m.motion ? m.motion.tarz : m.tarz), tzOn = TZ.id !== 'varsayilan' && (m.motion || (TZ.meta && TZ.meta.kukla));
  const vIn = [], chain = []; let vMap = '0:v';
  if (tzOn) {
    let cur = '[0:v]';
    if (TZ.doku && dokuSVG(TZ.doku, OW, OH)) {
      try { const ds = path.join(work, 'doku.svg'), dp = path.join(work, 'doku.png'); fs.writeFileSync(ds, dokuSVG(TZ.doku, OW, OH)); fs.writeFileSync(dp, await run('rsvg-convert', ['-f', 'png', ds]));
        vIn.push('-loop', '1', '-i', dp); chain.push(`${cur}format=gbrp[tza];[2:v]scale=${OW}:${OH},format=gbrp[tzb];[tza][tzb]blend=all_mode=${TZ.dokuMode || 'multiply'}:all_opacity=${TZ.dokuOp || 0.5}:shortest=1[tzc]`); cur = '[tzc]'; }
      catch (e) { console.error('Doku üretilemedi:', e.message); }
    }
    const post = m.motion ? TZ.post : (TZ.kuklaPost || TZ.post);
    if (post) { chain.push(`${cur}${post}[tzd]`); cur = '[tzd]'; }
    if (chain.length) { chain.push(`${cur}format=yuv420p[tzv]`); vMap = '[tzv]'; console.log('Görsel tarz:', TZ.id); }
  }
  { const BT = bitisFiltre(m.bitis);   // sinematik bitiş (renk, kenar kararması, gren)
    if (BT) { if (chain.length) chain[chain.length - 1] = chain[chain.length - 1].replace('format=yuv420p[tzv]', `${BT},format=yuv420p[tzv]`); else { chain.push(`[0:v]${BT},format=yuv420p[tzv]`); vMap = '[tzv]'; } } }
  const ff = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-i', path.join(work, 'ses.mp3'), ...vIn,
    ...(chain.length ? ['-filter_complex', chain.join(';')] : []), '-map', vMap, '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-tune', 'animation', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', video], { stdio: ['pipe', 'inherit', 'inherit'] });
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
  const best = m.gezi ? Math.min(2.2, m.sec / 3) : m.motion ? ((m.motion.scenes[1] || m.motion.scenes[0]).t0 + 1.0) : m.story ? ((P.shots.find(s => s.shot === 'yakin' && s.t0 > 1) || P.shots[Math.min(1, P.shots.length - 1)]).t0 + 0.8) : (P.shots.find(s => s.kind === 'close') || { t: Math.min(3, m.sec / 2) }).t + 1.2;
  await run(FFMPEG, ['-v', 'error', '-y', '-ss', Math.min(m.sec - 0.5, best).toFixed(2), '-i', video, '-frames:v', '1', '-q:v', '3', cover]);
  const sheet = m.motion && m.uploads && m.uploads.kontrol ? await denetimSayfasi(video, work, m.motion.scenes.map((sc, k, a) => { const t1 = a[k + 1] ? +a[k + 1].t0 : m.sec - .5; return Math.min(t1 - .1, +sc.t0 + Math.min(1.8, (t1 - sc.t0) * .6)); })) : null;
  console.log(`Bitti: ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
  return { video, cover, sheet };
}

/* ---------------- YÖNETMEN sesi: whoosh, pop, darbe, tik, yükselen — ffmpeg ile sentezlenir, seslendirmenin altına karışır ---------------- */
const SFX = {
  whoosh: ['anoisesrc=d=0.6:c=pink:a=0.6:r=44100,highpass=f=300,lowpass=f=5000,afade=t=in:d=0.32,afade=t=out:st=0.32:d=0.28', 0.22],
  pop: ["aevalsrc='sin(2*PI*(500*t+2600*t*t))*exp(-40*t)':d=0.14:s=44100", 0.32],
  darbe: ["aevalsrc='(sin(2*PI*52*t)*0.9+sin(2*PI*104*t)*0.3)*exp(-4.2*t)':d=0.9:s=44100", 0.55],
  tik: ["aevalsrc='sin(2*PI*2400*t)*exp(-120*t)':d=0.05:s=44100", 0.2],
  yukselen: ["aevalsrc='(sin(2*PI*(160*t+170*t*t))*0.6+0.25*sin(2*PI*(320*t+340*t*t)))*(t/1.5)':d=1.5:s=44100", 0.16],
};
async function sesTasarimi(work, cues, sec) {
  const list = cues.filter(c => SFX[c.tip] && c.t >= 0 && c.t < sec - 0.2).slice(0, 80); if (!list.length) return;
  try {
    const ins = ['-i', path.join(work, 'ses.mp3')], flt = [`[0:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${sec.toFixed(2)}[v]`];
    list.forEach((c, k) => { const [src, vol] = SFX[c.tip]; ins.push('-f', 'lavfi', '-i', src); flt.push(`[${k + 1}:a]aformat=channel_layouts=stereo,volume=${vol},adelay=${Math.round(c.t * 1000)}:all=1[e${k}]`); });
    const out = path.join(work, 'ses-yonetmen.mp3');
    await run(FFMPEG, ['-v', 'error', '-y', ...ins, '-filter_complex', flt.join(';') + ';[v]' + list.map((_, k) => `[e${k}]`).join('') + `amix=inputs=${list.length + 1}:normalize=0:duration=first,alimiter=limit=0.95[o]`, '-map', '[o]', '-t', sec.toFixed(2), '-c:a', 'libmp3lame', '-b:a', '192k', out]);
    fs.renameSync(out, path.join(work, 'ses.mp3')); console.log(`Yönetmen sesi: ${list.length} efekt`);
  } catch (e) { console.error('Ses tasarımı atlandı:', e.message); }
}

/* ---------------- DENETİM SAYFASI: verilen anlardan numaralı kareler ızgarası (video bittikten sonra Claude'a gösterilir) ---------------- */
async function denetimSayfasi(video, work, times) {
  try {
    const list = times.filter(x => isFinite(x) && x >= 0).slice(0, 16); if (!list.length) return null;
    const cols = 4, tw = VERT ? 270 : 480, th = VERT ? 480 : 270, tiles = [];
    for (const [k, tt] of list.entries()) { const fl = path.join(work, `denetim-${k}.jpg`);
      await run(FFMPEG, ['-v', 'error', '-y', '-ss', tt.toFixed(2), '-i', video, '-frames:v', '1', '-vf', `scale=${tw}:${th},drawbox=x=0:y=0:w=58:h=46:color=black@0.75:t=fill,drawtext=fontfile=${path.join(HERE, 'fonts', 'Anton-Regular.ttf')}:text=${k + 1}:x=10:y=4:fontsize=36:fontcolor=yellow`, '-q:v', '4', fl]); tiles.push(fl); }
    while (tiles.length % cols) tiles.push(null);
    const sheet = path.join(work, 'denetim.jpg');
    const ins = tiles.flatMap(x => x ? ['-i', x] : ['-f', 'lavfi', '-i', `color=c=black:s=${tw}x${th}:d=1`]);
    const lay = tiles.map((_, k) => `${(k % cols) * tw}_${Math.floor(k / cols) * th}`).join('|');
    await run(FFMPEG, ['-v', 'error', '-y', ...ins, '-filter_complex', `xstack=inputs=${tiles.length}:layout=${lay}`, '-frames:v', '1', '-q:v', '4', sheet]);
    return sheet;
  } catch (e) { console.error('Denetim sayfası yapılamadı:', e.message); return null; }
}

/* ---------------- SİNEMATİK BİTİŞ: tüm videolara son renk/doku katmanı (kanal ayarı: yok | hafif | sinematik) ---------------- */
export function bitisFiltre(tip) {
  if (tip === 'yok') return '';
  if (tip === 'sinematik') return 'curves=preset=increase_contrast,colorbalance=rs=0.03:gs=0.0:bs=-0.03:rh=0.04:bh=-0.03,vignette=angle=PI/5,noise=alls=4:allf=t';
  return 'eq=contrast=1.03:saturation=1.05,vignette=angle=PI/7,noise=alls=2:allf=t';   // hafif (varsayılan)
}

/* ---------------- KURGU: kendi çekimler → seçilen parçalar, 30 ms ses yumuşatma, renk, 2 kelimelik altyazı ---------------- */
const assT = x => { const h = Math.floor(x / 3600), mm = Math.floor(x % 3600 / 60), ss = (x % 60).toFixed(2).padStart(5, '0'); return `${h}:${String(mm).padStart(2, '0')}:${ss}`; };
async function kurguRender(m, work, onProg, t0) {
  const K = m.kurgu, P = K.parcalar || []; if (!P.length) throw new Error('Kurgu parçası yok');
  const fps = 30, W0 = OW, H0 = OH;
  // klipleri bir kez indir
  const local = {}; for (const id of [...new Set(P.map(p => p.klip))]) { const f = path.join(work, `klip-${id}.mp4`); await fetchTo(K.clips[id], f); local[id] = f; }
  const fill = K.sigdir === 'kirp'
    ? `scale=${W0}:${H0}:force_original_aspect_ratio=increase,crop=${W0}:${H0}`
    : `split[a][b];[a]scale=${W0}:${H0}:force_original_aspect_ratio=increase,crop=${W0}:${H0},boxblur=24:2,eq=brightness=-0.08[bg];[b]scale=${W0}:${H0}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2`;
  const grade = K.renk === false ? '' : ',eq=contrast=1.05:saturation=1.12:brightness=0.01,unsharp=5:5:0.4';
  const segs = []; let cum = 0; const words = [];
  for (const [k, p] of P.entries()) {
    const d = Math.max(0.2, p.e - p.s), out = path.join(work, `parca-${String(k).padStart(3, '0')}.mp4`);
    await run(FFMPEG, ['-v', 'error', '-y', '-ss', p.s.toFixed(3), '-t', d.toFixed(3), '-i', local[p.klip],
      '-filter_complex', `[0:v]${fill}${grade},fps=${fps},setsar=1,format=yuv420p[v];[0:a]aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.03,afade=t=out:st=${Math.max(0, d - 0.03).toFixed(3)}:d=0.03,apad=whole_dur=${d.toFixed(3)}[a]`,
      '-map', '[v]', '-map', '[a]', '-t', d.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-c:a', 'aac', '-b:a', '192k', out]);
    for (const w of p.w || []) { const a = cum + Math.max(0, w[1] - p.s), b = cum + Math.min(d, w[2] - p.s); if (b > a) words.push([w[0], a, b]); }
    segs.push(out); cum += d; onProg(k + 1, P.length + 2); console.log(`  parça ${k + 1}/${P.length} (${d.toFixed(1)} sn)`);
  }
  fs.writeFileSync(path.join(work, 'liste.txt'), segs.map(f => `file '${f}'`).join('\n'));
  const joined = path.join(work, 'birlesik.mp4');
  await run(FFMPEG, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(work, 'liste.txt'), '-c', 'copy', joined]);
  // altyazı: 2 kelimelik büyük harf parçalar, vurgu kelimeleri sarı
  const norm = x => String(x).toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '');
  const V = (K.vurgu || []).map(norm).filter(Boolean);
  const up = x => String(x).toLocaleUpperCase('tr').replace(/[{}\\]/g, '');
  const fsz = VERT ? 104 : 80, my = VERT ? Math.round(H0 * 0.30) : Math.round(H0 * 0.12);
  let ass = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W0}\nPlayResY: ${H0}\nWrapStyle: 2\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: A,Anton,${fsz},&H00FFFFFF,&H00FFFFFF,&H00101010,&H64000000,0,0,0,0,100,100,1,0,1,7,2,2,60,60,${my},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  if (m.captions !== false) for (let i = 0; i < words.length; i += 2) {
    const g = words.slice(i, i + 2), a = g[0][1], b = Math.max(g[g.length - 1][2], a + 0.25), nx = words[i + 2] ? words[i + 2][1] : b + 0.4;
    const txt = g.map(w => V.some(v => norm(w[0]).startsWith(v)) ? `{\\c&H3CD2FF&}${up(w[0])}{\\c&HFFFFFF&}` : up(w[0])).join(' ');
    ass += `Dialogue: 0,${assT(a)},${assT(Math.min(nx, b + 0.35))},A,,0,0,0,,{\\fscx92\\fscy92\\t(0,90,\\fscx100\\fscy100)}${txt}\n`;
  }
  fs.writeFileSync(path.join(work, 'altyazi.ass'), ass);
  const video = path.join(work, 'kukla.mp4');
  await run(FFMPEG, ['-v', 'error', '-y', '-i', joined, '-vf', `ass=${path.join(work, 'altyazi.ass')}:fontsdir=${path.join(HERE, 'fonts')}`, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', video]);
  onProg(P.length + 1, P.length + 2);
  // kapak: ilk saniyelerden kare + başlık
  const cover = path.join(work, 'kapak.jpg'), kare = path.join(work, 'kapak-kare.jpg');
  await run(FFMPEG, ['-v', 'error', '-y', '-ss', Math.min(cum - 0.2, Math.max(0.5, cum * 0.15)).toFixed(2), '-i', joined, '-frames:v', '1', '-q:v', '2', kare]);
  try {
    const words2 = up(K.baslik || '').split(/\s+/).filter(Boolean); const wrap = mc => { const L = []; for (const w of words2) { const l = L[L.length - 1]; if (l && (l + ' ' + w).length <= mc) L[L.length - 1] = l + ' ' + w; else L.push(w); } return L; }; let mc = VERT ? 12 : 20, L = wrap(mc); while (L.length > (VERT ? 4 : 3) && mc < 40) L = wrap(++mc);
    const fz = Math.round(Math.min(VERT ? 140 : 130, W0 * .9 / (Math.max(1, ...L.map(x => x.length)) * .46))), y0 = VERT ? H0 * .1 : H0 * .14;
    const esc = x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W0}" height="${H0}"><image width="${W0}" height="${H0}" preserveAspectRatio="xMidYMid slice" xlink:href="data:image/jpeg;base64,${fs.readFileSync(kare).toString('base64')}"/><rect width="${W0}" height="${y0 + (L.length + .6) * fz}" fill="#000" opacity=".3"/>${L.slice(0, 4).map((l, k) => `<text x="${W0 / 2}" y="${y0 + (k + 1) * fz * 1.02}" text-anchor="middle" font-family="Anton, 'Bebas Neue'" font-size="${fz}" fill="${k === L.length - 1 ? '#ffd23c' : '#fff'}" stroke="#111" stroke-width="${Math.round(fz * .14)}" stroke-linejoin="round" paint-order="stroke">${esc(l)}</text>`).join('')}</svg>`;
    fs.writeFileSync(path.join(work, 'kapak.svg'), svg); fs.writeFileSync(path.join(work, 'kapak.png'), await run('rsvg-convert', ['-f', 'png', path.join(work, 'kapak.svg')]));
    await run(FFMPEG, ['-v', 'error', '-y', '-i', path.join(work, 'kapak.png'), '-q:v', '3', cover]);
  } catch (e) { console.error('Kapak yazısı eklenemedi:', e.message); fs.copyFileSync(kare, cover); }
  console.log(`Kurgu bitti: ${P.length} parça, ${cum.toFixed(1)} sn, ${((Date.now() - t0) / 1000).toFixed(0)} sn sürdü`);
  return { video, cover };
}

// seslendirme + konuşurken kısılan müzik + plan efektleri (teknik atölye ve büyük yapılar)
async function atolyeSes(m, work, man, M, T, sesHaz) {
  const ses = path.join(work, 'ses-son.wav'), sesli = !m.sessiz; let yatak = null; { const h = await sesHaz; if (h instanceof Error) console.error(h.message); else try { const S = T.sesOlaylari(man, M.muzik); if (M.muzik_acik === false) S.muzik = []; const j = path.join(work, 'atolye-ses.json'); yatak = path.join(work, 'yatak.wav'); fs.writeFileSync(j, JSON.stringify({ sure: m.sec, planlar: [], ...S })); console.log(String(await run('python3', [path.join(HERE, '..', 'film', 'ses.py'), j, yatak])).trim()); } catch (e) { yatak = null; console.error('Müzik yapılamadı, müziksiz devam:', e.message); } }
  const vo = `[0:a]aresample=48000,aformat=channel_layouts=stereo,${sesli ? 'loudnorm=I=-16:TP=-1.5:LRA=9,aresample=48000,' : ''}apad=whole_dur=${m.sec.toFixed(2)}`;
  await run(FFMPEG, ['-v', 'error', '-y', '-i', path.join(work, 'ses.mp3'), ...(yatak ? ['-i', yatak] : []), '-filter_complex', yatak ? `${vo},asplit=2[v][s];[1:a]aresample=48000,aformat=channel_layouts=stereo,${sesli ? 'volume=.42' : 'loudnorm=I=-15:TP=-1.5:LRA=9,aresample=48000'}[y];[y][s]sidechaincompress=threshold=0.02:ratio=5:attack=30:release=450[k];[v][k]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.89:level=0[o]` : `${vo},alimiter=limit=0.89:level=0[o]`, '-map', '[o]', '-t', m.sec.toFixed(2), '-ar', '48000', ses]);
  return ses;
}
/* ---------------- BÜYÜK YAPILAR: Claude'un yazdığı 3D sahne kapalı kutuda çizilir; ses, müzik ve altyazı burada eklenir (render/yapi) ---------------- */
async function yapiRender(m, work, onProg, t0) {
  const F = await import('../film/ciz.mjs'), T = await import('../yapi/ciz.mjs'), M = m.yapi; F.hazirla({ docker: false }); T.hazirla(); const sesHaz = F.sesHazirla().catch(e => e);
  const zt = M.scenes.map(s => +s.t0 || 0); zt[0] = 0; const kel = (m.timeline || []).flatMap(l => l.w || []), son = Math.max(0, ...kel.map(w => +w[2])) || m.sec; m.sec = +(son + 1.5).toFixed(2);
  const is = path.join(work, 'yapi-is'); T.klasorKur(is, M.dosyalar || {}); const B = await T.bilgiAl(is); if (B.planlar.length !== zt.length) throw new Error(`Plan sayısı uyuşmuyor (${B.planlar.length} / ${zt.length})`);
  const man = { sure: m.sec, zaman: zt, altyazi: m.captions === false ? [] : T.altyaziYap(kel), kanal: M.kanal || '', kapak: M.kapak || (B.bilgi || {}).kapak || '' }, zaman = zt.map((a, i) => ({ t0: a, t1: i + 1 < zt.length ? zt[i + 1] : m.sec }));
  const ses = await atolyeSes(m, work, { ...man, planlar: M.scenes.map((s, i) => ({ t0: zt[i], ses: (s.ses || []).filter(e => T.EFEKT.includes(e.tur)) })) }, M, T, sesHaz);
  const sessiz = path.join(work, 'yapi-sessiz.mp4'), video = path.join(work, 'kukla.mp4'), cover = path.join(work, 'kapak.jpg'); await T.videoCiz(is, man, work, sessiz, { onProg });
  await run(FFMPEG, ['-v', 'error', '-y', '-i', sessiz, '-i', ses, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '12M', '-bufsize', '24M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', video]);
  try { fs.writeFileSync(cover, await T.kapakAl(is)); } catch (e) { console.error('Kapak:', e.message); await run(FFMPEG, ['-v', 'error', '-y', '-ss', '1.2', '-i', video, '-frames:v', '1', '-q:v', '3', cover]); }
  const sheet = await denetimSayfasi(video, work, zaman.map(z => z.t0 + (z.t1 - z.t0) * .8)).catch(() => null); console.log(`Büyük yapılar bitti: ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
  return { video, cover, sheet };
}

/* ---------------- TEKNİK ATÖLYE: metal görünümlü 3D parçalar, gerçek gerilme hesabı, başlık + altyazı (render/teknik) ---------------- */
async function teknikRender(m, work, onProg, t0) {
  const F = await import('../film/ciz.mjs'), T = await import('../teknik/ciz.mjs'), { dogrula } = (await import('../teknik/dogrula.cjs')).default, M = m.teknik; F.hazirla({ docker: false }); T.hazirla(); const sesHaz = F.sesHazirla().catch(e => e);
  const zt = M.scenes.map(s => +s.t0 || 0); zt[0] = 0; const kel = (m.timeline || []).flatMap(l => l.w || []), son = Math.max(0, ...kel.map(w => +w[2])) || m.sec; m.sec = +(son + 1.3).toFixed(2);
  const D = dogrula(M); if (D.scenes.length !== M.scenes.length) throw new Error('Plan sayısı uyuşmuyor'); const zaman = zt.map((a, i) => ({ t0: a, t1: i + 1 < zt.length ? zt[i + 1] : m.sec })), man = await T.manifest(D, { zaman, sure: m.sec, altyazi: m.captions === false ? [] : T.altyaziYap(kel), kanal: M.kanal || '', vurgu: M.vurgu || '' });
  const ses = await atolyeSes(m, work, man, M, T, sesHaz);
  const sessiz = path.join(work, 'teknik-sessiz.mp4'), video = path.join(work, 'kukla.mp4'), cover = path.join(work, 'kapak.jpg'); await T.videoCiz(man, work, sessiz, { onProg });
  await run(FFMPEG, ['-v', 'error', '-y', '-i', sessiz, '-i', ses, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-maxrate', '12M', '-bufsize', '24M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', video]);
  try { const p = man.planlar[0], [b] = await T.kareler({ ...man, altyazi: [], planlar: [{ ...p, t0: 0, ust: M.kapak || p.ust }], sure: zaman[0].t1 }, [zaman[0].t1 * .6]); fs.writeFileSync(cover, b); } catch (e) { console.error('Kapak:', e.message); await run(FFMPEG, ['-v', 'error', '-y', '-ss', '1.2', '-i', video, '-frames:v', '1', '-q:v', '3', cover]); }
  const sheet = await denetimSayfasi(video, work, zaman.map(z => z.t0 + (z.t1 - z.t0) * .8)).catch(() => null); console.log(`Teknik atölye bitti: ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
  return { video, cover, sheet };
}

/* ---------------- HABER: tam ekran çekim/fotoğraf + sesle eşleşen bilgi grafikleri (render/haber), ücretsiz haber müziği ---------------- */
async function haberRender(m, work, onProg, t0) {
  const F = await import('../film/ciz.mjs'), HB = await import('../haber/haber.mjs'), M = m.haber, sc = M.scenes; F.hazirla({ docker: false }); const sesHaz = F.sesHazirla().catch(e => e);
  sc.sort((a, b) => a.t0 - b.t0); sc[0].t0 = 0; const son = Math.max(0, ...(m.timeline || []).flatMap(l => (l.w || []).map(w => +w[2]))) || m.sec; m.kapanis_t = +(son + .55).toFixed(2); m.sec = +(m.kapanis_t + 3.4).toFixed(2);
  if (M.logo_url) try { const f = path.join(work, 'logo-kaynak'); await fetchTo(M.logo_url, f); M.logo = f; } catch (e) { console.error('Logo alınamadı:', e.message); }
  const kl = {}; for (const id of new Set(sc.map(s => s.klip).filter(Boolean))) try { kl[id] = path.join(work, `klip-${id}`); await fetchTo(M.klipler[id], kl[id]); } catch (e) { delete kl[id]; console.error('Klip alınamadı:', id, e.message); }
  for (const [i, s] of sc.entries()) {
    const t1 = i + 1 < sc.length ? sc[i + 1].t0 : m.kapanis_t, d = t1 - s.t0 + .6;
    if (s.image_url) try { const a = path.join(work, `foto-ham-${i}`), b = path.join(work, `foto-${i}.jpg`); await fetchTo(s.image_url, a); await run(FFMPEG, ['-v', 'error', '-y', '-i', a, '-vf', 'scale=2400:2400:force_original_aspect_ratio=decrease', '-frames:v', '1', '-q:v', '2', b]); s.foto = b; } catch (e) { console.error('Fotoğraf alınamadı:', i + 1, e.message); }
    if (s.klip && kl[s.klip]) try {
      const D = +(M.sureler || {})[s.klip] || 0; let ss = Math.max(0, +s.kbas || 0); if (D && !s.ana && ss + d > D) ss = Math.max(0, D - d); const al = D ? Math.max(.4, Math.min(d, D - ss)) : d, slow = !s.ana && al < d ? d / al : 1, dir = path.join(work, `g${i}`); fs.mkdirSync(dir, { recursive: true });
      const sig = M.sigdir === 'bulanik' ? `split[a][b];[a]scale=${OW}:${OH}:force_original_aspect_ratio=increase,crop=${OW}:${OH},boxblur=28:2,eq=brightness=-0.12[bg];[b]scale=${OW}:${OH}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)*.36` : `scale=${OW}:${OH}:force_original_aspect_ratio=increase,crop=${OW}:${OH}`;
      await run(FFMPEG, ['-v', 'error', '-y', '-ss', ss.toFixed(3), '-t', al.toFixed(3), '-i', kl[s.klip], '-an', '-filter_complex', `[0:v]${slow > 1.02 ? `setpts=${slow.toFixed(3)}*PTS,` : ''}fps=${FPS},${sig},eq=saturation=1.05:contrast=1.03[v]`, '-map', '[v]', '-q:v', '3', path.join(dir, '%05d.jpg')]); s.dir = dir; s.n = fs.readdirSync(dir).length;
    } catch (e) { console.error('Klip parçası çıkarılamadı:', i + 1, e.message); }
  }
  HB.kurgula(m);
  // müzik ve efekt yatağı; konuşurken kısılır
  const ses = path.join(work, 'ses-son.wav'), sesli = !m.sessiz; let yatak = null; { const h = await sesHaz; if (h instanceof Error) console.error(h.message); else try { const j = path.join(work, 'haber-ses.json'); yatak = path.join(work, 'yatak.wav'); fs.writeFileSync(j, JSON.stringify({ sure: m.sec, planlar: [], ...HB.sesOlaylari(m) })); console.log(String(await run('python3', [path.join(HERE, '..', 'film', 'ses.py'), j, yatak])).trim()); } catch (e) { yatak = null; console.error('Müzik yapılamadı, müziksiz devam:', e.message); } }
  const vo = `[0:a]aresample=48000,aformat=channel_layouts=stereo,${sesli ? 'loudnorm=I=-16:TP=-1.5:LRA=9,aresample=48000,' : ''}apad=whole_dur=${m.sec.toFixed(2)}`;
  await run(FFMPEG, ['-v', 'error', '-y', '-i', path.join(work, 'ses.mp3'), ...(yatak ? ['-i', yatak] : []), '-filter_complex', yatak ? `${vo},asplit=2[v][s];[1:a]aresample=48000,aformat=channel_layouts=stereo,volume=${sesli ? .42 : .9}[y];[y][s]sidechaincompress=threshold=0.02:ratio=5:attack=30:release=450[k];[v][k]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.89:level=0[o]` : `${vo},alimiter=limit=0.89:level=0[o]`, '-map', '[o]', '-t', m.sec.toFixed(2), '-ar', '48000', ses]);
  const video = path.join(work, 'kukla.mp4'), cover = path.join(work, 'kapak.jpg'); console.log(`Haber: ${sc.length} sahne, ${m.sec.toFixed(1)} sn, hazırlık ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
  await HB.videoCiz(m, work, { onProg, dosya: video, ses, bitis: m.bitis ? bitisFiltre(m.bitis) : '' });
  try { await run(process.execPath, [path.join(HERE, '..', 'haber', 'haber.mjs'), 'kapak', path.join(work, 'haber-is.json'), cover]); } catch (e) { console.error('Kapak:', e.message); await run(FFMPEG, ['-v', 'error', '-y', '-ss', '1.2', '-i', video, '-frames:v', '1', '-q:v', '3', cover]); }
  const sheet = await denetimSayfasi(video, work, sc.map((s, i) => { const t1 = i + 1 < sc.length ? sc[i + 1].t0 : m.kapanis_t; return s.t0 + (t1 - s.t0) * .8; }));
  console.log(`Haber bitti: ${((Date.now() - t0) / 1000).toFixed(0)} sn`); return { video, cover, sheet };
}

/* ---------------- FİLM: Claude'un yazdığı canvas filmi (render/film) — kod kapalı kutuda çalışır, burada yalnız kareler kodlanır ---------------- */
async function filmRender(m, work, onProg, t0) {
  const F = await import('../film/ciz.mjs'); F.hazirla(); const is = path.join(work, 'film'); fs.mkdirSync(is, { recursive: true }); F.klasorKur(is, m.film.dosyalar || {});
  const video = path.join(work, 'kukla.mp4'), cover = path.join(work, 'kapak.jpg'), B = await F.filmCiz(is, work, video, { onProg });
  try { fs.writeFileSync(cover, (await F.kutu(is, ['kapak'])).out); } catch (e) { console.error('Kapak:', e.message); await run(FFMPEG, ['-v', 'error', '-y', '-ss', (B.sure * .3).toFixed(2), '-i', video, '-frames:v', '1', '-q:v', '3', cover]); }
  const sheet = await denetimSayfasi(video, work, B.planlar.map((p, k, a) => p.t0 + ((a[k + 1] ? a[k + 1].t0 : B.sure) - p.t0) * .6));
  console.log(`Film bitti: ${((Date.now() - t0) / 1000).toFixed(0)} sn`); return { video, cover, sheet };
}

/* ---------------- MASAL (kıssa): Claude'un tasarladığı SVG karakter/mekân + sahne planı (masal.mjs), fon müziği ---------------- */
async function masalRender(m, work, onProg, t0) {
  const { masalPrepare, masalFrame, coverSVG } = await import('./masal.mjs');
  const M = m.masal, sc = M.scenes || [];
  // sahne planı + seslendirme zamanı
  M.sahneler = (M.sahneler || []).map((s, k) => ({ ...s, t0: sc[k] ? +sc[k].t0 : 0 }));
  // altyazı kelimeleri: en çok 3 kelimelik gruplar; noktalamada ve sahne değişiminde yeni grup; vurgu kelimeleri sarı
  const norm = w => String(w).toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '');
  const kel = []; let g = 0;
  (m.timeline || []).forEach((l, k) => { const V = ((M.vurgu || [])[k] || []).map(norm); (l.w || []).forEach((w, j) => {
    const last = kel[kel.length - 1]; if (j === 0 || !last || kel.filter(x => x.g === g).length >= 3 || /[,.:;?!…]["'”»]?$/.test(last.w)) g++;
    kel.push({ w: String(w[0]).replace(/["“”«»]/g, ''), s: +w[1], e: +w[2], g, v: V.length && V.some(v => v && norm(w[0]).startsWith(v)) ? 1 : 0, ...(w[3] !== undefined ? { k: w[3] || '' } : {}) }); }); });
  M.kelimeler = kel; M.altyazi = m.captions !== false;
  const lastEnd = kel.length ? Math.max(...kel.map(x => x.e)) : m.sec - (M.anlatimsiz ? 1.1 : 3);
  M.kapanis_t = +(lastEnd + 0.9).toFixed(2);
  m.sec = Math.max(m.sec, M.kapanis_t + 3);
  // ses efektleri (kükreme, alkış, rüzgâr…): sahne başlarına, anlatımın altına
  const fx = (Array.isArray(m.sfx) ? m.sfx : []).filter(x => x && x.url).slice(0, 12);
  if (fx.length) {
    try {
      const ins = ['-i', path.join(work, 'ses.mp3')], flt = ['[0:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=' + m.sec.toFixed(2) + '[v]'];
      for (const [k, x] of fx.entries()) { const fl = path.join(work, `efekt-${k}.mp3`); await fetchTo(x.url, fl); ins.push('-i', fl);
        const t = (M.scenes[x.sahne] ? +M.scenes[x.sahne].t0 : +x.t || 0) + (+x.gecikme || .15);
        flt.push(`[${k + 1}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${Math.max(.1, Math.min(1, +x.vol || .5)).toFixed(2)},afade=t=out:st=${Math.max(.2, (+x.sure || 2) - .4).toFixed(2)}:d=.4,adelay=${Math.round(Math.max(0, t) * 1000)}:all=1[e${k}]`); }
      const out = path.join(work, 'ses-efekt.mp3');
      await run(FFMPEG, ['-v', 'error', '-y', ...ins, '-filter_complex', flt.join(';') + ';[v]' + fx.map((_, k) => `[e${k}]`).join('') + `amix=inputs=${fx.length + 1}:normalize=0:duration=first[o]`, '-map', '[o]', '-t', m.sec.toFixed(2), '-c:a', 'libmp3lame', '-b:a', '192k', out]);
      fs.renameSync(out, path.join(work, 'ses.mp3')); console.log(`Ses efekti: ${fx.length}`);
    } catch (e) { console.error('Ses efektleri eklenemedi:', e.message); }
  }
  // fon müziği: konuşma sırasında kısılır (sidechain), sonda yükselir ve söner
  if (m.music && m.music.url) {
    try {
      const mf = path.join(work, 'muzik.mp3'); await fetchTo(m.music.url, mf); const out = path.join(work, 'ses-muzik.mp3');
      await run(FFMPEG, ['-v', 'error', '-y', '-i', path.join(work, 'ses.mp3'), '-stream_loop', '-1', '-i', mf, '-filter_complex',
        `[0:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${m.sec.toFixed(2)},asplit=2[v][sc];[1:a]aresample=44100,aformat=channel_layouts=stereo,atrim=0:${m.sec.toFixed(2)},volume=${M.anlatimsiz ? '1.0' : '0.32'},afade=t=in:d=1.2,afade=t=out:st=${(m.sec - 2).toFixed(2)}:d=2[mu];[mu][sc]sidechaincompress=threshold=0.03:ratio=9:attack=40:release=600[md];[v][md]amix=inputs=2:normalize=0:duration=first[o]`,
        '-map', '[o]', '-t', m.sec.toFixed(2), '-c:a', 'libmp3lame', '-b:a', '192k', out]);
      fs.renameSync(out, path.join(work, 'ses.mp3')); console.log('Fon müziği eklendi');
    } catch (e) { console.error('Fon müziği eklenemedi:', e.message); }
  } else {   // kapanış kartı için sesi uzat
    const out = path.join(work, 'ses-uzat.mp3');
    try { await run(FFMPEG, ['-v', 'error', '-y', '-i', path.join(work, 'ses.mp3'), '-af', `apad=whole_dur=${m.sec.toFixed(2)}`, '-t', m.sec.toFixed(2), '-c:a', 'libmp3lame', '-b:a', '192k', out]); fs.renameSync(out, path.join(work, 'ses.mp3')); } catch (e) { console.error(e.message); }
  }
  if (M.yonetmen !== false && !M.anlatimsiz) {   // YÖNETMEN sesi: mekân değişiminde whoosh, ilk karede darbe, kapanıştan önce yükselen
    const cues = [{ t: 0.05, tip: 'darbe' }]; (M.sahneler || []).forEach((s, k, a) => { if (k && a[k - 1].mekan !== s.mekan) cues.push({ t: Math.max(0, +s.t0 - 0.25), tip: 'whoosh' }); });
    if (M.kapanis && (M.kapanis.kanal || M.kapanis.seri)) cues.push({ t: Math.max(0, M.kapanis_t - 1.4), tip: 'yukselen' });
    await sesTasarimi(work, cues, m.sec);
  }
  m.ow = OW; m.oh = OH;
  const P = masalPrepare(m);
  const N = Math.ceil(m.sec * FPS);
  console.log(`Masal: ${N} kare (${m.sec.toFixed(1)} sn), ${Object.keys(P.chars).length} karakter, ${Object.keys(P.places).length} mekân, ${P.scenes.length} sahne`);
  const video = path.join(work, 'kukla.mp4');
  const BTm = bitisFiltre(m.bitis || (M.gorunum === 'sinematik' ? 'sinematik' : 'hafif'));
  const ff = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-i', path.join(work, 'ses.mp3'),
    ...(BTm ? ['-vf', BTm + ',format=yuv420p'] : []), '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-tune', 'animation', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-t', m.sec.toFixed(2), '-movflags', '+faststart', video], { stdio: ['pipe', 'inherit', 'inherit'] });
  let ffClosed = false; ff.stdin.on('error', () => { ffClosed = true; });
  const ffDone = new Promise((ok, no) => ff.on('close', c => { ffClosed = true; c === 0 ? ok() : no(new Error('ffmpeg kodlama hatası ' + c)); }));
  const ready = new Map(); let next = 0, produced = 0, idx = 0; const workers = Math.max(2, os.cpus().length);
  const flush = async () => { while (ready.has(next)) { const b = ready.get(next); ready.delete(next); next++; if (ffClosed) continue; if (!ff.stdin.write(b)) await new Promise(z => { ff.stdin.once('drain', z); ff.once('close', z); }); } };
  await Promise.all(Array.from({ length: workers }, async () => {
    while (idx < N && !ffClosed) {
      const i = idx++;
      while (i - next > workers * 6) await new Promise(z => setTimeout(z, 5));
      const sf = path.join(work, `kare-${i}.svg`); fs.writeFileSync(sf, masalFrame(m, P, i / FPS));
      const png = await run('rsvg-convert', ['-f', 'png', sf]); fs.unlinkSync(sf);
      ready.set(i, png); await flush();
      if (++produced % 150 === 0) { onProg(produced, N); console.log(`  ${produced}/${N} kare (${((Date.now() - t0) / 1000).toFixed(0)} sn)`); }
    }
  }));
  await flush(); if (!ffClosed) ff.stdin.end(); await ffDone;
  const cover = path.join(work, 'kapak.jpg');
  // kapak: en canlı sahneden kare + büyük başlık
  const best = (P.scenes.find(s => s.kamera && s.kamera.tip !== 'genel' && (s.aktorler || []).length > 1 && s.t0 > 1) || P.scenes.find(s => (s.aktorler || []).length > 1) || P.scenes[Math.min(1, P.scenes.length - 1)] || { t0: 1, t1: 2 });
  try { const cs = path.join(work, 'kapak.svg'); fs.writeFileSync(cs, coverSVG(m, P, Math.min(best.t1 - .1, best.t0 + 1.2), M.baslik || ''));
    const png = await run('rsvg-convert', ['-f', 'png', cs]); fs.writeFileSync(path.join(work, 'kapak.png'), png);
    await run(FFMPEG, ['-v', 'error', '-y', '-i', path.join(work, 'kapak.png'), '-q:v', '3', cover]); }
  catch (e) { console.error('Kapak çizilemedi:', e.message); await run(FFMPEG, ['-v', 'error', '-y', '-ss', Math.min(m.sec - 0.5, best.t0 + .9).toFixed(2), '-i', video, '-frames:v', '1', '-q:v', '3', cover]); }
  // denetim sayfası: her sahnenin ortasından bir kare (numaralı), Claude'un son kontrolü için
  const sheet = await denetimSayfasi(video, work, P.scenes.map(sc => Math.min(sc.t1 - .05, sc.t0 + Math.min(1.8, (sc.t1 - sc.t0) * .6))));
  console.log(`Bitti: ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
  return { video, cover, sheet };
}

/* ---------------- 3D MEKANİZMA: three.js sahnesi başsız Chrome'da kare kare (render/mek3d) ---------------- */
async function mekRender(m, work, onProg, t0) {
  const { cek } = await import('../mek3d/cek.mjs');
  const sc = m.mek.scenes;
  const steps = sc.map((s, k) => ({ ...s, t0: k === 0 ? 0 : +s.t0, t1: k + 1 < sc.length ? +sc[k + 1].t0 : m.sec + 1 }));
  // altyazı: 2–3 kelimelik kısa gruplar; noktalama ya da uzun duraklamada grup biter; vurgu kelimeleri kırmızı
  const norm = x => String(x || '').toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '');
  const words = []; let g = 0, inG = 0;
  (m.timeline || []).forEach((l, k) => {
    const vset = new Set(((sc[k] && sc[k].vurgu_kelime) || []).map(norm));
    (l.w || []).forEach((w, j, arr) => {
      const prev = words[words.length - 1];
      if (prev && (inG >= 3 || /[.,!?…:;]$/.test(prev.w) || +w[1] - prev.e > .35 || (j === 0))) { g++; inG = 0; }
      words.push({ w: String(w[0]), s: +w[1], e: +w[2], g, v: vset.has(norm(w[0])) ? 1 : 0 }); inG++;
    });
  });
  const man = { rig: m.mek.rig || 'motor', w: 720, h: 1280, dur: m.sec, steps, words, captions: m.captions !== false, badge: m.mek.handle || null, q: { shadow: 1024 }, rig_opts: m.mek.duzenek ? { duzenek: m.mek.duzenek } : {} };   // 2/3 çözünürlük, sonda büyütülür
  const silent = path.join(work, 'mek-sessiz.mp4'), video = path.join(work, 'kukla.mp4');
  console.log(`3D mekanizma: ${steps.length} adım, ${m.sec.toFixed(1)} sn`);
  await cek(man, { out: silent, onProg: (d, n) => onProg(d, n) });
  await run(FFMPEG, ['-v', 'error', '-y', '-i', silent, '-i', path.join(work, 'ses.mp3'), '-map', '0:v', '-map', '1:a', '-vf', 'scale=1080:1920:flags=lanczos', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', video]);
  const cover = path.join(work, 'kapak.jpg');
  await run(FFMPEG, ['-v', 'error', '-y', '-ss', Math.min(m.sec - 0.5, (steps[2] || steps[1] || steps[0]).t0 + 1.2).toFixed(2), '-i', video, '-frames:v', '1', '-q:v', '3', cover]);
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
    const { video, cover, sheet } = await render(m, work, (d, t) => { if (Date.now() - last > 5000) { last = Date.now(); post('/progress', { done: Math.round(d), total: Math.round(t) }).catch(() => {}); } });
    const fk = m.format === 'dikey' ? 'dikey' : 'yatay', u = m.uploads[fk] || m.uploads.yatay;
    await http(u.video.url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: fs.readFileSync(video) });
    await http(u.cover.url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: fs.readFileSync(cover) });
    let kontrol = null; if (sheet && m.uploads.kontrol) { try { await http(m.uploads.kontrol.url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: fs.readFileSync(sheet) }); kontrol = m.uploads.kontrol.path; } catch (e) { console.error('Denetim sayfası yüklenemedi:', e.message); } }
    await post('/result', { results: [{ [fk]: { video: u.video.path, cover: u.cover.path, mb: +(fs.statSync(video).size / 1048576).toFixed(1), ...(kontrol ? { kontrol } : {}) } }] });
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
