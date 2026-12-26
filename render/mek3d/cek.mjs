// 3D Mekanizma çekici: başsız Chrome'da sahneyi aç, kare kare JPEG al, ffmpeg'e ver.
import { glOrtam } from '../gl-hizli.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.ttf': 'font/ttf', '.json': 'application/json' };

function serve() {
  const srv = http.createServer((req, res) => {
    let u = decodeURIComponent(req.url.split('?')[0]);
    let f = u.startsWith('/fonts/') ? [path.join(ROOT, 'kukla/fonts', path.basename(u)), path.join(ROOT, 'shorts/fonts', path.basename(u))].find(p => fs.existsSync(p)) : path.join(HERE, path.normalize(u === '/' ? '/index.html' : u));
    if (!f || !f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

async function chrome() {
  let pp; try { pp = (await import('puppeteer-core')).default; }
  catch { // koşucuda ilk kullanımda kurulur
    console.log('3D: puppeteer-core kuruluyor…'); spawnSync('npm', ['i', '--no-save', '--no-audit', '--no-fund', '--prefix', HERE, 'puppeteer-core@23'], { stdio: 'inherit' });
    pp = (await import(path.join(HERE, 'node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js'))).default; }
  const exe = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p));
  return pp.launch({ env: glOrtam(() => {}), executablePath: exe, headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--hide-scrollbars'], protocolTimeout: 600000 });
}

// tek bir tarayıcıda [a, b) karelerini çiz → out (sessiz mp4). Durum sıralı tümlendiği için a'ya kadar çizmeden ilerler.
async function cekAralik(man, a, b, out, { log, fps, port, onFrame }) {
  const br = await chrome();
  try {
    const page = await br.newPage(); await page.setViewport({ width: 400, height: 400 });
    page.on('pageerror', e => log('[sahne hata] ' + e.message));
    await page.goto(`http://127.0.0.1:${port}/index.html`); await page.waitForFunction('window.mekReady === true', { timeout: 60000 });
    await page.evaluate(m => window.mekSetup(m), man);
    if (a > 0) await page.evaluate((a, fps) => { for (let i = 0; i < a; i++) window.mekStep(i / fps); }, a, fps);
    const ff = process.env.FFMPEG || 'ffmpeg';
    const p = spawn(ff, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(fps), out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((r, j) => p.on('close', c => c ? j(new Error('ffmpeg ' + c)) : r()));
    for (let i = a; i < b; i++) {
      const buf = Buffer.from((await page.evaluate(t => window.mekFrame(t, .9), i / fps)).split(',')[1], 'base64');
      if (!p.stdin.write(buf)) await new Promise(r => p.stdin.once('drain', r));
      onFrame();
    }
    p.stdin.end(); await done;
  } finally { await br.close().catch(() => {}); }
}

// man: {rig, steps[{t0,t1,...}], words[], w,h, dur}; out: mp4 (sessiz) ya da stills: [t...] → jpg dizini
// Uzun videolar çekirdek sayısı kadar parçaya bölünüp aynı anda çizilir, sonra uç uca eklenir.
export async function cek(man, { out, stills, dir, log = console.log, fps = 30, onProg = () => {}, range = null } = {}) {
  const srv = await serve(); const port = srv.address().port;
  try {
    if (stills) {
      const br = await chrome();
      try {
        const page = await br.newPage(); page.on('pageerror', e => log('[sahne hata] ' + e.message));
        await page.goto(`http://127.0.0.1:${port}/index.html`); await page.waitForFunction('window.mekReady === true', { timeout: 60000 });
        await page.evaluate(m => window.mekSetup(m), man);
        const want = stills.slice().sort((a, b) => a - b); let t = 0; const res = [];
        for (const w of want) { while (t < w - 1 / 15) { await page.evaluate(t => window.mekStep(t), t); t += 1 / 15; } const b = Buffer.from((await page.evaluate(t => window.mekFrame(t, .88), w)).split(',')[1], 'base64'); const f = path.join(dir, `k${String(res.length).padStart(3, '0')}.jpg`); fs.writeFileSync(f, b); res.push(f); t = w; }
        return res;
      } finally { await br.close().catch(() => {}); }
    }
    const N = Math.ceil(man.dur * fps), [A, B] = range || [0, N], n = B - A;   // range: yalnız bu kareler (çok makineli çizim)
    const par = Math.max(1, Math.min(+process.env.MEK3D_PAR || os.cpus().length, 8, Math.ceil(n / 240)));
    const cuts = Array.from({ length: par + 1 }, (_, k) => A + Math.round(n * k / par));
    log(`3D: ${n} kare (${A}–${B}), ${par} parça aynı anda`);
    let made = 0; const t0 = Date.now();
    const tick = () => { made++; if (made % 15 === 0) onProg(made, n); if (made % (fps * 10) === 0) log(`3D kare ${made}/${n} (${((Date.now() - t0) / 1000).toFixed(0)} sn)`); };
    const parts = cuts.slice(0, -1).map((a, k) => out.replace(/\.mp4$/, '') + `-p${k}.mp4`);
    await Promise.all(parts.map((f, k) => cekAralik(man, cuts[k], cuts[k + 1], f, { log, fps, port, onFrame: tick })));
    if (parts.length === 1) fs.renameSync(parts[0], out);
    else {
      const lst = out.replace(/\.mp4$/, '') + '-liste.txt'; fs.writeFileSync(lst, parts.map(f => `file '${path.resolve(f)}'`).join('\n'));
      await new Promise((r, j) => spawn(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', out], { stdio: 'inherit' }).on('close', c => c ? j(new Error('birleştirme ' + c)) : r()));
      parts.forEach(f => fs.rmSync(f, { force: true })); fs.rmSync(lst, { force: true });
    }
    log(`3D bitti: ${((Date.now() - t0) / 1000).toFixed(0)} sn`);
    return out;
  } finally { srv.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mf, out, ...ts] = process.argv.slice(2); const man = JSON.parse(fs.readFileSync(mf, 'utf8'));
  if (ts.length) { fs.mkdirSync(out, { recursive: true }); cek(man, { stills: ts.map(Number), dir: out }).then(r => console.log(r.join('\n'))); }
  else cek(man, { out }).then(() => console.log('tamam', out));
}
