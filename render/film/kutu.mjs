// KAPALI KUTU içinde çalışır (ağ yok, anahtar yok, salt okunur disk). Claude'un yazdığı film.mjs'yi yükler, sonucu stdout'tan verir.
import { createCanvas } from '@napi-rs/canvas'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const yaz = process.stdout.write.bind(process.stdout), bekle = b => new Promise(ok => yaz(b, ok));
console.log = console.info = console.debug = (...a) => console.error(...a); process.stdout.write = () => true;   // filmin kendi çıktısı veriye karışmasın
const [is, komut, ...arg] = process.argv.slice(2);
try {
  const F = await import(pathToFileURL(path.join(is, 'film.mjs')).href); if (typeof F.kare !== 'function') throw new Error('film.mjs "kare(t)" işlevini dışa aktarmıyor');
  const SURE = +F.SURE, FPS = 30; if (!(SURE > 2 && SURE <= 185)) throw new Error('SURE geçersiz (2–185 sn olmalı): ' + F.SURE);
  const pl = (Array.isArray(F.planlar) ? F.planlar : []).map(p => ({ t0: +p.t0 || 0, ad: String(p.ad || '').slice(0, 120) })).filter(p => p.t0 >= 0 && p.t0 < SURE).slice(0, 60);
  const [BW, BH] = Array.isArray(F.BOYUT) ? F.BOYUT.map(Number) : [1920, 1080];
  if (![[1920, 1080], [1080, 1920]].some(b => b[0] === BW && b[1] === BH)) throw new Error('BOYUT [1920,1080] ya da [1080,1920] olmalı');
  const ciz = t => { const c = F.kare(t); if (!c || c.width !== BW || c.height !== BH) throw new Error(`kare(${t}) ${BW}x${BH} tuval döndürmeli`); return c; };
  if (komut === 'kare') {   // numaralı ızgara; argüman yoksa her plandan iki kare
    let ts = arg.map(Number).filter(t => t >= 0 && t <= SURE); if (!ts.length) ts = (pl.length ? pl : [{ t0: 0 }]).flatMap((p, i, a) => { const b = a[i + 1] ? a[i + 1].t0 : SURE; return [p.t0 + (b - p.t0) * .25, p.t0 + (b - p.t0) * .8]; });
    ts = ts.slice(0, 36); const dik = BH > BW, n = Math.min(ts.length, dik ? 6 : 3), tw = dik ? 320 : 640, th = dik ? 569 : 360, s = createCanvas(n * tw, Math.ceil(ts.length / n) * th), v = s.getContext('2d'); let ms = 0;
    ts.forEach((t, i) => { const a = performance.now(), c = ciz(t); if (i) ms += performance.now() - a; const X = i % n * tw, Y = Math.floor(i / n) * th; v.drawImage(c, X, Y, tw - 3, th - 3); v.font = 'bold 20px sans-serif'; v.lineWidth = 4; v.strokeStyle = '#000'; v.strokeText(t.toFixed(2), X + 8, Y + 24); v.fillStyle = '#ff0'; v.fillText(t.toFixed(2), X + 8, Y + 24); });
    if (ts.length > 1) console.error(`kare başına ~${Math.round(ms / (ts.length - 1))} ms`); await bekle(s.toBuffer('image/jpeg', 84));
  } else if (komut === 'buyuk') await bekle(ciz(+arg[0]).toBuffer('image/jpeg', 88));
  else if (komut === 'kapak') await bekle((typeof F.kapak === 'function' ? F.kapak() : ciz(cl(+(F.bilgi || {}).kapak_t || SURE * .3, SURE))).toBuffer('image/jpeg', 92));
  else if (komut === 'bilgi') await bekle(JSON.stringify({ sure: SURE, boyut: [BW, BH], planlar: pl, bilgi: F.bilgi || {}, ses: typeof F.ses === 'function' ? await F.ses() : F.ses || null }));
  else if (komut === 'video') { const [a, b] = arg.map(Number), N = Math.round(SURE * FPS); for (let i = a; i < Math.min(b, N); i++) await bekle(ciz(i / FPS).toBuffer('image/jpeg', 95)); }
  else throw new Error('bilinmeyen komut');
  process.exit(0);
} catch (e) { console.error('FİLM HATASI: ' + String((e && e.stack) || e).slice(0, 1800)); process.exit(3); }
function cl(v, m) { return Math.max(0, Math.min(m - .05, v)); }
