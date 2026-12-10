// Kukla Stüdyosu render'ı (GitHub Actions, ücretsiz): podcast sesinin konuşma zamanları + kodla çizilen kukla karakterler
// → Rhubarb Lip Sync ile her satırın ağız şekilleri → her kare SVG (public/kukla-char.js) → rsvg-convert → ffmpeg.
// Kullanım: görev modu (TASK_ID/API_BASE/TASK_TOKEN ortamda) ya da yerel deneme: node render.mjs manifest.json çıktı_klasörü
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const K = require(path.join(HERE, '..', '..', 'public', 'kukla-char.js'));
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const RHUBARB = process.env.RHUBARB || 'rhubarb';
const W = 1920, H = 1080, FPS = 30;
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
function layout(n) {
  const xs = { 1: [960], 2: [600, 1320], 3: [420, 960, 1500], 4: [330, 750, 1170, 1590] }[Math.min(4, Math.max(1, n))];
  const sc = { 1: 0.82, 2: 0.78, 3: 0.68, 4: 0.6 }[Math.min(4, Math.max(1, n))];
  return xs.map((x, k) => ({ x, y: 1010, sc, dir: n === 1 ? 1 : x < 960 ? 1 : x > 960 ? -1 : 1 }));
}
const OPEN = { A: 0, B: 0.35, C: 0.75, D: 1, E: 0.7, F: 0.4, G: 0.4, H: 0.6, X: 0 };
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function prepare(m) {
  const hosts = m.hosts; const L = layout(hosts.length);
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
  let s = P.shots[0]; for (const x of P.shots) if (x.t <= t) s = x;
  const nx = P.shots.find(x => x.t > s.t); const u = nx ? Math.min(1, (t - s.t) / Math.max(1, nx.t - s.t)) : 0;
  let z, cx, cy;
  if (s.kind === 'close' && m.hosts.length > 1) { const p = P.L[s.h]; z = 1.55 + 0.07 * u; cx = p.x + p.dir * 170; cy = 560; }
  else if (s.kind === 'close') { const p = P.L[s.h]; z = 1.35 + 0.06 * u; cx = p.x; cy = 600; }
  else { z = 1.0 + 0.035 * u; cx = W / 2; cy = H / 2; }
  const w = W / z, h = H / z;
  cx = Math.min(Math.max(cx, w / 2), W - w / 2); cy = Math.min(Math.max(cy, h / 2), H - h / 2);
  return [cx - w / 2, cy - h / 2, w, h];
}

function bgAt(BGL, t) {   // sahneye göre arka plan; geçişte 0,6 sn çapraz geçiş
  let k = 0; for (let j = 0; j < BGL.length; j++) if (BGL[j].t0 <= t) k = j;
  const a = k > 0 ? (t - BGL[k].t0) / 0.6 : 1;
  return a < 1 ? `${BGL[k - 1].svg}<g opacity="${a.toFixed(3)}">${BGL[k].svg}</g>` : BGL[k].svg;
}
function frameSVG(m, P, BGL, i) {
  const t = i / FPS; const bgSVG = bgAt(BGL, t);
  const [vx, vy, vw, vh] = camera(m, P, t);
  const sx = W / vw;
  let chars = '';
  m.hosts.forEach((h, k) => { const p = P.L[k]; chars += `<g transform="translate(${p.x} ${p.y}) scale(${p.sc})">${K.svg(h.spec, stateAt(m, P, k, t), p.dir)}</g>`; });
  let ui = '';
  // altyazı
  if (m.captions !== false) {
    const g = P.groups.find(g => t >= g.t0 - 0.1 && t <= g.t1 + 0.35);
    if (g) {
      const host = m.hosts[g.h] || {}; const col = host.color || '#e0a458';
      const spans = g.words.map(w => `<tspan fill="${t >= w[1] && t < w[2] + 0.05 ? '#f5c542' : '#ffffff'}">${esc(w[0])} </tspan>`).join('');
      ui += `<text xml:space="preserve" x="960" y="1010" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="50" stroke="#14121a" stroke-width="10" stroke-linejoin="round" paint-order="stroke">${spans}</text>`;
      if (host.name) ui += `<g><rect x="${960 - 14 - host.name.length * 13}" y="912" width="${28 + host.name.length * 26}" height="44" rx="12" fill="${col}"/><text x="960" y="944" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="28" fill="#14121a">${esc(host.name.toLocaleUpperCase('tr'))}</text></g>`;
    }
  }
  // köşede podcast adı (sürekli, küçük); açılışta bölüm başlığı
  const show = [m.show, m.episode ? `Bölüm ${m.episode}` : ''].filter(Boolean).join(' · ');
  if (show) ui += `<g opacity="${Math.min(1, t / 0.6).toFixed(3)}"><rect x="${W - 60 - show.length * 17}" y="36" width="${show.length * 17 + 30}" height="50" rx="12" fill="#14121a" fill-opacity="0.6"/><text x="${W - 45}" y="70" text-anchor="end" font-family="Poppins" font-weight="700" font-size="28" fill="#ffffff">${esc(show)}</text></g>`;
  if (m.title && t < 4.5) { const a = Math.min(1, t / 0.4, (4.5 - t) / 0.4); ui += `<g opacity="${a.toFixed(3)}"><rect x="40" y="36" width="${Math.min(1840 - (show ? show.length * 17 + 60 : 0), 60 + m.title.length * 24)}" height="70" rx="16" fill="#14121a" fill-opacity="0.72"/><text x="70" y="83" font-family="Poppins" font-weight="700" font-size="40" fill="#f5c542">${esc(m.title)}</text></g>`; }
  const fade = t < 0.4 ? 1 - t / 0.4 : t > m.sec - 0.6 ? Math.min(1, (t - (m.sec - 0.6)) / 0.6) : 0;
  if (fade > 0) ui += `<rect width="${W}" height="${H}" fill="#000" fill-opacity="${fade.toFixed(3)}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
    + `<g transform="scale(${sx.toFixed(5)}) translate(${(-vx).toFixed(2)} ${(-vy).toFixed(2)})">${bgSVG}${chars}</g>${ui}</svg>`;
}

/* ---------------- ana akış ---------------- */
export async function render(m, work, onProg = () => {}) {
  const t0 = Date.now();
  await fetchTo(m.audio_url, path.join(work, 'ses.mp3'));
  let bgSVG;
  if (m.bg && m.bg.url) {   // kullanıcının görseli: 1920x1080'e kırpılıp gömülür
    const src = path.join(work, 'arka-kaynak'); await fetchTo(m.bg.url, src);
    const jpg = path.join(work, 'arka.jpg');
    await run(FFMPEG, ['-v', 'error', '-y', '-i', src, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`, '-q:v', '3', jpg]);
    bgSVG = `<image width="${W}" height="${H}" xlink:href="data:image/jpeg;base64,${fs.readFileSync(jpg).toString('base64')}"/>`;
  } else bgSVG = K.background((m.bg && m.bg.preset) || 'atolye');
  // kütüphane görselleri (lib:...) indirilip 1920x1080'e kırpılarak gömülür
  const libSVG = {};
  for (const [k, url] of Object.entries((m.bg && m.bg.images) || {})) {
    try {
      const n = Object.keys(libSVG).length, src = path.join(work, `kutuphane-${n}`), jpg = src + '.jpg';
      await fetchTo(url, src);
      await run(FFMPEG, ['-v', 'error', '-y', '-i', src, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`, '-q:v', '3', jpg]);
      libSVG[k] = `<image width="${W}" height="${H}" xlink:href="data:image/jpeg;base64,${fs.readFileSync(jpg).toString('base64')}"/>`;
    } catch (e) { console.error('Kütüphane arka planı alınamadı:', k, e.message); }
  }
  const BGL = m.bg && Array.isArray(m.bg.segments) && m.bg.segments.length
    ? m.bg.segments.map(x => ({ t0: +x.t0 || 0, svg: x.preset === 'gorsel' ? bgSVG : libSVG[x.preset] || K.background(/^lib:/.test(x.preset) ? 'atolye' : x.preset) })).sort((a, b) => a.t0 - b.t0)
    : [{ t0: 0, svg: bgSVG }];
  BGL[0].t0 = 0;
  await lipsync(m, work, (d, n) => onProg(d, n * 6));
  const P = prepare(m);
  const N = Math.ceil(m.sec * FPS);
  console.log(`Kareler: ${N} (${m.sec.toFixed(1)} sn), ${m.hosts.length} karakter, dudak senkronu ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
  const video = path.join(work, 'kukla.mp4');
  const ff = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-i', path.join(work, 'ses.mp3'),
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', video], { stdio: ['pipe', 'inherit', 'inherit'] });
  const ffDone = new Promise((ok, no) => ff.on('close', c => c === 0 ? ok() : no(new Error('ffmpeg kodlama hatası ' + c))));
  // kareler paralel çizilir, sırayla yazılır
  const ready = new Map(); let next = 0, produced = 0; const workers = Math.max(2, os.cpus().length);
  const flush = async () => { while (ready.has(next)) { const b = ready.get(next); ready.delete(next); next++; if (!ff.stdin.write(b)) await new Promise(z => ff.stdin.once('drain', z)); } };
  let idx = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (idx < N) {
      const i = idx++;
      while (i - next > workers * 6) await new Promise(z => setTimeout(z, 5));   // bellek sınırı
      const png = await run('rsvg-convert', ['-f', 'png'], { input: frameSVG(m, P, BGL, i) });
      ready.set(i, png); await flush();
      if (++produced % 150 === 0) { onProg(N / 6 + produced, N / 6 + N); console.log(`  ${produced}/${N} kare (${((Date.now() - t0) / 1000).toFixed(0)} sn)`); }
    }
  }));
  await flush(); ff.stdin.end(); await ffDone;
  const cover = path.join(work, 'kapak.jpg');
  const best = (P.shots.find(s => s.kind === 'close') || { t: Math.min(3, m.sec / 2) }).t + 1.2;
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
    const u = m.uploads.yatay;
    await http(u.video.url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: fs.readFileSync(video) });
    await http(u.cover.url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: fs.readFileSync(cover) });
    await post('/result', { results: [{ yatay: { video: u.video.path, cover: u.cover.path, mb: +(fs.statSync(video).size / 1048576).toFixed(1) } }] });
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
