// Film aracı (güvenilir taraf): Claude'un yazdığı filmi KAPALI KUTUDA (docker: ağ yok, ortam değişkeni/anahtar yok, salt okunur) çalıştırır.
//   node ciz.mjs kare [t1 t2 …]   → cikti/kareler.jpg (argümansız: her plandan iki kare)
//   node ciz.mjs seri <bas> <son> [n] → cikti/kareler.jpg (hareket kontrolü: ardışık kareler)
//   node ciz.mjs buyuk <t>        → cikti/buyuk.jpg (tam boy tek kare)
//   node ciz.mjs denet            → süre, planlar, ses olayları, hatalar, kare maliyeti
//   node ciz.mjs ses              → ses.wav'ı üretir; plan plan ses düzeyi + cikti/dalga.jpg
import { spawn, execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), FF = process.env.FFMPEG || 'ffmpeg', IMAJ = 'node:22-bookworm-slim';
const YEREL = !process.env.GITHUB_ACTIONS && process.env.FILM_KUTU === 'yok';   // yalnız geliştirici makinesinde, kutusuz deneme
const FONTS = [path.join(HERE, '..', 'kukla', 'fonts'), path.join(HERE, '..', 'shorts', 'fonts')];
const AD = /^[a-z0-9][a-z0-9_-]{0,40}\.mjs$/i;

// koşucuda gerekli paketler (yalnız güvenilir, sabit sürümler)
export function hazirla({ docker = true } = {}) {
  const sh = (c, a, o = {}) => { for (let k = 1; ; k++) try { return execFileSync(c, a, { stdio: ['ignore', 'inherit', 'inherit'], timeout: 3 * 60e3, ...o }); } catch (e) { if (k === 4) throw e; console.error(`${c}: ${k}. deneme olmadı, yeniden deneniyor`); } };
  if (!fs.existsSync(path.join(HERE, 'node_modules', '@napi-rs', 'canvas'))) sh('npm', ['ci', '--no-audit', '--no-fund', '--ignore-scripts'], { cwd: HERE });
  if (docker && !YEREL) sh('docker', ['pull', '-q', IMAJ]);
}
// ses araçları arka planda kurulur (Claude çizime hemen başlar); ses gerektiğinde hazır olması beklenir
let SESK = null; export const sesHazirla = () => SESK || (SESK = new Promise((ok, no) => { if (YEREL) return ok(); const p = spawn('bash', [path.join(HERE, 'ses-kur.sh')], { stdio: ['ignore', 'pipe', 'pipe'] }); let e = ''; const al = d => { e = (e + d).slice(-1500); }; p.stdout.on('data', al); p.stderr.on('data', al); p.on('error', no); p.on('close', c => { if (c === 0) return ok(); SESK = null; no(new Error('Ses araçları kurulamadı (GitHub paket sunucusu yanıt vermiyor), birazdan yeniden deneyin: ' + e.slice(-250))); }); }));
// film klasörünü kur: güvenilir motor + (varsa) film dosyaları
export function klasorKur(is, dosyalar = {}, ornek = false) {
  fs.mkdirSync(path.join(is, 'cikti'), { recursive: true }); fs.cpSync(path.join(HERE, 'motor'), path.join(is, 'motor'), { recursive: true });
  if (ornek) fs.cpSync(path.join(HERE, 'ornek'), path.join(is, 'ornek'), { recursive: true });
  for (const [ad, txt] of Object.entries(dosyalar)) if (AD.test(ad)) fs.writeFileSync(path.join(is, ad), String(txt));
}
export function dosyalariOku(is) { const o = {}; let n = 0; for (const f of fs.readdirSync(is)) { const p = path.join(is, f); if (!AD.test(f) || !fs.lstatSync(p).isFile()) continue; const t = fs.readFileSync(p, 'utf8'); n += t.length; if (n > 600e3) throw new Error('Film kodu çok büyük (600 KB sınırı)'); o[f] = t; } return o; }
let sayac = 0;
export function kutu(is, arg, { dk = 5, akis = null, sinir = 40e6 } = {}) {   // → { out: Buffer, err: string }
  is = fs.realpathSync(is); const ad = `film-${process.pid}-${++sayac}`;
  const p = YEREL
    ? (() => { const nm = path.join(is, 'node_modules'); if (!fs.existsSync(nm)) fs.symlinkSync(path.join(HERE, 'node_modules'), nm); return spawn(process.execPath, [path.join(HERE, 'kutu.mjs'), is, ...arg], { env: { PATH: process.env.PATH, FILM_FONT: FONTS.join(':') }, stdio: ['ignore', 'pipe', 'pipe'] }); })()
    : spawn('docker', ['run', '--rm', '--name', ad, '--network', 'none', '--read-only', '--tmpfs', '/tmp:size=64m', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '256', '--memory', '5g', '--user', `${process.getuid()}:${process.getgid()}`,
      '-e', 'FILM_FONT=/fontlar/a:/fontlar/b', '-v', `${is}:/is:ro`, '-v', `${path.join(HERE, 'motor')}:/is/motor:ro`, '-v', `${path.join(HERE, 'node_modules')}:/node_modules:ro`, '-v', `${path.join(HERE, 'kutu.mjs')}:/kutu.mjs:ro`, '-v', `${FONTS[0]}:/fontlar/a:ro`, '-v', `${FONTS[1]}:/fontlar/b:ro`,
      IMAJ, 'node', '/kutu.mjs', '/is', ...arg], { stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((ok, no) => { const out = []; let n = 0, err = '', bitti = false; const dur = () => { if (YEREL) p.kill('SIGKILL'); else spawn('docker', ['kill', ad], { stdio: 'ignore' }); };
    const z = setTimeout(() => { bitti = true; dur(); }, dk * 60e3);
    if (akis) p.stdout.pipe(akis); else p.stdout.on('data', d => { n += d.length; if (n > sinir) dur(); else out.push(d); });
    p.stderr.on('data', d => { if (err.length < 6000) err += d; }); p.on('error', no);
    p.on('close', c => { clearTimeout(z); if (bitti) return no(new Error(`Film kodu ${dk} dakikada bitmedi (sonsuz döngü ya da çok ağır çizim)`)); c === 0 ? ok({ out: Buffer.concat(out), err }) : no(new Error((err || 'kutu kodu ' + c).trim().slice(0, 2500))); }); });
}
const calis = (c, a) => new Promise((ok, no) => { const p = spawn(c, a, { stdio: ['ignore', 'pipe', 'pipe'] }); let o = '', e = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => e += d); p.on('error', no); p.on('close', k => k === 0 ? ok({ o, e }) : no(new Error(`${path.basename(c)} (${k}): ${e.slice(-900)}`))); });
export async function bilgiAl(is) { const { out } = await kutu(is, ['bilgi'], { sinir: 6e6 }); return JSON.parse(out.toString('utf8')); }
// ses: olay listesi → MIDI (FluidSynth, gerçek çalgı örnekleri) + sentez efektler → ana seviye −15 LUFS
export async function sesUret(B, work, hedef = path.join(work, 'film-ses.wav')) {
  await sesHazirla(); const j = path.join(work, 'ses.json'), ham = path.join(work, 'ses-ham.wav'); fs.writeFileSync(j, JSON.stringify({ sure: B.sure, planlar: B.planlar, ...(B.ses || {}) }));
  const { o } = await calis('python3', [path.join(HERE, 'ses.py'), j, ham]);
  const once = 'acompressor=threshold=-32dB:ratio=1.7:attack=40:release=600:knee=8', olc = async f => { const { e } = await calis(FF, ['-hide_banner', '-nostats', '-i', ham, '-af', f + ',ebur128', '-f', 'null', '-']); const m = [...e.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop(); return m ? +m[1] : -20; };
  const I = await olc(once), g = Math.max(-12, Math.min(24, -14.6 - I)); await calis(FF, ['-v', 'error', '-y', '-i', ham, '-af', `${once},volume=${g.toFixed(2)}dB,alimiter=limit=0.84:level=0:attack=5:release=80`, '-t', String(B.sure), '-ar', '48000', hedef]);
  return { dosya: hedef, rapor: o.trim() };
}
// filmin tamamı: kareler paralel kutularda çizilir, güvenilir tarafta ffmpeg ile kodlanır
export async function filmCiz(is, work, cikis, { onProg = () => {}, crf = 19 } = {}) {
  const B = await bilgiAl(is), N = Math.round(B.sure * 30), k = Math.max(1, Math.min(4, os.cpus().length)), dilim = Math.ceil(N / (k * 4)), isler = []; for (let a = 0; a < N; a += dilim) isler.push([a, Math.min(N, a + dilim)]);
  console.log(`Film: ${N} kare, ${B.sure.toFixed(1)} sn, ${B.planlar.length} plan, ${k} kutu`); const ses = await sesUret(B, work); console.log(ses.rapor); let sira = 0, bitti = 0;
  const parca = i => path.join(work, `film-${String(i).padStart(3, '0')}.mp4`);
  await Promise.all(Array.from({ length: k }, async () => { while (sira < isler.length) { const i = sira++, [a, b] = isler[i];
    const ff = spawn(FF, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', parca(i)], { stdio: ['pipe', 'ignore', 'pipe'] }); let fe = ''; ff.stderr.on('data', d => fe += d); ff.stdin.on('error', () => {}); const son = new Promise((ok, no) => { ff.on('error', no); ff.on('close', c => c === 0 ? ok() : no(new Error('ffmpeg: ' + fe.slice(-400)))); }); son.catch(() => {});
    try { await kutu(is, ['video', String(a), String(b)], { dk: 45, akis: ff.stdin }); } catch (e) { ff.kill('SIGKILL'); throw e; } await son; bitti += b - a; onProg(bitti, N); } }));
  fs.writeFileSync(path.join(work, 'film.txt'), isler.map((_, i) => `file '${parca(i)}'`).join('\n'));
  await calis(FF, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(work, 'film.txt'), '-i', ses.dosya, '-map', '0:v', '-map', '1:a', '-vf', 'noise=alls=3:allf=t', '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-maxrate', '10M', '-bufsize', '20M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '224k', '-movflags', '+faststart', '-t', String(B.sure), cikis]);
  return B;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [komut, ...a] = process.argv.slice(2), is = process.cwd(), cik = f => { fs.mkdirSync(path.join(is, 'cikti'), { recursive: true }); return path.join(is, 'cikti', f); };
  try {
    if (!fs.existsSync(path.join(is, 'film.mjs'))) throw new Error('Bu klasörde film.mjs yok');
    const sayi = a.map(Number); if (sayi.some(v => !isFinite(v))) throw new Error('Argümanlar sayı (saniye) olmalı');
    if (komut === 'kare' || komut === 'seri') { const ts = komut === 'kare' ? sayi : Array.from({ length: Math.max(2, Math.min(24, sayi[2] || 12)) }, (_, i, r) => sayi[0] + (sayi[1] - sayi[0]) * i / (r.length - 1)); const r = await kutu(is, ['kare', ...ts.map(t => t.toFixed(3))]); fs.writeFileSync(cik('kareler.jpg'), r.out); console.log('cikti/kareler.jpg yazıldı. ' + r.err.trim()); }
    else if (komut === 'buyuk') { const r = await kutu(is, ['buyuk', String(sayi[0] || 0)]); fs.writeFileSync(cik('buyuk.jpg'), r.out); console.log('cikti/buyuk.jpg yazıldı. ' + r.err.trim()); }
    else if (komut === 'denet') { const B = await bilgiAl(is), S = B.ses || {}, r = await kutu(is, ['kare', ...Array.from({ length: 9 }, (_, i) => (B.sure * (i + .5) / 9).toFixed(2))]);
      console.log(JSON.stringify({ sure: B.sure, boyut: B.boyut, planlar: B.planlar.map((p, i, l) => `${p.t0.toFixed(2)} (${((l[i + 1] ? l[i + 1].t0 : B.sure) - p.t0).toFixed(1)} sn) ${p.ad}`), nota: (S.muzik || []).length, efekt: (S.efekt || []).length, bilgi: B.bilgi }, null, 1)); console.log(r.err.trim(), B.planlar.length < 4 ? '\nUYARI: "planlar" dışa aktarımı eksik ya da çok az plan var' : '', (S.muzik || []).length < 20 ? '\nUYARI: müzik yok denecek kadar az' : ''); }
    else if (komut === 'ses') { const B = await bilgiAl(is), w = fs.mkdtempSync(path.join(os.tmpdir(), 'ses-')); const r = await sesUret(B, w); await calis(FF, ['-v', 'error', '-y', '-i', r.dosya, '-lavfi', 'showwavespic=s=1600x240:colors=orange', '-frames:v', '1', cik('dalga.jpg')]).catch(() => {}); console.log(r.rapor); fs.rmSync(w, { recursive: true, force: true }); }
    else throw new Error('Komutlar: kare [t…] | seri bas son [n] | buyuk t | denet | ses');
  } catch (e) { console.error(e.message); process.exit(1); }
}
