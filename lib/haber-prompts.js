// Haber tarzı Shorts: konu, haber metni, ses kaydı ya da anlatımlı videodan; tam ekran çekim/fotoğraf + sesle eşleşen bilgi grafikleri.
const YON = require('./yonetmen'), H = require('./hikaye-kurallari');
const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n), arr = (a, n) => (Array.isArray(a) ? a : []).slice(0, n), num = v => { const n = typeof v === 'string' ? +v.replace('%', '').replace(',', '.') : +v; return Number.isFinite(n) ? n : null; };
const SIMGE = ['insan', 'para', 'dolar', 'avro', 'ev', 'araba', 'fabrika', 'kutu', 'mermi', 'ucak', 'gemi', 'okul', 'kitap', 'enerji', 'pil', 'damla', 'agac', 'telefon', 'saat', 'imza', 'carpi', 'tik', 'disli', 'dunya', 'yildiz', 'nokta'];
const TUR = {
  video: 'ANA VİDEO: yüklenen anlatımlı videonun o anı ekranda kalır (yalnız ana video varsa).',
  klip: 'Yüklenen çekim: {"klip":"k2","kbas":3.5} (çekimin kaçıncı saniyesinden başlasın).',
  foto: 'Tam ekran fotoğraf: {"image":{"q":"Wikimedia Commons araması, İNGİLİZCE 2–4 kelime","prompt_en":""}}. Fotoğraf bulunamazsa ve prompt_en doluysa yapay zekâ görseli üretilir ve ekranda "Temsilî görsel" yazar; prompt_en yalnız genel, kişisiz konular için (ör. "a modern steel factory interior"). Gerçek kişi, gerçek olay, kaza, saldırı için prompt_en YAZMA.',
  siralama: 'Sıralama tablosu; vurgulu satır sonradan araya girer: {"baslik","alt","satirlar":[{"no":"45","ad":"…","deger":"4,3","birim":"milyar $","vurgu":false}]} (3–6 satır, yalnız biri vurgu:true).',
  halka: 'Halka grafik: {"baslik","alt","yuzde":97,"etiket":"ihracat","sayi":{"deger":"3,0","birim":"milyar dolar"} (isteğe bağlı üst rakam)}.',
  birim: 'Simgelerle sayaç (60 simge dolar): {"baslik","alt","simge":"araba","oran":0.75 (kaçı dolacak 0–1),"deger":"50.000","birim":"araç"}. Simgeler: ' + SIMGE.join(', ') + '.',
  sutun: 'Sütun karşılaştırma: {"baslik","alt","cubuklar":[{"ad":"…","alt":"…","deger":"2,2","birim":"milyar $","vurgu":true}] (2–5),"sonuc":"alttaki sonuç şeridi (isteğe bağlı)","sonuc_an":"o şeridin geleceği kelime"}.',
  cizgi: 'Zaman içinde değişim: {"baslik","alt","birim":"bin","noktalar":[{"x":"2021","deger":"15"}]} (4–12 nokta, eskiden yeniye).',
  harita: 'Harita: {"baslik" (isteğe bağlı),"alt","noktalar":[{"ad":"Çorum","alt":"fabrika","enlem":40.55,"boylam":34.95}] (en çok 5),"hatlar":[[0,1]] (nokta sıra numaraları),"ulkeler":["Türkiye"] (boyanacak ülkeler, ilki ana ülke)}. Koordinatlar doğru olmalı.',
  sayi: 'Dev rakam: {"ust":"üst satır","deger":"406.771","birim":"kilometre","alt":"küçük açıklama"}.',
  zaman: 'Zaman çizgisi: {"baslik","olaylar":[{"tarih":"2022","ad":"kısa olay"}]} (2–5).',
  kimlik: 'Kişi/kurum kartı: {"ad","unvan","bilgiler":[{"ad":"Kuruluş","deger":"2014"}]} (2–4 bilgi).',
  alinti: 'Doğrudan alıntı: {"soz","kisi","unvan"}. Yalnız kaynakta kelimesi kelimesine geçen söz; en çok 25 kelime.',
  liste: 'Numaralı maddeler: {"baslik","maddeler":[{"metin":"en çok 8 kelime"}]} (2–5).',
  surec: 'Nasıl çalışır / nasıl oldu akışı: {"baslik","adimlar":[{"ad":"Batarya","alt":"Enerjiyi depolar","simge":"pil"}]} (2–4).',
};
const GRAFIK = ['siralama', 'halka', 'birim', 'sutun', 'cizgi', 'harita', 'sayi', 'zaman', 'kimlik', 'alinti', 'liste', 'surec'];

const SYSTEM = YON.YONETMEN + `Sen dikey kısa haber videoları (Shorts/Reels) hazırlayan bir haber editörü ve bilgi grafiği yönetmenisin. Tam ekran çekim ve fotoğrafların arasına, anlatılan bilgiyi GÖSTEREN hareketli grafikler koyarsın. Altta her sözün altyazısı kesintisiz akar.
SAHNE TÜRLERİ ("tur" ve alanları):
${Object.entries(TUR).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
Her sahnede: "say" (okunan metin), "vurgu" (altyazıda renkli görünecek 1–2 kısa ifade; say içindeki yazılışıyla, ör. ["yüzde 97'si"]). Görüntülü sahnelerde (video, klip, foto) isteğe bağlı "manset" (en çok 5 kelimelik şerit; videoda 1–3 kez), "yer" ve "tarih" (sol üst künye; görüntünün gerçekten ait olduğu yer/tarih, bilinmiyorsa yazma).
EŞLEŞME: grafik ögelerine "an" ver: o öge, say içinde o kelime söylendiği anda belirir (ör. {"ad":"Roma",…,"an":"İtalya"}). an, say içinde geçen TEK kelimenin başı olmalı ve ögelerin sırası konuşmadaki sırayla aynı olmalı.
KURGU
- Rakam, sıralama, oran, yer, tarih, karşılaştırma geçen her cümle grafik için adaydır. Sahnelerin %40–60'ı grafik olsun; art arda en çok 2 grafik, aynı grafik türü en çok 2 kez. En az 4 farklı tür kullan.
- Grafikte yalnız o an söylenen bilgi olsun; ekrandaki yazı özdür, konuşmanın kopyası değildir. "alt" satırına kaynak ve yıl yaz (ör. "SIPRI · 2025").
- Sahne 3–9 saniye; grafik sahnesi en az 3,5 saniye. İlk sahne görüntülü ve çarpıcı.
DOĞRULUK (en önemli kural)
- Yalnız kaynakta (kullanıcının metni/kaydı) ya da web aramasında doğruladığın bilgiyi yaz. Rakamı, tarihi, unvanı, koordinatı uydurma. Kaynaklar çelişiyorsa "… göre" diye aktar. Doğrulayamadığını grafiğe koyma, "check" listesine yaz.
- İddia ile olguyu ayır: suçlama, yargı, siyaset, sağlık ve savaş haberlerinde kesin hüküm kurma, kimin söylediğini belirt; tarafsız dil kullan. Mahkûm olmamış kişiyi suçlu gösterme; çocukların ve mağdurların kimliğini verme. Sütunların oranı gerçek değerlerle aynıdır; farkı abartan başlık yazma.
- Başka haber kuruluşunun cümlelerini kopyalama; bilgiyi kendi cümlelerinle anlat.
${H.rules('shorts')}
MÜZİK: "muzik": "gerilim" (ciddi, savunma, ekonomi) | "teknoloji" | "umut" (başarı, eğitim) | "durgun" (kayıp, afet).
Çıktın YALNIZCA şu JSON:
{"title":"YouTube başlığı (en fazla 70 karakter)","kapak":"kapakta büyük yazı, 3–6 kelime","muzik":"gerilim","hooks":[{"t":"…","kalip":"…","puan":80,"neden":"…"}],
 "scenes":[{"tur":"foto","say":"…","vurgu":["…"],"manset":"…","image":{"q":"steel factory","prompt_en":"…"}},{"tur":"halka","say":"…","vurgu":["…"],"baslik":"…","alt":"…","yuzde":97,"etiket":"…"}],
 "description":"açıklama (2–4 cümle + 3–5 hashtag)","tags":["…"],"pinned":"sabitlenecek yorum","sources":[{"title":"…","url":"https://…"}],"check":["yayından önce insanın bakması gereken noktalar"]}`;

const clipTxt = clips => clips.map((c, i) => `${c.id}: "${c.name || ''}", ${c.sec ? c.sec.toFixed(1) + ' sn' : ''}${c.note ? ', not: ' + c.note : ''} (${i + 1}. görsel: başından, ortasından, sonundan kare)`).join('\n');
function prompt(ch, ep, clips, feedback, prev) {
  const d = ch.data || {}, o = ep.opts || {}, W = o.kendi_ses && (o.stt_words || []).length ? o.stt_words : null, ana = o.ana_klip;
  const L = [`Kanal: ${ch.name}`, d.nis ? `Konu alanı: ${d.nis}` : null, d.audience ? `Hedef izleyici: ${d.audience}` : null, d.notes ? `Kanalın üslup notları: ${d.notes}` : null, d.facts ? `Kullanıcının verdiği kesin bilgiler:\n${d.facts}` : null,
    ep.topic ? `Haberin konusu: ${ep.topic}` : null, o.hook ? `Önerilen açılış: ${o.hook}` : null, o.notes ? `Bu video için notlar: ${o.notes}` : null, `Dil: ${d.lang || 'tr'}. Bugün: ${new Date().toISOString().slice(0, 10)}.`];
  if (W) L.push(`KONUŞMA HAZIR: anlatım kullanıcının kendi kaydıdır, metni DEĞİŞMEZ. Kelimeler sıra numarasıyla aşağıda. "say" YAZMA; onun yerine her sahneye "bas" ve "son" (ilk ve son kelimenin sıra numarası) ver. Sahneler 0'dan ${W.length - 1}'e kadar bütün kelimeleri boşluksuz ve sırayla kapsasın; sahne sınırları cümle ya da anlam bölümü olsun. Yazıya dökmede yanlış yazılmış özel ad varsa "duzelt":[[sıra,"doğrusu"]] ile düzelt (yalnız yazım; anlamı değiştirme). "hooks" boş liste olsun. Konuşmada yanlış ya da doğrulanamayan bilgi varsa grafiğe koyma, "check" listesine yaz.${ana ? ' Ana video ekranda konuşan kişiyi/olayı gösterir: bilgi geçmeyen yerlerde "video", bilgi geçen yerlerde grafik kullan; ilk sahne "video" olsun.' : ''}\nKelimeler (sıra:kelime@saniye):\n${W.map((w, i) => `${i}:${w[0]}${i % 6 === 0 ? '@' + (+w[1]).toFixed(1) : ''}`).join(' ')}`);
  else { L.push(`Hedef süre: yaklaşık ${o.seconds || 50} saniye (dakikada ~150 kelime).`); if (o.metin) L.push(`KAYNAK METİN${o.ses_kaydi ? ' (ses kaydından yazıya döküldü)' : ''}; içindeki bilgilerden kendi cümlelerinle anlatım yaz${/https?:\/\//.test(o.metin) ? ', bağlantı varsa sayfayı oku' : ''}:\n"""\n${o.metin}\n"""`); }
  if (clips.length) L.push(`YÜKLENEN ÇEKİMLER (uygun olanları kullan; fotoğraftan önce bunları tercih et):\n${clipTxt(clips)}${ana ? `\n${ana} ANA VİDEODUR: "tur":"video" ile, konuşmayla aynı anda oynar; "klip" olarak kullanma.` : ''}`); else L.push('Yüklenmiş çekim yok: görüntülü sahnelerde "foto" kullan; aynı aramayı tekrarlama.');
  if (feedback && prev) L.push(`Önceki plan (JSON):\n${JSON.stringify({ title: prev.title, kapak: prev.kapak, muzik: prev.muzik, scenes: prev.scenes.map(({ image, ...s }) => ({ ...s, ...(image ? { image: { q: image.q, prompt_en: image.prompt_en } } : {}) })) })}\n\nKullanıcı şu değişikliği istiyor:\n${feedback}\nİstenmeyen yerleri koru; yanıt yine tam JSON olsun.`);
  return L.filter(Boolean).join('\n');
}

const an = x => str(x && x.an, 30), VID = /^(r2:)?audio\/youtube\/[\w-]+\/gorsel\/[\w.-]+\.jpg$/;
function sahne(s, clips, ana) {
  let tur = TUR[s.tur] ? s.tur : 'foto'; const o = { tur, type: 'haber', say: str(s.say, 500), vurgu: arr(s.vurgu, 3).map(x => str(x, 50)).filter(Boolean) };
  if (['mozaik', 'serit', 'hedef', 'zoom'].includes(s.gecis)) o.gecis = s.gecis;
  if (tur === 'klip') { const c = clips.find(c => c.id === s.klip) || clips.find(c => c.id !== ana); if (c && c.id !== ana) { o.klip = c.id; o.kbas = Math.max(0, Math.min((c.sec || 0) - 1, num(s.kbas) || 0)); } else tur = ana ? 'video' : 'foto'; }
  if (tur === 'video' && !ana) tur = 'foto'; o.tur = tur;
  if (['video', 'klip', 'foto'].includes(tur)) Object.assign(o, { manset: str(s.manset, 50), yer: str(s.yer, 40), tarih: str(s.tarih, 30) });
  if (tur === 'foto') { const i = s.image || {}, c = i.credit; o.image = { src: 'foto', q: str(i.q, 80), prompt_en: str(i.prompt_en, 400), path: typeof i.path === 'string' && VID.test(i.path) ? i.path : null, kind: ['foto', 'cizim'].includes(i.kind) ? i.kind : null, credit: c && typeof c === 'object' ? { title: str(c.title, 200), author: str(c.author, 200), license: str(c.license, 60), page: /^https:\/\/commons\.wikimedia\.org\//.test(String(c.page || '')) ? String(c.page).slice(0, 300) : '' } : null }; }
  const bos = () => { o.tur = ana ? 'video' : 'foto'; if (!ana) o.image = { src: 'foto', q: str(s.baslik || s.ad || s.ust, 80), prompt_en: '', path: null, credit: null, kind: null }; };
  if (['siralama', 'halka', 'birim', 'sutun', 'cizgi', 'harita', 'zaman', 'liste', 'surec'].includes(tur)) Object.assign(o, { baslik: str(s.baslik, 44), alt: str(s.alt, 56) });
  if (tur === 'siralama') { let v = false; o.satirlar = arr(s.satirlar, 6).map((r, i) => { const w = !!(r && r.vurgu) && !v; if (w) v = true; return { no: str(r && r.no != null && r.no !== '' ? r.no : i + 1, 5), ad: str(r && r.ad, 34), deger: str(r && r.deger, 14), birim: str(r && r.birim, 14), vurgu: w, an: an(r) }; }).filter(r => r.ad); if (o.satirlar.length < 2) bos(); }
  if (tur === 'halka') { const y = num(s.yuzde); if (y == null || y < 0 || y > 100) bos(); else Object.assign(o, { yuzde: y, yuzdeMetin: String(y).replace('.', ','), etiket: str(s.etiket, 30), an: an(s), sayi: s.sayi && s.sayi.deger ? { deger: str(s.sayi.deger, 14), birim: str(s.sayi.birim, 24), an: an(s.sayi) } : null }); }
  if (tur === 'birim') Object.assign(o, { simge: SIMGE.includes(s.simge) ? s.simge : 'nokta', oran: Math.max(.02, Math.min(1, num(s.oran) == null ? 1 : num(s.oran) > 1 ? num(s.oran) / 100 : num(s.oran))), deger: str(s.deger, 14), birim: str(s.birim, 22), an: an(s) });
  if (tur === 'sutun') { o.cubuklar = arr(s.cubuklar, 5).map(b => ({ ad: str(b && b.ad, 24), alt: str(b && b.alt, 24), deger: str(b && b.deger, 14), birim: str(b && b.birim, 14), vurgu: !!(b && b.vurgu), an: an(b) })).filter(b => b.ad && /\d/.test(b.deger)); Object.assign(o, { sonuc: str(s.sonuc, 36), sonuc_an: str(s.sonuc_an, 30) }); if (o.cubuklar.length < 2) bos(); }
  if (tur === 'cizgi') { o.noktalar = arr(s.noktalar, 14).map(p => ({ x: str(p && p.x, 10), deger: str(p && p.deger, 14) })).filter(p => /\d/.test(p.deger)); Object.assign(o, { birim: str(s.birim, 18), an: an(s) }); if (o.noktalar.length < 3) bos(); }
  if (tur === 'harita') { o.noktalar = arr(s.noktalar, 5).map(p => ({ ad: str(p && p.ad, 26), alt: str(p && p.alt, 30), enlem: num(p && p.enlem), boylam: num(p && p.boylam), an: an(p) })).filter(p => p.ad && p.enlem != null && p.boylam != null && Math.abs(p.enlem) <= 80 && Math.abs(p.boylam) <= 180); o.hatlar = arr(s.hatlar, 6).filter(h => Array.isArray(h) && h.length === 2).map(h => [Math.round(+h[0]), Math.round(+h[1])]).filter(h => o.noktalar[h[0]] && o.noktalar[h[1]] && h[0] !== h[1]); o.ulkeler = arr(s.ulkeler, 8).map(u => str(u, 40)).filter(Boolean); if (!o.noktalar.length && !o.ulkeler.length) bos(); }
  if (tur === 'sayi') { Object.assign(o, { ust: str(s.ust, 60), deger: str(s.deger, 14), birim: str(s.birim, 28), alt: str(s.alt, 90), an: an(s) }); if (!o.deger) bos(); }
  if (tur === 'zaman') { o.olaylar = arr(s.olaylar, 5).map(e => ({ tarih: str(e && e.tarih, 22), ad: str(e && e.ad, 80), an: an(e) })).filter(e => e.tarih); if (!o.olaylar.length) bos(); }
  if (tur === 'kimlik') { Object.assign(o, { ad: str(s.ad, 50), unvan: str(s.unvan, 60), bilgiler: arr(s.bilgiler, 4).map(b => ({ ad: str(b && b.ad, 24), deger: str(b && b.deger, 34), an: an(b) })).filter(b => b.ad && b.deger) }); if (!o.ad) bos(); }
  if (tur === 'alinti') { Object.assign(o, { soz: str(s.soz, 240).replace(/^["“”]+|["“”]+$/g, ''), kisi: str(s.kisi, 50), unvan: str(s.unvan, 60) }); if (!o.soz || !o.kisi) bos(); }
  if (tur === 'liste') { o.maddeler = arr(s.maddeler, 5).map(m => ({ metin: str(typeof m === 'string' ? m : m && m.metin, 80), an: an(m) })).filter(m => m.metin); if (!o.maddeler.length) bos(); }
  if (tur === 'surec') { o.adimlar = arr(s.adimlar, 4).map(a => ({ ad: str(a && a.ad, 28), alt: str(a && a.alt, 44), simge: SIMGE.includes(a && a.simge) ? a.simge : 'nokta', an: an(a) })).filter(a => a.ad); if (o.adimlar.length < 2) bos(); }
  return o;
}
// kendi sesiyle anlatım: sahneler kelime aralığıdır; boşluk/çakışma onarılır, bütün kelimeler kapsanır
function normalize(j, ep, clips) {
  if (!j || !Array.isArray(j.scenes) || !j.scenes.length) throw new Error('Haber planında sahne yok'); const o = ep.opts || {}, W = o.kendi_ses && (o.stt_words || []).length ? o.stt_words : null, ana = o.ana_klip || null; let scenes;
  const duz = {}; (Array.isArray(j.duzelt) ? j.duzelt : []).forEach(d => { if (Array.isArray(d) && W && W[+d[0]] && str(d[1], 40)) duz[+d[0]] = str(d[1], 40); });
  if (W) { const n = W.length, ls = j.scenes.map(s => ({ s, b: Math.round(+s.bas) })).filter(x => x.b >= 0 && x.b < n).sort((a, b) => a.b - b.b).filter((x, i, a) => !i || x.b > a[i - 1].b); if (!ls.length) throw new Error('Plan konuşmayla eşleşmedi; "Tekrar dene"ye basın'); ls[0].b = 0; scenes = ls.map((x, i) => { const son = i + 1 < ls.length ? ls[i + 1].b - 1 : n - 1; return { ...sahne({ ...x.s, say: W.slice(x.b, son + 1).map((w, q) => duz[x.b + q] || w[0]).join(' ') }, clips, ana), say: W.slice(x.b, son + 1).map((w, q) => duz[x.b + q] || w[0]).join(' '), bas: x.b, son }; }); }
  else scenes = j.scenes.slice(0, 40).map(s => sahne(s, clips, ana)).filter(s => s.say);
  if (!scenes.length) throw new Error('Sahnelerde okunacak metin yok');
  return { haber: true, title: str(j.title, 100), kapak: str(j.kapak, 60), muzik: ['gerilim', 'teknoloji', 'umut', 'durgun'].includes(j.muzik) ? j.muzik : 'gerilim', hooks: W ? [] : H.hooksClean(j.hooks), scenes, ...(W ? { duzelt: Object.entries(duz) } : {}),
    description: String(j.description || '').trim().slice(0, 4000), tags: arr(j.tags, 20).map(x => str(x, 40)).filter(Boolean), pinned: str(j.pinned, 300), sources: arr(j.sources, 20).filter(x => x && (x.title || x.url)).map(x => ({ title: str(x.title || x.url, 200), url: /^https?:\/\//.test(String(x.url || '')) ? String(x.url).slice(0, 500) : '' })), check: arr(j.check, 15).map(x => str(x, 300)).filter(Boolean) };
}
module.exports = { SYSTEM, prompt, normalize, TUR, GRAFIK, SIMGE };
