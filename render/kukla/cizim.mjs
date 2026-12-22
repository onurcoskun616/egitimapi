// Masal tasarım denetimi: node cizim.mjs tasarim.json
// Karakter sayfaları, mekân önizlemeleri ve her sahnenin taslak karesini kontrol/ klasörüne PNG olarak çizer,
// otomatik uyarıları yazar. Claude bu PNG'lere bakıp tasarımı düzeltir.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { prepChar, sheetSVG, masalPrepare, masalScene, SKEL, POSE_NAMES } = await import(path.join(HERE, 'masal.mjs'));

const file = process.argv[2] || 'tasarim.json', out = path.resolve(process.argv[3] || 'kontrol');
let D; try { D = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.log('HATA: tasarim.json okunamadı: ' + e.message); process.exit(1); }
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const png = (svg, name, w) => { const s = path.join(out, name + '.svg'); fs.writeFileSync(s, svg); try { execFileSync('rsvg-convert', [...(w ? ['-w', String(w)] : []), '-o', path.join(out, name + '.png'), s]); } catch (e) { warn.push(`${name}: çizilemedi (${String(e.message).slice(0, 120)})`); } fs.unlinkSync(s); return path.join(out, name + '.png'); };
const warn = [], made = [];
const K = D.karakterler || [], M = D.mekanlar || [], N = D.nesneler || [], S = D.sahneler || [];
const ids = new Set(K.map(c => c.id)), mids = new Set(M.map(m => m.id)), nids = new Set(N.map(n => n.id));
for (const c of K) {
  if (!SKEL[c.iskelet]) warn.push(`karakter ${c.id}: iskelet "${c.iskelet}" yok (insan, dortayak, kus)`);
  const need = { insan: ['govde', 'bas', 'kol_ust', 'kol_alt', 'bacak_ust', 'bacak_alt'], dortayak: ['govde', 'bas', 'on_ust', 'on_alt', 'arka_ust', 'arka_alt', 'kuyruk'], kus: ['govde', 'bas', 'kanat', 'bacak', 'kuyruk'] }[c.iskelet] || [];
  const miss = need.filter(k => !(c.parcalar || {})[k]); if (miss.length) warn.push(`karakter ${c.id}: eksik parça: ${miss.join(', ')}`);
  made.push(png(sheetSVG(prepChar(c)), `karakter-${c.id}`, 1080));
}
const sec = Math.max(10, S.length * 4);
let YATAY = false; try { YATAY = JSON.parse(fs.readFileSync('girdi.json', 'utf8')).format === 'yatay'; } catch { }
const OW = YATAY ? 1920 : 1080, OH = YATAY ? 1080 : 1920;
let GOR = 'sinematik'; try { GOR = JSON.parse(fs.readFileSync('girdi.json', 'utf8')).gorunum || 'sinematik'; } catch { }
const m = { sec, ow: OW, oh: OH, masal: { ...D, gorunum: GOR, yonetmen: true, sahneler: S.map((s, i) => ({ ...s, t0: i * 4 })), kelimeler: [] } };
const P = masalPrepare(m);
for (const p of M) {   // mekânın tamamı (kamera dışı dahil) küçük önizleme
  const pl = P.places[p.id]; const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pl.genislik}" height="1920" viewBox="0 0 ${pl.genislik} 1920">${pl.katmanlar.map(L => L.svg).join('')}<line x1="0" y1="${pl.zemin}" x2="${pl.genislik}" y2="${pl.zemin}" stroke="#ff00ff" stroke-width="6" stroke-dasharray="30 20"/><text x="20" y="${pl.zemin - 14}" font-size="40" fill="#ff00ff" font-family="sans-serif">zemin y=${pl.zemin}</text></svg>`;
  made.push(png(svg, `mekan-${p.id}`, 600));
  if (!(p.katmanlar || []).length) warn.push(`mekân ${p.id}: katman yok`);
}
for (const n of N) { const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="-400 -700 800 800"><rect x="-400" y="-700" width="800" height="800" fill="#eef0f3"/><line x1="-400" y1="0" x2="400" y2="0" stroke="#999" stroke-width="3"/>${P.props[n.id] ? P.props[n.id].arka : ''}<rect x="-60" y="-300" width="120" height="300" fill="#ff00ff" opacity=".25"/>${P.props[n.id] ? P.props[n.id].on : ''}</svg>`; made.push(png(svg, `nesne-${n.id}`, 400)); }
S.forEach((s, i) => {
  if (!mids.has(s.mekan)) warn.push(`sahne ${i + 1}: mekân "${s.mekan}" tanımlı değil`);
  for (const a of s.aktorler || []) { if (!ids.has(a.id)) warn.push(`sahne ${i + 1}: karakter "${a.id}" tanımlı değil`); const C = K.find(c => c.id === a.id); if (C && a.poz && !(POSE_NAMES[C.iskelet] || []).includes(a.poz)) warn.push(`sahne ${i + 1}: ${a.id} için "${a.poz}" pozu yok (${(POSE_NAMES[C.iskelet] || []).join(', ')}) — en yakını kullanılır`); }
  for (const n of s.nesneler || []) if (!nids.has(n.id)) warn.push(`sahne ${i + 1}: nesne "${n.id}" tanımlı değil`);
  const xs = (s.aktorler || []).map(a => +a.x).sort((a, b) => a - b); for (let k = 1; k < xs.length; k++) if (xs[k] - xs[k - 1] < 180 && !(s.aktorler || []).some(a => a.y)) warn.push(`sahne ${i + 1}: iki karakter çok yakın (x ${xs[k - 1]} ve ${xs[k]}), üst üste binebilir`);
  if (xs.length && (s.kamera || {}).tip !== 'yakin' && (s.kamera || {}).tip !== 'cok_yakin' && xs[xs.length - 1] - xs[0] > (YATAY ? 1500 : 820)) warn.push(`sahne ${i + 1}: karakterler arası ${xs[xs.length - 1] - xs[0]} px; karede ikisi birden sığmayabilir`);
  // taslak kare: sahnenin %45'i (hareket yarı yolda) ve sonu
  const sc = P.scenes[i]; for (const [u, tag] of [[1.6, 'a'], [3.6, 'b']]) made.push(png(`<svg xmlns="http://www.w3.org/2000/svg" width="${OW}" height="${OH}" viewBox="0 0 ${OW} ${OH}"><rect width="${OW}" height="${OH}" fill="#20160f"/>${masalScene(m, P, sc, sc.t0 + u)}<text x="30" y="70" font-size="48" font-family="sans-serif" fill="#ff00ff" stroke="#000" stroke-width="2">sahne ${i + 1}${tag === 'b' ? ' (son)' : ''}</text></svg>`, `sahne-${String(i + 1).padStart(2, '0')}${tag}`, YATAY ? 960 : 540));
});
console.log(`Çizildi (${out}):\n` + made.map(f => '  ' + path.relative(process.cwd(), f)).join('\n'));
console.log(warn.length ? `\nUYARILAR (${warn.length}):\n- ` + warn.join('\n- ') : '\nOtomatik uyarı yok.');
