// Wikimedia Commons'tan onaylanan görseli güvenle indirir (portre ve mekân ajanları).
// Önce tarayıcının gönderdiği görsel adresini dener; adres Wikimedia görsel sunucusu değilse (biçim değişmiş, protokolsüz vb.)
// görselin Commons dosya sayfasından gerçek adresi Commons API ile yeniden bulunur. Başka sitelerden indirme yapılmaz.
// Wikimedia'nın görsel sunucuları: özgün dosyalar upload., küçük resimler thumb.wikimedia.org
const WM = h => h === 'upload.wikimedia.org' || h === 'thumb.wikimedia.org';
const PAGE = h => h === 'commons.wikimedia.org' || /^[a-z-]+\.(m\.)?wikipedia\.org$/.test(h);

function parse(s) { s = String(s || '').trim(); if (s.startsWith('//')) s = 'https:' + s; try { return new URL(s); } catch (e) { return null; } }

async function resolve(url, page, UA) {
  const u = parse(url);
  if (u && WM(u.hostname)) { u.protocol = 'https:'; return u.href; }
  const pg = parse(page);
  const m = pg && PAGE(pg.hostname) && pg.pathname.match(/^\/wiki\/((?:File|Dosya):.+)$/i);
  if (m) {
    const title = decodeURIComponent(m[1]).replace(/^Dosya:/i, 'File:');
    const r = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url&iiurlwidth=1280&titles=${encodeURIComponent(title)}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    const j = r.ok ? await r.json() : {};
    const ii = Object.values((j.query && j.query.pages) || {}).map(x => x.imageinfo && x.imageinfo[0]).find(Boolean);
    const href = ii && (ii.thumburl || ii.url);
    const v = parse(href);
    if (v && WM(v.hostname)) return v.href;
  }
  throw new Error(`Yalnızca Wikimedia Commons görselleri alınabilir${u ? ` (gelen adres: ${u.hostname})` : ''}`);
}

async function download(url, page, UA) {
  const href = await resolve(url, page, UA);
  let r, last;
  for (let i = 0; i < 2; i++) { // Wikimedia ara sıra 429/503 döndürür: bir kez daha dene
    r = await fetch(href, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) }).catch(e => { last = e; return null; });
    if (r && r.ok) break;
    await new Promise(x => setTimeout(x, 1500));
  }
  const fin = r && parse(r.url);
  if (fin && !WM(fin.hostname)) throw new Error('Görsel beklenmeyen bir siteye yönlendi');
  const type = String((r && r.headers.get('content-type')) || '');
  if (!r || !r.ok || !/image\/(jpeg|png)/.test(type)) throw new Error(`Görsel indirilemedi${r ? ' (Wikimedia ' + r.status + ')' : last ? ' (' + last.message + ')' : ''}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 15e6) throw new Error('Görsel çok büyük');
  return { buf, type, ext: /png/.test(type) ? 'png' : 'jpg' };
}

module.exports = { download, resolve };
