// 3D Mekanizma çekici: başsız Chrome'da sahneyi aç, kare kare JPEG al, ffmpeg'e ver.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
  return pp.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--hide-scrollbars'], protocolTimeout: 600000 });
}

// man: {rig, steps[{t0,t1,...}], words[], w,h, fps, dur}; out: mp4 (sessiz) ya da stills: [t...] → png dizini
export async function cek(man, { out, stills, dir, log = console.log, fps = 30, onProg = () => {} } = {}) {
  const srv = await serve(); const port = srv.address().port; const br = await chrome();
  try {
    const page = await br.newPage(); await page.setViewport({ width: 400, height: 400 });
    page.on('console', m => log('[sahne] ' + m.text())); page.on('pageerror', e => log('[sahne hata] ' + e.message));
    await page.goto(`http://127.0.0.1:${port}/index.html`); await page.waitForFunction('window.mekReady === true', { timeout: 60000 });
    const info = await page.evaluate(m => window.mekSetup(m), man); log('parçalar: ' + info.parts.join(', '));
    const grab = async t => Buffer.from((await page.evaluate((t) => window.mekFrame(t, .88), t)).split(',')[1], 'base64');
    if (stills) {
      // sıralı tümleme için baştan yürü (kaba adım), istenen anlarda kaydet
      const want = stills.slice().sort((a, b) => a - b); let t = 0; const res = [];
      for (const w of want) { while (t < w - 1 / 15) { await page.evaluate(t => window.mekFrame(t, .1), t); t += 1 / 15; } const b = await grab(w); const f = path.join(dir, `k${String(res.length).padStart(3, '0')}.jpg`); fs.writeFileSync(f, b); res.push(f); t = w; }
      return res;
    }
    const n = Math.ceil(man.dur * fps), ff = process.env.FFMPEG || 'ffmpeg';
    const p = spawn(ff, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((r, j) => p.on('close', c => c ? j(new Error('ffmpeg ' + c)) : r()));
    const t0 = Date.now();
    for (let i = 0; i < n; i++) {
      const b = await grab(i / fps);
      if (!p.stdin.write(b)) await new Promise(r => p.stdin.once('drain', r));
      if (i % 15 === 0) onProg(i, n);
      if (i % (fps * 5) === 0) log(`3D kare ${i}/${n} (${((Date.now() - t0) / 1000).toFixed(0)} sn)`);
    }
    p.stdin.end(); await done; return out;
  } finally { await br.close().catch(() => {}); srv.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mf, out, ...ts] = process.argv.slice(2); const man = JSON.parse(fs.readFileSync(mf, 'utf8'));
  if (ts.length) { fs.mkdirSync(out, { recursive: true }); cek(man, { stills: ts.map(Number), dir: out }).then(r => console.log(r.join('\n'))); }
  else cek(man, { out }).then(() => console.log('tamam', out));
}
