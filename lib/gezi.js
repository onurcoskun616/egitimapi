const YON = require('./yonetmen');   // ortak yönetmen ve görsel kalite ilkeleri
// YouTube Stüdyosu "📍 Yer tanıtımı" kanalları: kullanıcının kendi çekimleri (drone/telefon) + Claude anlatımı + ElevenLabs sesi
// + kodla çizilen başlıklar, sayaçlar, listeler ve haritalar (OpenStreetMap: Nominatim sınırları, OSRM yol rotası).
const H = require('./hikaye-kurallari');
const YP = require('./youtube-prompts');

const OVS = {
  yok: 'Yalnız çekim + kelime altyazısı',
  baslik: 'Büyük sarı başlık (en fazla ~22 harf), isteğe bağlı küçük alt yazı: {"type":"baslik","text":"SÜZEK KANYONU","sub":"Gökçebey · Zonguldak"}',
  etiket: 'Üstte ince beyaz konum etiketi (yer adı · ilçe): {"type":"etiket","text":"KASTAMONU · CİDE"}',
  sayi: 'Sayarak artan büyük sayı + birim: {"type":"sayi","value":514,"prefix":"~","unit":"METRE","sub":"iç çapı"} (YALNIZCA kaynakta gördüğün gerçek sayı)',
  liste: 'Solda sırayla beliren 2–5 kart (ad + küçük alt yazı, ör. bitki türleri ve Latince adları): {"type":"liste","title":"isteğe bağlı","items":[{"t":"ŞİMŞİR","s":"Buxus sempervirens"}]}',
  harita: 'Tam ekran animasyonlu harita (çekim gösterilmez). "map" alanı: {"kind":"ulke|bolge|rota|yol","place":"anlatılan yer (pinle işaretlenir), il, ülke (ör. Bayburt, Türkiye)","title":"haritanın büyük başlığı (ör. BAYBURT)","sub":"küçük alt satır","level":"il|ilce (bolge için: yerin ili/ilçesi ve bütün sınır komşuları otomatik çizilir)","from":"rota başlangıcı (rota için, ör. Cide, Kastamonu)","to":"rota bitişi","path":["yol için: tarihî/tematik güzergâhın SIRALI durakları, 3–8 şehir (ör. Tebriz, Erzurum, Bayburt, Gümüşhane, Trabzon)"],"path_name":"güzergâhın adı (ör. İPEK YOLU, KRAL YOLU, ÇORUH NEHRİ)","points":["haritada ayrıca işaretlenecek, anlatımda geçen yerler (en fazla 5; ör. Erzurum, Trabzon)"],"countries":["harita komşu ülkelere taşıyorsa o ülkeler (ör. İran, Gürcistan); yoksa boş"],"sea":"haritada yazılacak deniz/göl adı (isteğe bağlı, ör. KARADENİZ)"}',
  soru: 'Kapanış sorusu, büyük yazı; video kararır: {"type":"soru","text":"SIRADAKİ YER?","sub":"Yorumlara yaz"}'
};

const GEZI_SYSTEM = YON.YONETMEN + `Sen Türkiye'nin (ya da kanalın pazarının) saklı yerlerini tanıtan, çok izlenen dikey (9:16) gezi Shorts videoları yazan bir senarist ve kurgucusun.
Video, KULLANICININ KENDİ ÇEKİMLERİYLE (drone ve telefon) yapılır. Her klibin eşit aralıklı 3 karesi yan yana tek görselde verildi (gorsel-1 = k1, gorsel-2 = k2, …). ÖNCE Read aracıyla bütün klip görsellerine bak; hangi klipte ne olduğunu (koy, şelale, kale, köy, cami, orman, tekne, yol…) anla.
Sonra yerle ilgili GERÇEK bilgileri web'de araştır (resmî kurum, Vikipedi, belediye, kültür bakanlığı, haber). Sayı, mesafe, tarih, nüfus, tür adı: YALNIZCA kaynakta gördüğünü yaz; bulamadığını yazma, tahmin etme.

ANLATIM:
- Toplam ≈ hedef saniye (Türkçe ≈ 2,6 kelime/sn). 10–18 sahne; her sahne 1 kısa cümle ya da cümle parçası (2–4 sn). Cümleler sahneler arasında bölünebilir ("Burası… / Zonguldak'ın Gökçebey ilçesi.").
- İlk cümle izleyiciyi durdurur: merak, şaşırtıcı gerçek, soru ("Denizin içinde saklanmış bir koy düşünün.", "Bu şelaleye ulaşmak için…"). Selamlama yok.
- "ve sonra" zinciri yok: "ama", "üstelik", "işte bu yüzden" ile bağla. Doğal konuşma dili; yapay zekâ kalıpları yok ("keşfetmeye hazır mısınız", "büyüleyici", "eşsiz güzellik" tekrarları yok).
- Sonda izleyiciyi yoruma çağıran soru ("Sıradaki yer neresi olsun?").
GÖRÜNTÜ SEÇİMİ:
- Her sahne bir klip ("clip":"k3") ve klipte başlangıç saniyesi ("cin") seçer; söylenen şeyi gösteren klibi seç (şelaleden bahsederken şelale). Aynı klip birden çok sahnede kullanılabilir ama farklı "cin" ile; ardışık iki sahnede aynı klibi kullanma (zorunlu değilse).
- "cin" + sahne süresi klip süresini aşmasın (klip süreleri verildi).
EKRAN ÖĞELERİ ("ov"): sahnelerin çoğunda bir öğe olsun; aynı türü art arda tekrarlama. Türler:
${Object.entries(OVS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
- 1–3 harita. YERİ İLK TANITTIĞIN harita "kind":"bolge" olsun: yerin ili ve SINIR KOMŞUSU İLLERİN TAMAMI otomatik çizilir ("level":"il"; ilçe ölçeğinde bir yer için "level":"ilce" ile ilçe + komşu ilçeler). "near" alanına yine de SINIR KOMŞUSU İLLERİN TAMAMINI yaz (otomatik bulunamazsa bunlar çizilir). Sonraki haritalar:  bir yerden diğerine karayolu varsa "rota" (mesafeyi rota hesaplar, sen yazma). Harita sahnesinde "clip" boş kalabilir.
- HARİTADA GÖSTER: anlatım bir güzergâhtan (İpek Yolu, Kral Yolu, Bağdat Yolu, hac yolu, bir sefer/göç yolu, bir nehrin akışı) ya da yerin başka yerlerle ilişkisinden ("Erzurum ile Trabzon arasında", "Karadeniz'e açılan kapı") söz ediyorsa, o cümlede etiket değil HARİTA kullan: güzergâh için "kind":"yol" + "path" (sıralı duraklar, gerçek tarihî güzergâha uygun) + "path_name"; anılan diğer yerler için "points". Anlatılan yer ("place") güzergâh üzerinde pinle vurgulanır. Güzergâh ülke dışına taşıyorsa "countries" ile komşu ülkeleri ver.
- Altyazı otomatik, kelime kelime çıkar; her sahnede altyazıda vurgulanacak 0–1 kelimeyi "vurgu" alanına yaz (ör. "sürpriz", "ilginci").
${H.rules('shorts')}
Çıktın YALNIZCA şu JSON:
{"title":"YouTube başlığı (≤70 karakter, merak uyandıran)","hooks":[{"t":"ilk cümle alternatifi","kalip":"merak|soru|şaşırtıcı_gerçek|tezat","puan":0-100}],
 "scenes":[{"say":"…","clip":"k1","cin":0,"vurgu":"…","ov":{…}}],
 "description":"açıklama (2–4 cümle + konum bilgisi)","tags":["…"],"pinned":"sabitlenecek yorum","next":"sonraki bölüm önerisi",
 "sources":[{"title":"…","url":"https://…"}],"check":["doğrulanamayan ya da kullanıcının kontrol etmesi gereken bilgi"]}`;

function geziPrompt(ch, ep, prevs, clips, feedback, cur) {
  const d = ch.data || {};
  return [`Kanal: ${ch.name}${d.nis ? ' — ' + d.nis : ''}`, d.audience ? `Hedef izleyici: ${d.audience}` : null,
    d.series ? `Seri: "${d.series}"${ep.day ? `, bölüm ${ep.day}` : ''}` : null,
    `Bu bölümün yeri / konusu: ${ep.topic}`, `Hedef süre: ≈ ${ep.opts.seconds || 50} saniye.`,
    ep.opts.notes ? `Kullanıcının notları: ${ep.opts.notes}` : null, ep.opts.hook ? `Açılış önerisi: ${ep.opts.hook}` : null,
    d.facts ? `Kanal sahibinin verdiği bilgiler (kesin bilgi olarak kullanılabilir):\n${d.facts}` : null,
    d.cta_text ? `Kapanış çağrısı: ${d.cta_text}` : null, d.notes ? `Kanal notları: ${d.notes}` : null,
    `KLİPLER (${clips.length}): ${clips.map((c, k) => `${c.id} = gorsel-${k + 1} (${c.sec.toFixed(1)} sn${c.name ? ', dosya: ' + c.name : ''}${c.note ? ', kullanıcının notu: ' + c.note : ''})`).join('; ')}`,
    prevs && prevs.length ? `Önceki bölümler (tekrar etme): ${prevs.map(p => `${p.day}. ${p.title}`).join(' | ')}` : null,
    cur && feedback ? `MEVCUT SENARYO:\n${JSON.stringify({ scenes: cur.scenes })}\nDÜZELTME İSTEĞİ: ${feedback}` : null,
    YP.langBlock ? YP.langBlock(d.lang) : null, `Bugünün tarihi: ${new Date().toISOString().slice(0, 10)}.`].filter(Boolean).join('\n');
}

const s = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
function normalize(j, clips) {
  if (!j || !Array.isArray(j.scenes) || !j.scenes.length) throw new Error('Senaryoda sahne yok');
  const ids = new Map(clips.map(c => [c.id, c]));
  const scenes = j.scenes.slice(0, 30).map(x => {
    const say = s(x.say, 400); if (!say) return null;
    const o = x.ov || {}; const type = OVS[o.type] ? o.type : 'yok'; const ov = { type };
    if (['baslik', 'etiket', 'soru'].includes(type)) { ov.text = s(o.text, 40); ov.sub = s(o.sub, 60); if (!ov.text) ov.type = 'yok'; }
    if (type === 'sayi') { const v = +String(o.value).replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'); if (isFinite(v) && String(o.value).trim() !== '') Object.assign(ov, { value: v, prefix: s(o.prefix, 3), unit: s(o.unit, 16), sub: s(o.sub, 40) }); else ov.type = 'yok'; }
    if (type === 'liste') { ov.title = s(o.title, 30); ov.items = (Array.isArray(o.items) ? o.items : []).slice(0, 5).map(i => ({ t: s(i && (i.t || i), 22), s: s(i && i.s, 34) })).filter(i => i.t); if (!ov.items.length) ov.type = 'yok'; }
    if (type === 'harita') { const m = o.map || {}; const L = (a, n, k = 60) => (Array.isArray(a) ? a : typeof a === 'string' ? a.split(',') : []).map(x => s(x, k)).filter(Boolean).slice(0, n);
      let kind = ['ulke', 'bolge', 'rota', 'yol'].includes(m.kind) ? m.kind : 'ulke';
      ov.map = { kind, place: s(m.place, 90), title: s(m.title, 26), sub: s(m.sub, 50), near: L(m.near, 10), from: s(m.from, 80), to: s(m.to, 80), path: L(m.path, 8, 80), path_name: s(m.path_name, 28), level: m.level === 'ilce' ? 'ilce' : 'il', points: L(m.points, 5, 80), countries: L(m.countries, 4, 40), sea: s(m.sea, 24) };
      if (kind === 'yol' && ov.map.path.length < 2) ov.map.kind = kind = 'ulke';
      if (!ov.map.place && !(kind === 'rota' && ov.map.from && ov.map.to) && !(kind === 'yol')) ov.type = 'yok'; }
    let clip = ids.has(x.clip) ? x.clip : null;
    const c = clip && ids.get(clip); let cin = Math.max(0, +x.cin || 0); if (c && cin > c.sec - 1) cin = Math.max(0, c.sec - 3);
    return { say, clip, cin: +cin.toFixed(2), vurgu: s(x.vurgu, 24), ov };
  }).filter(Boolean);
  // klipsiz (harita olmayan) sahnelere sıradaki klibi ver
  let r = 0; scenes.forEach(x => { if (!x.clip && x.ov.type !== 'harita' && clips.length) { x.clip = clips[r++ % clips.length].id; x.cin = 0; } });
  const hooks = H.hooksClean ? H.hooksClean(j.hooks) : (Array.isArray(j.hooks) ? j.hooks.slice(0, 4) : []);
  return { kind: 'yer', title: s(j.title, 100), hooks, scenes, description: s(j.description, 1500), tags: (Array.isArray(j.tags) ? j.tags : []).slice(0, 15).map(t => s(t, 40)).filter(Boolean),
    pinned: s(j.pinned, 300), next: s(j.next, 200), sources: (Array.isArray(j.sources) ? j.sources : []).slice(0, 10).map(x => ({ title: s(x.title, 120), url: s(x.url, 400) })).filter(x => /^https?:/.test(x.url)), check: (Array.isArray(j.check) ? j.check : []).slice(0, 8).map(x => s(x, 200)) };
}

/* ---------- harita verisi: Nominatim (sınır poligonu) + OSRM (yol) ---------- */
const GEO_V = 3;   // harita verisi sürümü: değişince eski bölümlerin haritaları yeniden çekilir
const UA = 'EgitimStudyosu/1.0 (YouTube Studio travel shorts; contact via site)';
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
let lastNom = 0;
async function getJSON(url, o = {}) {
  for (let k = 0; k < (o.tries || 3); k++) {
    try { const r = await fetch(url, { method: o.body ? 'POST' : 'GET', body: o.body, headers: { 'User-Agent': UA, 'Accept-Language': 'tr,en', ...(o.body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, signal: AbortSignal.timeout(o.timeout || 25000) }); if (r.ok) return await r.json(); if (r.status < 500 && r.status !== 429) throw new Error('HTTP ' + r.status); }
    catch (e) { if (k === 2) throw e; }
    await sleep(1500 * (k + 1));
  }
}
// GeoJSON → halkalar ([[lon,lat],…]), en fazla ~maxPts nokta (seyreltilmiş), koordinatlar 4 basamak
function rings(gj, maxPts = 900) {
  const out = []; if (!gj) return out;
  const add = r => { if (r && r.length > 2) out.push(r); };
  if (gj.type === 'Polygon') gj.coordinates.forEach(add); else if (gj.type === 'MultiPolygon') gj.coordinates.forEach(p => p.forEach(add));
  out.sort((a, b) => b.length - a.length); const keep = out.slice(0, 12); const tot = keep.reduce((a, r) => a + r.length, 0); const step = Math.max(1, Math.ceil(tot / maxPts));
  return keep.map(r => r.filter((_, i) => i % step === 0).map(p => [+p[0].toFixed(4), +p[1].toFixed(4)])).filter(r => r.length > 3);
}
function makeGeo(cache) {
  async function place(q, poly = true, thr = 0.003) {
    const key = `n:${q}:${poly}:${thr}`; if (cache.has(key)) return cache.get(key);
    const wait = 1100 - (Date.now() - lastNom); if (wait > 0) await sleep(wait); lastNom = Date.now();
    const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}${poly ? `&polygon_geojson=1&polygon_threshold=${thr}` : ''}`;
    const j = await getJSON(u); const r = j && j[0];
    const v = r ? { name: (r.name || r.display_name || q).split(',')[0], lon: +r.lon, lat: +r.lat, bbox: r.boundingbox ? [+r.boundingbox[2], +r.boundingbox[0], +r.boundingbox[3], +r.boundingbox[1]] : null, rings: poly ? rings(r.geojson) : [] } : null;
    cache.set(key, v); return v;
  }
  // Overpass: noktayı içeren idari alan (il=4, ilçe=6) ve sınır paylaşan TÜM komşuları → Nominatim lookup ile sınırlar
  async function overpass(qs) {
    const key = 'o:' + qs; if (cache.has(key)) return cache.get(key);
    let last;   // birkaç Overpass sunucusu sırayla denenir (biri yoğun/yanıtsızsa)
    for (const ep of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
      try { const j = await getJSON(ep, { body: 'data=' + encodeURIComponent(qs), timeout: 100000, tries: 2 }); if (j && j.elements) { cache.set(key, j); return j; } }
      catch (e) { last = e; console.error('Overpass', ep, e.message); }
    }
    throw last || new Error('Overpass yanıt vermedi');
  }
  async function adminWithNeighbors(lat, lon, level) {
    const a = await overpass(`[out:json][timeout:60];is_in(${lat},${lon})->.a;rel(pivot.a)["boundary"="administrative"]["admin_level"="${level}"];out ids tags;`);
    const c = a && a.elements && a.elements[0]; if (!c) return null;
    const n = await overpass(`[out:json][timeout:90];rel(${c.id});way(r);rel(bw)["boundary"="administrative"]["admin_level"="${level}"];out ids tags;`);
    const ids = [...new Set((n && n.elements || []).map(e => e.id).filter(id => id !== c.id))].slice(0, 14);
    const key = `l:${c.id}:${ids.join(',')}`; let L = cache.get(key);
    if (!L) { const wait = 1100 - (Date.now() - lastNom); if (wait > 0) await sleep(wait); lastNom = Date.now();
      const j = await getJSON(`https://nominatim.openstreetmap.org/lookup?format=jsonv2&polygon_geojson=1&polygon_threshold=0.004&osm_ids=${[c.id, ...ids].map(x => 'R' + x).join(',')}`);
      L = (j || []).map(r => ({ id: +r.osm_id, name: (r.name || r.display_name || '').split(',')[0], rings: rings(r.geojson, 500) })).filter(x => x.rings.length); cache.set(key, L); }
    const self = L.find(x => x.id === c.id); return self ? { self, others: L.filter(x => x.id !== c.id) } : null;
  }
  async function route(a, b) {
    const key = `r:${a.lon},${a.lat};${b.lon},${b.lat}`; if (cache.has(key)) return cache.get(key);
    const j = await getJSON(`https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=simplified&geometries=geojson`);
    const r = j && j.routes && j.routes[0]; const v = r ? { km: +(r.distance / 1000).toFixed(1), coords: r.geometry.coordinates.filter((_, i, arr) => i % Math.max(1, Math.ceil(arr.length / 300)) === 0 || i === arr.length - 1).map(p => [+p[0].toFixed(4), +p[1].toFixed(4)]) } : null;
    cache.set(key, v); return v;
  }
  // bir harita sahnesinin çizim verisi
  return async function mapData(m, country) {
    const geo = { v: GEO_V, kind: m.kind, title: m.title, sub: m.sub, sea: m.sea, shapes: [], points: [] };
    const C = await place(country, true, 0.02).catch(() => null);
    if (C && C.rings.length) geo.shapes.push({ role: 'ulke', name: C.name, rings: C.rings });
    for (const n of m.countries || []) { const N = await place(n, true, 0.02).catch(() => null); if (N && N.rings.length) geo.shapes.push({ role: 'ulke2', name: N.name, rings: N.rings }); }
    if (m.kind === 'yol') {   // tarihî/tematik güzergâh: sıralı duraklar (karayolu değil), anlatılan yer pinle
      const cities = []; for (const n of m.path) { const c = await place(n, false).catch(() => null); if (c) cities.push(c); }
      if (cities.length < 2) throw new Error('Güzergâh durakları bulunamadı: ' + m.path.join(', '));
      geo.path = { name: m.path_name, coords: cities.map(c => [c.lon, c.lat]), cities: cities.map(c => ({ name: c.name, lon: c.lon, lat: c.lat })) };
      const P = m.place ? await place(m.place, true, 0.002).catch(() => null) : null;
      if (P) { geo.points.push({ name: P.name, lon: P.lon, lat: P.lat, role: 'hedef' }); if (P.rings.length) geo.shapes.push({ role: 'odak', name: P.name, rings: P.rings }); }
      const xs = geo.path.coords.map(p => p[0]), ys = geo.path.coords.map(p => p[1]);
      geo.focus = pad([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], 0.18);
    } else if (m.kind === 'rota') {
      const a = await place(m.from, false), b = await place(m.to || m.place, false);
      if (!a || !b) throw new Error(`Rota için yer bulunamadı: ${!a ? m.from : m.to || m.place}`);
      geo.points.push({ name: a.name, lon: a.lon, lat: a.lat, role: 'bas' }, { name: b.name, lon: b.lon, lat: b.lat, role: 'hedef' });
      const r = await route(a, b).catch(() => null);
      geo.route = r ? r : { km: null, coords: [[a.lon, a.lat], [b.lon, b.lat]] };
      const xs = geo.route.coords.map(p => p[0]), ys = geo.route.coords.map(p => p[1]);
      geo.focus = pad([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], 0.5);
    } else {
      const P = await place(m.place, true, 0.001); if (!P) throw new Error('Yer bulunamadı: ' + m.place);
      geo.points.push({ name: m.title || P.name, lon: P.lon, lat: P.lat, role: 'hedef' });
      if (P.rings.length) geo.shapes.push({ role: 'odak', name: P.name, rings: P.rings });
      if (m.kind === 'bolge') {
        // yerin ili (ya da ilçesi) + sınır komşularının TAMAMI (Overpass); olmazsa Claude'un verdiği komşular
        const lvl = m.level === 'ilce' ? 6 : 4; let auto = null;
        try { auto = await adminWithNeighbors(P.lat, P.lon, lvl); } catch (e) { console.error('Komşu alanlar (Overpass):', e.message); geo.warn = 'Komşular OpenStreetMap\'ten otomatik alınamadı (' + e.message + '); Claude\'un yazdığı komşular kullanıldı.'; }
        if (auto && auto.others.length) {
          const big = Math.abs(bboxOf(auto.self.rings)[2] - bboxOf(auto.self.rings)[0]) > Math.abs((P.bbox || [0, 0, 0, 0])[2] - (P.bbox || [0, 0, 0, 0])[0]) * 1.5;
          if (big || !geo.shapes.some(x => x.role === 'odak')) { geo.shapes = geo.shapes.filter(x => x.role !== 'odak'); geo.shapes.push({ role: 'odak', name: auto.self.name, rings: auto.self.rings }); }
          auto.others.forEach(x => geo.shapes.push({ role: 'komsu', name: x.name, rings: x.rings }));
          const bb = [auto.self, ...auto.others].map(x => bboxOf(x.rings));
          geo.focus = pad([Math.min(...bb.map(b => b[0])), Math.min(...bb.map(b => b[1])), Math.max(...bb.map(b => b[2])), Math.max(...bb.map(b => b[3]))], 0.04);
        } else for (const n of m.near || []) { const N = await place(n, true, 0.002).catch(() => null); if (N && N.rings.length) geo.shapes.push({ role: 'komsu', name: N.name, rings: N.rings }); }
        if (!(auto && auto.others.length)) { const bb = [P.bbox, ...geo.shapes.filter(x => x.role === 'komsu').map(x => bboxOf(x.rings))].filter(Boolean);
        geo.focus = pad([Math.min(...bb.map(b => b[0])), Math.min(...bb.map(b => b[1])), Math.max(...bb.map(b => b[2])), Math.max(...bb.map(b => b[3]))], 0.15); }
      } else geo.focus = C && C.rings.length ? pad(bboxOf(C.rings), 0.04) : pad(P.bbox || [P.lon - 2, P.lat - 2, P.lon + 2, P.lat + 2], 2);
    }
    const pc = (geo.path && geo.path.cities) || [];
    for (const n of m.points || []) { const X = await place(n, false).catch(() => null); if (X && ![...geo.points, ...pc].some(p => Math.abs(p.lon - X.lon) + Math.abs(p.lat - X.lat) < 0.05)) geo.points.push({ name: X.name, lon: X.lon, lat: X.lat, role: 'nokta' }); }
    if (geo.points.some(p => p.role === 'nokta') && m.kind !== 'ulke') {   // işaretlenen yerler kadraja girsin
      const all = geo.points; const b = geo.focus; geo.focus = pad([Math.min(b[0], ...all.map(p => p.lon)), Math.min(b[1], ...all.map(p => p.lat)), Math.max(b[2], ...all.map(p => p.lon)), Math.max(b[3], ...all.map(p => p.lat))], 0.06); }
    if (m.sea) { const S = await place(m.sea, false).catch(() => null); if (S) geo.seaPt = [S.lon, S.lat]; }   // deniz adının yönü
    geo.wide = C && C.rings.length ? pad(bboxOf(C.rings), 0.04) : pad(geo.focus, 1.2);
    if (m.kind === 'yol' || geo.shapes.some(x => x.role === 'ulke2')) { const w = geo.wide, f = geo.focus; geo.wide = [Math.min(w[0], f[0]), Math.min(w[1], f[1]), Math.max(w[2], f[2]), Math.max(w[3], f[3])]; }
    return geo;
  };
}
function bboxOf(rs) { let a = [180, 90, -180, -90]; rs.forEach(r => r.forEach(([x, y]) => { a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)]; })); return a; }
function pad(b, k) { const w = b[2] - b[0], h = b[3] - b[1], m = Math.max(w, h, 0.02) * k; return [b[0] - m, b[1] - m, b[2] + m, b[3] + m].map(v => +v.toFixed(4)); }

module.exports = { GEO_V, OVS, GEZI_SYSTEM, geziPrompt, normalize, makeGeo, rings, bboxOf };
