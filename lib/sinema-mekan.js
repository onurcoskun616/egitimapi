// Sinema → Mekân ajanı: filmdeki tarihî mekânlar (Kahire, İskenderiye limanı, Akka surları…) için filmin yılına yakın,
// serbest lisanslı dönem gravürü, tablo ve haritalarını Wikidata + Wikimedia Commons'tan bulur. Kullanıcı onaylarsa görsel
// filmin mekân referansı olur (opts.places); sahne kareleri bu mekânın görüntüsü temel alınarak çizilir.
const crypto = require('crypto');

module.exports = function mekan({ on, db, q, send, readBody, storage }) {
  const UA = 'EgitimStudyosu-Sinema/1.0 (historical place lookup; https://github.com/onurcoskun616/egitimapi)'; // yalnızca ASCII
  const T = 'sinema_projects';
  const cache = new Map();
  const get = async (url, ms = 25000) => {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error('Wikimedia ' + r.status);
    return r.json();
  };
  const strip = h => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
  const yearOf = t => { const m = String(t || '').match(/\b(1[0-9]{3}|20[0-9]{2})\b/); return m ? +m[1] : null; };
  const wdStr = claim => (claim || []).map(c => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value).filter(Boolean);
  const eraOf = p => yearOf(p.script && p.script.era) || yearOf(((p.opts && p.opts.source && p.opts.source.cards) || []).map(c => c.date_text || c.date).join(' ')) || yearOf(p.topic);
  // Mekân adından aranacak biçimler: "İskenderiye limanı, gece" → ["İskenderiye limanı, gece", "İskenderiye limanı", "İskenderiye"]
  const GENERIC = /\s+(liman[ıi]|koyu|körfezi|sahili|sarayı|kalesi|surları|çarşısı|meydanı|camii|ovası|kıyısı|önleri|açıkları|dışı|içi|yakınları|limanında|surlarında)$/i;
  function variants(name) {
    const out = [name.trim()];
    const a = name.split(/[,·—–(]/)[0].trim(); if (a) out.push(a);
    const b = a.replace(GENERIC, '').trim(); if (b) out.push(b);
    const c = b.split(/\s+/)[0]; if (c && c.length >= 4) out.push(c);
    return [...new Set(out)].filter(x => x.length >= 3);
  }

  // Mekânı Wikidata'da bul: insan değil, koordinatı (P625) olan, Commons kategorisi ya da görseli olan, birkaç dilde maddesi olan yer
  async function findPlace(t) {
    {
      const found = await Promise.all(['tr', 'en'].map(l => get(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&limit=6&language=${l}&uselang=${l}&search=${encodeURIComponent(t)}`).catch(() => ({}))));
      const ids = [...new Set(found.flatMap(j => (j.search || []).map(e => e.id)))].slice(0, 10);
      if (!ids.length) return null;
      const j = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels|descriptions|sitelinks&languages=tr|en&ids=${ids.join('|')}`);
      let best = null;
      ids.forEach((id, rank) => {
        const e = j.entities && j.entities[id]; if (!e || !e.claims) return;
        if (wdStr(e.claims.P31).some(v => v.id === 'Q5')) return;
        if (!e.claims.P625) return; // koordinatı olmayan (kavram, eser, kişi) yer değildir
        const category = wdStr(e.claims.P373)[0] || null, images = wdStr(e.claims.P18);
        if (!category && !images.length) return;
        const sitelinks = Object.keys(e.sitelinks || {}).length; if (sitelinks < 3) return;
        const score = Math.min(sitelinks, 60) / 10 - rank * 1.5;
        if (!best || score > best.score) best = { id, score, query: t, label: (e.labels.tr || e.labels.en || {}).value || t, label_en: (e.labels.en || e.labels.tr || {}).value || t, description: (e.descriptions.tr || e.descriptions.en || {}).value || '', category, images, url: `https://www.wikidata.org/wiki/${id}` };
      });
      return best;
    }
  }

  // Aday görseller: kategori + "eski görüntüler/haritalar/tarih" alt kategorileri + Commons araması; yalnızca dönem yapımı ve serbest lisanslı
  const NOT_PLACE = /portrait|portre|bildnis|coin|medal|stamp|seal|signature|autograph|coat of arms|wappen|logo|banknote|flag of|ticket|poster|bust|statue of|tomb of/i;
  const VIEW = /\bview|vue|veduta|ansicht|panorama|prospect|görünüm|harbou?r|port of|bay of|siege|bombardment|battle|city of|town of|plan of|description de l|lithograph|engraving|gravure|aquatint|drawing|painting/i;
  const MAP = /\bmap\b|carte|plan\b|karte|harita/i;
  async function candidates(place, era) {
    const cat = place.category;
    const century = era ? `${Math.floor(era / 100) + 1}th century` : '';
    const lists = await Promise.all([
      ...(cat ? [cat, `Old images of ${cat}`, `History of ${cat}`, `Old maps of ${cat}`, `${cat} in art`, `Paintings of ${cat}`, `Engravings of ${cat}`].map(c => get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&list=categorymembers&cmtype=file&cmlimit=50&cmtitle=${encodeURIComponent('Category:' + c)}`).catch(() => ({})) ) : []),
      ...[`${place.label_en} ${era || ''} engraving`, `${place.label_en} view ${century}`, `${place.label_en} ${era || ''}`].map(sq => get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=6&srlimit=30&srsearch=${encodeURIComponent(sq)}`).catch(() => ({}))),
    ]);
    const titles = [];
    for (const l of lists) for (const m of (l.query && (l.query.categorymembers || l.query.search)) || []) if (m.title && !titles.includes(m.title)) titles.push(m.title);
    for (const f of place.images) { const t = 'File:' + f; if (!titles.includes(t)) titles.push(t); }
    const out = [];
    for (let i = 0; i < Math.min(titles.length, 200); i += 50) {
      const j = await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=1280&titles=${encodeURIComponent(titles.slice(i, i + 50).join('|'))}`).catch(() => ({}));
      for (const pg of Object.values((j.query && j.query.pages) || {})) {
        const ii = pg.imageinfo && pg.imageinfo[0]; if (!ii || !/image\/(jpeg|png)/.test(ii.mime || '')) continue;
        const md = ii.extmetadata || {};
        const text = [pg.title, strip(md.ObjectName && md.ObjectName.value), strip(md.ImageDescription && md.ImageDescription.value).slice(0, 300)].join(' ');
        const cats = strip(md.Categories && md.Categories.value);
        if (NOT_PLACE.test(text)) continue;
        if (/exif|photograph|taken with|camera|fotoğraf/i.test(strip(md.Artist && md.Artist.value) + ' ' + cats) && !(era && era >= 1845)) continue;
        const license = strip(md.LicenseShortName && md.LicenseShortName.value);
        if (!/public domain|kamu|^pd|cc0|cc[- ]by/i.test(license)) continue;
        const date = strip(md.DateTimeOriginal && md.DateTimeOriginal.value).replace(/\s*date QS:.*$/i, '').replace(/\s+/g, ' ').trim();
        const y = yearOf(date);
        if (!y) continue; // tarihi belli olmayan görselin döneme uyup uymadığı bilinemez
        if (era && (y < era - 80 || y > era + 40)) continue; // dönemin görünüşü: filmden en çok 80 yıl önce, 40 yıl sonra
        const isMap = MAP.test(text);
        let score = (VIEW.test(text + ' ' + cats) ? 1 : 0) - (isMap ? 0.7 : 0);
        if (era) score -= Math.abs(y - era) / 15;
        if ((ii.thumbwidth || 0) < 600) score -= 0.5; // çok küçük görsel referans olmaz
        out.push({ title: pg.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/_/g, ' '), thumb: ii.thumburl || ii.url, full: ii.thumburl || ii.url, page: ii.descriptionurl, artist: strip(md.Artist && md.Artist.value).slice(0, 120), date: date.slice(0, 40), year: y, license, map: isMap, score });
      }
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 4);
  }

  // Filmdeki mekân adları: araştırma kaynaklı filmlerde sahnelerin "place" alanı; yoksa senaryonun dönem/yer satırı
  function placeNames(p) {
    const src = (p.opts && p.opts.source && p.opts.source.scenes) || [];
    const names = src.map(s => String(s.place || '').trim()).filter(Boolean);
    if (!names.length && p.script && p.script.era) names.push(...String(p.script.era).split(/[,;]/).map(x => x.replace(/\b1[0-9]{3}\b/g, '').trim()).filter(x => x.length >= 3));
    const have = new Set(((p.opts && p.opts.places) || []).map(m => m.name.toLocaleLowerCase('tr')));
    const seen = new Set(), out = [];
    for (const n of names) { const k = n.toLocaleLowerCase('tr'); if (seen.has(k) || have.has(k)) continue; seen.add(k); out.push(n); }
    return out.slice(0, 8);
  }

  // Gemi içi, iç mekân ve genel doğa sahneleri gerçek bir yer değildir: aranmaz (aranırsa "L'Orient güvertesi" Lorient şehrine eşleşir)
  // İç mekân (güverte, kamara, konak…) adın herhangi bir yerinde geçerse; gemi ya da açık deniz adın başındaysa aranmaz.
  // "Toulon limanı, L'Orient gemisi" aranır (yer başta), "Malta, L'Orient güvertesi" aranmaz (sahne güvertede).
  const INTERIOR = /güverte|kamara|çadır|konağ|konak|\boda(sı|da)?\b|salon|divanhane|harem|mahzen|zindan|karargâh|karargah|yatak|mutfak/i;
  const AT_SEA = /^(.*\b(gemi(si|nin|de)?|filo(su)?)\b|açık deniz|denizde|deniz ortası|ufuk)/i;
  const notAPlace = n => INTERIOR.test(n) || AT_SEA.test(n.split(/[,·—–(]/)[0].trim());
  async function lookup(name, era) {
    if (notAPlace(name)) return { name, status: 'ic' };
    const key = `${name}|${era}`;
    let hit = cache.get(key);
    if (!hit || Date.now() - hit.at > 3600e3) {
      try {
        // "İskenderiye limanı" bulunur ama dönem görseli yoksa daha genel ada ("İskenderiye") geçilir
        hit = { at: Date.now(), place: null, candidates: [] };
        const tried = new Set();
        for (const v of variants(name)) {
          const place = await findPlace(v); if (!place || tried.has(place.id)) continue; tried.add(place.id);
          const c = await candidates(place, era);
          if (!hit.place) hit.place = place;
          if (c.length) { hit = { at: Date.now(), place, candidates: c }; break; }
        }
      }
      catch (e) { hit = { at: Date.now() - 3540e3, place: null, candidates: [], error: String(e.message || e).slice(0, 200) }; }
      cache.set(key, hit);
    }
    const base = { name };
    if (hit.error) return { ...base, status: 'hata', error: hit.error };
    if (!hit.place) return { ...base, status: 'yok' };
    const place = { label: hit.place.label, description: hit.place.description, url: hit.place.url };
    if (!hit.candidates.length) return { ...base, status: 'gorselsiz', place };
    return { ...base, status: 'bulundu', place, candidates: hit.candidates };
  }

  on('GET', '/api/sinema/projects/:id/mekanlar', async (req, res, { id }) => {
    const p = await db.one(T, `id=eq.${q(id)}`);
    if (!p) return send(res, 404, { error: 'Proje bulunamadı' });
    const era = eraOf(p);
    const extra = String(new URL(req.url, 'http://x').searchParams.get('q') || '').trim().slice(0, 80);
    const names = extra ? [extra] : placeNames(p);
    const items = [];
    for (const n of names) items.push(await lookup(n, era)); // sırayla: Wikimedia'ya aynı anda çok istek gitmesin
    send(res, 200, { era, items });
  }, 'admin');

  // Onaylanan dönem görselini indirip filmin mekânlarına ekler
  on('POST', '/api/sinema/projects/:id/mekan-ekle', async (req, res, { id }) => {
    const b = await readBody(req);
    const p = await db.one(T, `id=eq.${q(id)}`);
    if (!p) return send(res, 404, { error: 'Proje bulunamadı' });
    if (p.status === 'working') return send(res, 409, { error: 'Film şu an çalışıyor; bitince tekrar deneyin' });
    const places = (p.opts && p.opts.places) || [];
    if (places.length >= 8) return send(res, 400, { error: 'En fazla 8 mekân eklenebilir' });
    // Kullanıcının kendi yüklediği görsel (sinema/yuklenen/…) doğrudan kullanılır; yoksa Commons'tan indirilir
    let path;
    if (b.path) {
      if (!/^sinema\/yuklenen\/[0-9a-f-]+\.(jpg|png|webp)$/.test(String(b.path))) return send(res, 400, { error: 'Geçersiz görsel' });
      path = String(b.path);
    } else {
      let g; try { g = await require('./commons-indir').download(b.url, b.page || (b.meta && b.meta.page), UA); } catch (e) { return send(res, 400, { error: e.message }); }
      const { buf, type } = g;
      path = await storage.upload(`sinema/yuklenen/${crypto.randomUUID()}.${/png/.test(type) ? 'png' : 'jpg'}`, buf, type);
    }
    const used = new Set(places.map(m => m.id)); let n = 1; while (used.has('m' + n)) n++;
    const meta = b.meta && typeof b.meta === 'object' ? Object.fromEntries(['title', 'artist', 'date', 'license', 'page'].map(k => [k, String(b.meta[k] || '').slice(0, 300)])) : null;
    const desc = `${String(b.desc || '').slice(0, 200)}${meta ? ` (dönem görseli: ${meta.artist || 'bilinmeyen sanatçı'}, ${meta.date || ''}; gravür/tablo olarak değil, filmin tarzında gerçek mekân olarak çiz)` : ''}`.trim();
    const place = { id: 'm' + n, name: String(b.name || 'Mekân').slice(0, 60), desc: desc.slice(0, 300), path, source: meta };
    await db.update(T, `id=eq.${q(id)}`, { opts: { ...p.opts, places: [...places, place] }, updated_at: new Date().toISOString() });
    send(res, 200, place);
  }, 'admin');

  on('DELETE', '/api/sinema/projects/:id/mekan/:mid', async (req, res, { id, mid }) => {
    const p = await db.one(T, `id=eq.${q(id)}`);
    if (!p) return send(res, 404, { error: 'Proje bulunamadı' });
    if (p.status === 'working') return send(res, 409, { error: 'Film şu an çalışıyor; bitince tekrar deneyin' });
    const places = ((p.opts && p.opts.places) || []).filter(m => m.id !== mid);
    const scenes = (p.scenes || []).map(s => s.place === mid ? { ...s, place: '' } : s);
    await db.update(T, `id=eq.${q(id)}`, { opts: { ...p.opts, places }, scenes, updated_at: new Date().toISOString() });
    send(res, 200, { ok: true });
  }, 'admin');
};
