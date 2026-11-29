// Sinema → Portre ajanı: filmdeki ünlü tarihî kişiler için doğruluğu kayıtlı, serbest lisanslı (kamu malı / CC)
// dönem portrelerini Wikidata ve Wikimedia Commons'tan bulur; kullanıcı onaylarsa portre karakterin referans görseli olur.
// Kişi Wikidata'da insan olarak kayıtlı, birçok dilde maddesi olan (ünlü) ve filmin döneminde yaşamış olmalıdır.
const crypto = require('crypto');

module.exports = function portre({ on, db, q, send, readBody, storage }) {
  const UA = 'EgitimStudyosu-Sinema/1.0 (historical portrait lookup; https://github.com/onurcoskun616/egitimapi)'; // HTTP başlığı: yalnızca ASCII
  const HONOR = /\b(pa[sş]a|efendi|bey|a[gğ]a|seyyid|sultan|[sş]ehzade|general|amiral|kaptan|sir|lord|baron|reis[üu]lk[üu]tt[aâ]b|sadrazam|vezir|hz\.?)\b/gi;
  const cache = new Map();
  const get = async (url, ms = 25000) => {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error('Wikimedia ' + r.status);
    return r.json();
  };
  const strip = h => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
  const yearOf = t => { const m = String(t || '').match(/\b(1[0-9]{3})\b/); return m ? +m[1] : null; };
  const wdYear = claim => { const v = claim && claim[0] && claim[0].mainsnak && claim[0].mainsnak.datavalue && claim[0].mainsnak.datavalue.value; return v && v.time ? +v.time.slice(1, 5) : null; };
  const wdStr = claim => (claim || []).map(c => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value).filter(Boolean);
  const eraOf = p => yearOf(p.script && p.script.era) || yearOf(((p.opts && p.opts.source && p.opts.source.cards) || []).map(c => c.date_text || c.date).join(' ')) || yearOf(p.topic);

  // Ünlü tarihî kişiyi bul: insan (Q5), en az 5 dilde maddesi var, filmin yılında yaşıyor
  async function findPerson(name, era) {
    const tries = [...new Set([name, name.replace(HONOR, ' ').replace(/\s+/g, ' ').trim()])].filter(t => t.length >= 3);
    const ids = [];
    let lastErr = null;
    const found = await Promise.all(tries.flatMap(t => ['tr', 'en'].map(lang => get(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&limit=5&language=${lang}&uselang=${lang}&search=${encodeURIComponent(t)}`).catch(e => { lastErr = e; return {}; }))));
    for (const j of found) for (const e of j.search || []) if (!ids.includes(e.id)) ids.push(e.id);
    if (!ids.length) { if (lastErr) throw lastErr; return null; }
    const j = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels|descriptions|sitelinks&languages=tr|en&ids=${ids.slice(0, 8).join('|')}`);
    let best = null;
    ids.slice(0, 8).forEach((id, rank) => {
      const e = j.entities && j.entities[id]; if (!e || !e.claims) return;
      if (!wdStr(e.claims.P31).some(v => v.id === 'Q5')) return;
      const sitelinks = Object.keys(e.sitelinks || {}).length; if (sitelinks < 5) return;
      const born = wdYear(e.claims.P569), died = wdYear(e.claims.P570);
      if (era && born && (born > era || born < era - 100)) return;
      if (era && died && died < era - 2) return;
      const images = wdStr(e.claims.P18), category = wdStr(e.claims.P373)[0] || null;
      if (!images.length && !category) return;
      const score = sitelinks / 10 - rank * 2 + (images.length ? 3 : 0);
      if (!best || score > best.score) best = { id, score, label: (e.labels.tr || e.labels.en || {}).value || name, description: (e.descriptions.tr || e.descriptions.en || {}).value || '', born, died, images, category, url: `https://www.wikidata.org/wiki/${id}` };
    });
    return best;
  }

  // Portre adayları: Wikidata ana görseli + Commons kategorisindeki görseller; yalnızca serbest lisanslı ve görsel türü uygun olanlar
  async function portraits(person, era) {
    const titles = person.images.map(f => 'File:' + f);
    if (person.category) {
      const c = await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&list=categorymembers&cmtype=file&cmlimit=40&cmtitle=${encodeURIComponent('Category:' + person.category)}`).catch(() => ({}));
      for (const m of (c.query && c.query.categorymembers) || []) if (!titles.includes(m.title)) titles.push(m.title);
    }
    if (!titles.length) return [];
    const out = [];
    for (let i = 0; i < titles.length; i += 40) {
      const j = await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=1024&titles=${encodeURIComponent(titles.slice(i, i + 40).join('|'))}`).catch(() => ({}));
      for (const pg of Object.values((j.query && j.query.pages) || {})) {
        const ii = pg.imageinfo && pg.imageinfo[0]; if (!ii) continue;
        if (!/image\/(jpeg|png)/.test(ii.mime || '')) continue;
        if (/signature|imza|coat of arms|arma|tomb|grave|mezar|map|harita|stamp|pul|coin|medal|autograph|statue|bust|heykel/i.test(pg.title)) continue;
        const md = ii.extmetadata || {};
        const license = strip(md.LicenseShortName && md.LicenseShortName.value);
        if (!/public domain|kamu|^pd|cc0|cc[- ]by/i.test(license)) continue;
        const date = strip(md.DateTimeOriginal && md.DateTimeOriginal.value), y = yearOf(date);
        let score = person.images.includes(pg.title.replace(/^File:/, '')) ? 3 : 0;
        if (/portrait|portre|ritratto|bildnis/i.test(pg.title + ' ' + strip(md.ObjectName && md.ObjectName.value))) score += 1;
        if (era && y) score -= Math.abs(y - era) / 8;
        if (y && person.died && y > person.died + 30) score -= 3; // ölümünden çok sonra yapılmış hayalî tasvir
        out.push({ title: pg.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/_/g, ' '), thumb: ii.thumburl || ii.url, full: ii.thumburl || ii.url, page: ii.descriptionurl, artist: strip(md.Artist && md.Artist.value).slice(0, 120), date: date.slice(0, 40), year: y, license, score });
      }
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 4);
  }

  on('GET', '/api/sinema/projects/:id/portreler', async (req, res, { id }) => {
    const p = await db.one('sinema_projects', `id=eq.${q(id)}`);
    if (!p) return send(res, 404, { error: 'Proje bulunamadı' });
    const era = eraOf(p);
    const items = await Promise.all((p.characters || []).map(async c => {
      const base = { char_id: c.id, name: c.name };
      if (!c.name) return null;
      if (c.src_ref) return { ...base, status: 'var' };
      if (/kurgu|fictional|hayal/i.test(`${c.role || ''} ${c.about || ''}`)) return { ...base, status: 'kurgu' };
      if (/face never visible|never shown on screen|silhouette/i.test(c.look_en || '')) return { ...base, status: 'gorunmuyor' };
      const key = `${c.name}|${era}`;
      let hit = cache.get(key);
      if (!hit || Date.now() - hit.at > 3600e3) {
        try {
          const person = await findPerson(c.name, era);
          hit = { at: Date.now(), person, candidates: person ? await portraits(person, era) : [] };
        } catch (e) { hit = { at: Date.now() - 3540e3, person: null, candidates: [], error: String(e.message || e).slice(0, 200) }; }
        cache.set(key, hit);
      }
      if (hit.error) return { ...base, status: 'hata', error: hit.error };
      if (!hit.person) return { ...base, status: 'yok' };
      const person = { label: hit.person.label, description: hit.person.description, born: hit.person.born, died: hit.person.died, url: hit.person.url };
      if (!hit.candidates.length) return { ...base, status: 'portresiz', person };
      return { ...base, status: 'bulundu', person, candidates: hit.candidates };
    }));
    send(res, 200, { era, items: items.filter(Boolean) });
  }, 'admin');

  // Onaylanan portreyi indir ve yüklenen referanslar arasına koy; dönen yol "charref" işlemiyle karaktere bağlanır
  on('POST', '/api/sinema/portre-al', async (req, res) => {
    const b = await readBody(req);
    let u; try { u = new URL(String(b.url || '')); } catch (e) { return send(res, 400, { error: 'Geçersiz adres' }); }
    if (u.protocol !== 'https:' || u.hostname !== 'upload.wikimedia.org') return send(res, 400, { error: 'Yalnızca Wikimedia Commons görselleri alınabilir' });
    const r = await fetch(u.href, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
    const type = String(r.headers.get('content-type') || '');
    if (!r.ok || !/image\/(jpeg|png)/.test(type)) return send(res, 400, { error: 'Görsel indirilemedi' });
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 15e6) return send(res, 400, { error: 'Görsel çok büyük' });
    const path = await storage.upload(`sinema/yuklenen/${crypto.randomUUID()}.${/png/.test(type) ? 'png' : 'jpg'}`, buf, type);
    send(res, 200, { path });
  }, 'admin');
};
