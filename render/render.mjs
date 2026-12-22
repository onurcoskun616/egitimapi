// GitHub Actions render işçisi: kareleri çizer, sesi ekler, MP4'ü Supabase'e yükler.
import { spawn } from 'node:child_process';
import { writeFile, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { JOB_ID, API_BASE, JOB_TOKEN } = process.env;
const FPS = +(process.env.FPS || 60);
const here = path.dirname(fileURLToPath(import.meta.url));
const api = (p) => `${API_BASE.replace(/\/$/, '')}/api/render/${JOB_ID}/${p}?token=${JOB_TOKEN}`;
async function post(p, body) { const r = await fetch(api(p), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); if (!r.ok) throw new Error(`${p}: ${r.status} ${await r.text()}`); return r.json(); }

async function main() {
  const r = await fetch(api('bundle'));
  if (!r.ok) throw new Error('Paket alınamadı: ' + r.status + ' ' + await r.text());
  const bundle = await r.json();
  // çok makineli 3B çizim: bu makine yalnız kendi kare aralığını çizer, parçayı bırakır (birleştirme ayrı işte)
  if (process.env.SHARD != null && process.env.SHARD !== '' && bundle.style === 'mek3d') return mekShard(bundle);
  const audioFile = path.join(here, 'audio.mp3');
  let audioIn = audioFile;
  if (bundle.audioUrl) {
    const a = await fetch(bundle.audioUrl); if (!a.ok) throw new Error('Ses indirilemedi: ' + a.status); await writeFile(audioFile, Buffer.from(await a.arrayBuffer()));
    if (process.env.AUDIO_CLEAN !== '0') { const c = path.join(here, 'audio_clean.wav'); await clean(audioIn, c); audioIn = c; }
    if (Array.isArray(bundle.audioCuts) && bundle.audioCuts.length) { const o = path.join(here, 'audio_paced.wav'); await pace(audioIn, bundle.audioCuts, o); audioIn = o; }
  }

  // Sinematik stil: anlatımın altına hafif, konuşmada kısılan ambiyans zemini (telifsiz, burada sentezlenir)
  if (bundle.audioUrl && bundle.style === 'sinema' && process.env.AMBIENT !== '0') {
    try { const o = path.join(here, 'audio_bed.wav'); await ambient(audioIn, o); audioIn = o; } catch (e) { console.log('Ambiyans eklenemedi:', e.message); }
  }

  const out = path.join(here, 'out.mp4');
  let n;
  if (bundle.style === 'mek3d') n = await mekVideo(bundle, audioIn, out);   // 3B mekanizma: three.js sahnesi (render/mek3d)
  else if (bundle.style === 'masal') n = await masalVideo(bundle, audioIn, out);   // kıssa: Claude'un çizdiği SVG kuklalar (render/kukla/masal.mjs)
  else {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 560, height: 980 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(pathToFileURL(path.join(here, 'player.html')).href);
  const total = await page.evaluate(b => window.setup(b), bundle);
  n = Math.ceil(total * FPS);
  console.log(`Sahne: ${bundle.scenes.length}, süre: ${total.toFixed(2)} sn, kare: ${n}`);

  const args = ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-'];
  if (bundle.audioUrl) args.push('-i', audioIn, '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '128k', '-af', 'apad');
  // Supabase ücretsiz planında dosya sınırı 50 MB: uzun videolarda bit hızını süreye göre sınırla
  const vKbps = videoKbps(n / FPS);
  console.log(`Video bit hızı tavanı: ${vKbps} kbps`);
  args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '25', '-maxrate', vKbps + 'k', '-bufsize', vKbps * 2 + 'k', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-t', (n / FPS).toFixed(3), '-movflags', '+faststart', out);
  const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'inherit', 'inherit'] });
  const ffDone = new Promise((ok, no) => ff.on('close', code => code === 0 ? ok() : no(new Error('ffmpeg çıkış kodu ' + code))));

  let lastPct = -1;
  for (let f = 0; f < n; f++) {
    const data = await page.evaluate(t => window.frameAt(t), f / FPS);
    const buf = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
    if (!ff.stdin.write(buf)) await new Promise(ok => ff.stdin.once('drain', ok));
    const pct = Math.floor(f / n * 95);
    if (pct >= lastPct + 5) { lastPct = pct; post('status', { progress: pct }).catch(() => {}); console.log(`%${pct}`); }
  }
  ff.stdin.end(); await ffDone; await browser.close();
  if (errors.length) console.log('Sayfa uyarıları:', errors.slice(0, 5));
  }

  let file = out, size = (await stat(out)).size;
  console.log(`Dosya: ${(size / 1048576).toFixed(1)} MB`);
  if (size > MAX_BYTES) {
    // Güvenlik ağı: hâlâ büyükse sabit bit hızıyla yeniden sıkıştır
    const kb = Math.floor(videoKbps(n / FPS) * MAX_BYTES / size * 0.92);
    file = path.join(here, 'out_small.mp4');
    console.log(`Yeniden sıkıştırılıyor: ${kb} kbps`);
    await new Promise((ok, no) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-c:v', 'libx264', '-preset', 'medium', '-b:v', kb + 'k', '-maxrate', kb + 'k', '-bufsize', kb * 2 + 'k', '-c:a', 'copy', '-movflags', '+faststart', file], { stdio: 'inherit' }).on('close', c => c === 0 ? ok() : no(new Error('ffmpeg yeniden sıkıştırma ' + c))));
    size = (await stat(file)).size; console.log(`Yeni boyut: ${(size / 1048576).toFixed(1)} MB`);
  }
  // kapak: ilk sahnenin sonuna yakın kare (başlık ve ana görsel yerleşmiş olur)
  try {
    const first = bundle.scenes[0] && bundle.scenes[0].dur ? bundle.scenes[0].dur : 4;
    const at = Math.max(1, Math.min(first - 0.4, n / FPS - 0.5)), thumb = path.join(here, 'thumb.jpg');
    await new Promise((ok, no) => spawn('ffmpeg', ['-y', '-loglevel', 'error', ...(MASAL_COVER ? ['-i', MASAL_COVER] : ['-ss', at.toFixed(2), '-i', out]), '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '4', thumb], { stdio: 'inherit' }).on('close', c => c === 0 ? ok() : no(new Error('kapak ' + c))));
    const t = await post('upload-url', { kind: 'thumb' });
    const tu = await fetch(t.url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: await readFile(thumb) });
    if (tu.ok) await post('status', { thumb: t.path }); else console.log('Kapak yüklenemedi', tu.status);
  } catch (e) { console.log('Kapak çıkarılamadı:', e.message); }
  const { url, path: storePath } = await post('upload-url');
  const up = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'x-upsert': 'true' }, body: await readFile(file) });
  if (!up.ok) throw new Error('Yükleme başarısız: ' + up.status + ' ' + await up.text());
  await post('status', { status: 'done', path: storePath });
  console.log('Tamamlandı:', storePath);
}

// Ses temizliği: bazı ElevenLabs seslerinin kaydında oda yankısı ve uğultu var. Alçak frekans uğultusunu keser,
// sabit oda gürültüsünü azaltır, kelime aralarındaki yankı kuyruğunu bastırır.
async function clean(input, output) {
  const f = 'highpass=f=70,afftdn=nr=24:nf=-40:tn=1,agate=threshold=0.03:ratio=4:attack=5:release=90:range=0.06';
  await new Promise((ok, no) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', input, '-af', f, '-ac', '1', '-ar', '44100', output], { stdio: 'inherit' }).on('close', c => c === 0 ? ok() : no(new Error('ses temizliği ffmpeg ' + c))));
}

// Cümle/sahne aralarına sessizlik ekler (anlatım temposu). Ses hızına dokunulmaz, kalite bozulmaz.
async function pace(input, cuts, output) {
  const fmt = 'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=mono';
  const parts = []; let prev = 0, f = '';
  cuts.forEach((c, i) => {
    f += `[0:a]atrim=start=${prev}:end=${c.at},asetpts=PTS-STARTPTS,${fmt}[s${i}];anullsrc=r=44100:cl=mono,atrim=duration=${c.gap},${fmt}[z${i}];`;
    parts.push(`[s${i}]`, `[z${i}]`); prev = c.at;
  });
  f += `[0:a]atrim=start=${prev},asetpts=PTS-STARTPTS,${fmt}[s${cuts.length}];`; parts.push(`[s${cuts.length}]`);
  f += `${parts.join('')}concat=n=${parts.length}:v=0:a=1[out]`;
  await new Promise((ok, no) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', input, '-filter_complex', f, '-map', '[out]', '-ar', '44100', output], { stdio: 'inherit' }).on('close', c => c === 0 ? ok() : no(new Error('ses temposu ffmpeg ' + c))));
  console.log(`Anlatım temposu: ${cuts.length} durak, +${cuts.reduce((s, c) => s + c.gap, 0).toFixed(1)} sn`);
}

async function ambient(input, output) {
  const dur = await new Promise((ok) => { let o = ''; const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', input]); p.stdout.on('data', d => o += d); p.on('close', () => ok(+o || 60)); });
  const D = (dur + 3).toFixed(2), st = Math.max(0, dur + 3 - 3).toFixed(2);
  const f = `anoisesrc=c=brown:a=0.5:d=${D}:r=44100,lowpass=f=300,highpass=f=35[n];` +
    `sine=f=55:d=${D}:r=44100,volume=0.35,tremolo=f=0.13:d=0.6[s1];sine=f=82.41:d=${D}:r=44100,volume=0.22,tremolo=f=0.11:d=0.7[s2];sine=f=110:d=${D}:r=44100,volume=0.08,tremolo=f=0.17:d=0.8[s3];` +
    `[n][s1][s2][s3]amix=inputs=4:normalize=0,volume=0.16,afade=t=in:d=2.5,afade=t=out:st=${st}:d=3[bed];` +
    `[0:a]aformat=sample_rates=44100:channel_layouts=mono,asplit=2[v1][v2];[bed][v2]sidechaincompress=threshold=0.02:ratio=5:attack=30:release=600[duck];` +
    `[v1][duck]amix=inputs=2:normalize=0:duration=longest[out]`;
  await new Promise((ok, no) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', input, '-filter_complex', f, '-map', '[out]', '-ar', '44100', '-ac', '1', output], { stdio: 'inherit' }).on('close', c => c === 0 ? ok() : no(new Error('ambiyans ffmpeg ' + c))));
  console.log('Ambiyans zemini eklendi');
}

// 3B mekanizma videosu: sahne süreleri (dur) ve cümle başları (capT) sesle hizalı; kelimeler cümle içinde harf uzunluğuna göre dağıtılır
function mekMan(bundle) {
  const SIZE = { dikey: [1080, 1920], yatay: [1920, 1080], kare: [1080, 1080], dikey45: [1080, 1350] }[bundle.format] || [1080, 1920];
  const words = []; const steps = []; let t = 0, g = 0;
  const norm = x => String(x || '').toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '');
  bundle.scenes.forEach((s, k) => {
    const dur = +s.dur || 4; steps.push({ ...s, t0: k === 0 ? 0 : t, t1: t + dur });
    const vset = new Set((s.vurgu_kelime || []).map(norm));
    (s.cap || []).forEach((c, i) => {
      const st = t + (+(s.capT || [])[i] || 0), r = +(s.capR || [])[i] || 13, len = String(c).length, sd = len / Math.max(6, r);
      const ws = String(c).split(/\s+/).filter(Boolean); let x = st; let inG = 0;
      ws.forEach((w, j) => { const d = sd * (w.length + 1) / (len + 1); if (j === 0 || inG >= 3 || /[,;:]$/.test(ws[j - 1])) { g++; inG = 0; } words.push({ w, s: +x.toFixed(3), e: +(x + d).toFixed(3), g, v: vset.has(norm(w)) ? 1 : 0 }); x += d; inG++; });
    });
    t += dur;
  });
  const dur = Math.max(t, +bundle.audioDuration || 0) + 0.3;
  // 3B sahne 2/3 çözünürlükte çizilir (yazılımsal WebGL yavaş), sonda hedef boyuta büyütülür
  const man = { rig: bundle.rig || 'motor', w: Math.round(SIZE[0] * 2 / 3 / 2) * 2, h: Math.round(SIZE[1] * 2 / 3 / 2) * 2, dur, steps, words, captions: true, badge: null, q: { shadow: 1024 }, rig_opts: bundle.duzenek ? { duzenek: bundle.duzenek } : {} };
  return { man, dur, SIZE };
}
async function mekShard(bundle) {
  const { cek } = await import('./mek3d/cek.mjs');
  const { man, dur } = mekMan(bundle); const k = +process.env.SHARD, N = Math.max(1, +process.env.SHARD_N || 1), n = Math.ceil(dur * 30);
  const range = [Math.round(n * k / N), Math.round(n * (k + 1) / N)];
  console.log(`3B parça ${k + 1}/${N}: kare ${range[0]}–${range[1]} / ${n}`);
  let lastPct = -1;
  await cek(man, { out: path.join(here, `seg-${String(k).padStart(2, '0')}.mp4`), fps: 30, range, onProg: (d, m) => { if (k !== 0) return; const pct = Math.floor(d / m * 90); if (pct >= lastPct + 5) { lastPct = pct; post('status', { progress: pct }).catch(() => {}); } } });
}
async function mekVideo(bundle, audioIn, out) {
  const { cek } = await import('./mek3d/cek.mjs');
  const { man, dur, SIZE } = mekMan(bundle); const steps = man.steps;
  const silent = path.join(here, 'mek-sessiz.mp4');
  console.log(`3B mekanizma: ${steps.length} adım, ${dur.toFixed(1)} sn, ${SIZE.join('×')}`);
  const segDir = process.env.MERGE_DIR;
  if (segDir) {   // parçalar başka makinelerde çizildi: uç uca ekle
    const segs = fs.readdirSync(segDir).filter(f => /^seg-\d+\.mp4$/.test(f)).sort();
    if (!segs.length || (process.env.SHARD_N && segs.length !== +process.env.SHARD_N)) throw new Error(`3B parçaları eksik: ${segs.length}/${process.env.SHARD_N}`);
    const lst = path.join(here, 'seg-liste.txt'); fs.writeFileSync(lst, segs.map(f => `file '${path.resolve(segDir, f)}'`).join('\n'));
    await new Promise((ok, no) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', silent], { stdio: 'inherit' }).on('close', c => c === 0 ? ok() : no(new Error('3B parça birleştirme ' + c))));
    post('status', { progress: 93 }).catch(() => {});
  } else {
    let lastPct = -1;
    await cek(man, { out: silent, fps: 30, onProg: (d, n) => { const pct = Math.floor(d / n * 95); if (pct >= lastPct + 5) { lastPct = pct; post('status', { progress: pct }).catch(() => {}); } } });
  }
  const vKbps = videoKbps(dur);
  const args = ['-y', '-loglevel', 'error', '-i', silent];
  if (bundle.audioUrl) args.push('-i', audioIn, '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '128k', '-af', 'apad');
  args.push('-vf', `scale=${SIZE[0]}:${SIZE[1]}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-maxrate', vKbps + 'k', '-bufsize', vKbps * 2 + 'k', '-pix_fmt', 'yuv420p', '-t', dur.toFixed(3), '-movflags', '+faststart', out);
  await new Promise((ok, no) => spawn('ffmpeg', args, { stdio: 'inherit' }).on('close', c => c === 0 ? ok() : no(new Error('3B birleştirme ffmpeg ' + c))));
  return Math.ceil(dur * FPS);
}

// KISSA: proje paketinden kukla/masal manifesti kurulur ve kukla çizicisi çalıştırılır (ses zaten tempolu)
let MASAL_COVER = null;
async function masalVideo(bundle, audioIn, out) {
  const { render } = await import('./kukla/render.mjs');
  const norm = x => String(x || '').toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '');
  const timeline = [], scenes = []; let t = 0;
  bundle.scenes.forEach((s, k) => {
    const dur = +s.dur || 4; scenes.push({ t0: k === 0 ? 0 : t }); const w = [];
    (s.cap || []).forEach((c, i) => { const st = t + (+(s.capT || [])[i] || 0), r = +(s.capR || [])[i] || 13, len = String(c).length, sd = len / Math.max(6, r);
      let x = st; for (const word of String(c).split(/\s+/).filter(Boolean)) { const d = sd * (word.length + 1) / (len + 1); w.push([word, +x.toFixed(3), +(x + d).toFixed(3), s.konusan && /["“”«»]/.test(c) ? s.konusan : (s.konusan && !(s.cap || []).some(z => /["“”«»]/.test(z)) ? s.konusan : '')]); x += d; } });
    timeline.push({ h: 0, t0: w.length ? w[0][1] : t, t1: w.length ? w[w.length - 1][2] : t + dur, w }); t += dur;
  });
  const sec = Math.max(t, +bundle.audioDuration || 0) + 0.3 + 3.2;
  const m = { format: bundle.format === 'yatay' ? 'yatay' : 'dikey', sec, captions: true, audio_clips: [{ url: audioIn, t0: 0 }], timeline,
    music: bundle.musicUrl ? { url: bundle.musicUrl } : null,
    masal: { gorunum: 'sinematik', yonetmen: true, ...bundle.masal, vurgu: bundle.scenes.map(s => (s.vurgu_kelime || []).map(norm)), baslik: bundle.title || bundle.topic || '', dil: 'tr', kapanis: { kanal: bundle.handle || '', seri: bundle.series || '' }, scenes } };
  const work = path.join(here, 'masal-is'); fs.mkdirSync(work, { recursive: true });
  let last = -1; const r = await render(m, work, (d, n) => { const pct = Math.floor(d / Math.max(1, n) * 95); if (pct >= last + 5) { last = pct; post('status', { progress: pct }).catch(() => {}); } });
  fs.copyFileSync(r.video, out); MASAL_COVER = r.cover;
  return Math.ceil(m.sec * FPS);
}

const MAX_BYTES = 46 * 1048576;
function videoKbps(sec) { return Math.max(600, Math.min(2800, Math.floor(MAX_BYTES * 8 / 1000 / Math.max(sec, 1) - 140))); }

main().catch(async e => { console.error(e); try { await post('status', { status: 'failed', error: e.message }); } catch { } process.exit(1); });
