// MASAL: metinden/konudan kodla çizilen çizgi film. 1) Claude hikâyeyi sahnelere böler (anlatım + karakter/mekân taslağı)
// 2) Claude (GitHub Actions'ta, araçlarla) karakterleri, mekânları ve sahne planını SVG olarak tasarlar, çizip bakar, düzeltir.
const path = require('path');
const fs = require('fs');
const H = require('./hikaye-kurallari');
const YP = require('./youtube-prompts');
const ORNEK = JSON.parse(fs.readFileSync(path.join(__dirname, 'masal', 'ornekler.json'), 'utf8'));

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const slug = x => String(x || '').toLocaleLowerCase('tr').replace(/[çğıöşü]/g, c => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' }[c])).replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);

/* ---------------- 1) senaryo ---------------- */
const SENARYO_SYSTEM = `Sen kısa çizgi film hikâyeleri (kıssadan hisse, masal, fabl, eğitici hikâye) yazan bir senaristsin. Video dikey (9:16), kodla çizilen 2B kukla animasyonudur: karakterler yürür, oturur, işaret eder, konuşur; mekânlar sade çizgi film arka planlarıdır.
ANLATIM: Sıcak, sakin bir masal anlatıcısı; üçüncü ağızdan, rivayet kipiyle (-mış) anlatır. Karakterlerin sözleri tırnak içinde, anlatıcı okur ("Neden bu kadar inat ediyorsun?").
YAPI: (1) kanca: ilk cümle hemen olaya girer ya da merak uyandıran bir soru sorar; (2) durum; (3) çatışma/sınav/tezat; (4) kısa, akılda kalan diyalog; (5) dönüm noktası ve sonuç; (6) DERS: 3–6 kısa cümleyle izleyiciye dönen kıssadan hisse ("Unutma, …"); son cümle kısa ve vurucu.
SAHNELER: Her sahne 1–2 kısa cümle (2–6 sn). Söylenen şey değişince (yeni yer, yeni eylem, konuşan değişir) yeni sahne. Her sahne ÇİZİLEBİLİR somut bir an olsun (kim nerede ne yapıyor).
KARAKTERLER: en fazla 5; her biri hayvan ya da insan. "tur": "insan" | "dortayak" (kurt, aslan, köpek, at, kedi, tilki, ayı…) | "kus" (kartal, karga, tavuk…). Balık, yılan gibi bu iskeletlere uymayan canlıları ana karakter yapma.
MEKÂNLAR: en fazla 5; aynı yer tekrar tekrar kullanılabilir.
SES EFEKTİ: yalnızca olayı güçlendiren yerlerde (kükreme, alkış, uluma, kapı, rüzgâr, kalabalık); bütün hikâyede en fazla 6 sahnede. Konuşmanın üstüne binmeyecek kısa efektler (1–4 sn).
DİYALOG: karakterin kendi sözünü TIRNAK içinde yaz ("…") ve o sahnenin "konusan"ı o karakter olsun; tırnak içi sözler karakterin kendi sesiyle okunur, tırnak dışı anlatıcıyla. Bir sahnede yalnız bir karakter konuşsun.
KURALLAR: aile ve okul izleyicisine uygun; şiddet ayrıntısı, siyaset yok. Gerçek kişileri hedef alma.
${H.rules('shorts')}
Çıktın YALNIZCA şu JSON:
{"title":"merak uyandıran başlık (en fazla 70 karakter)","hooks":[{"t":"…","kalip":"…","puan":80,"neden":"…"}],
 "karakterler":[{"id":"kurt","ad":"Kurt","tur":"dortayak","tarif":"gri-mavi, ince uzun, sivri kulaklı, gururlu bir kurt"}],
 "mekanlar":[{"id":"sirk","ad":"Sirk arenası","tarif":"kırmızı-sarı yıldızlı şerit, kum zeminli arena, karanlık tribünler, spot ışıkları"}],
 "scenes":[{"say":"anlatıcının söyleyeceği","mekan":"sirk","kimler":["kurt","sahip"],"ne":"bu sahnede görünen an (kısa)","konusan":"karakter id (birinin sözü okunuyorsa) ya da boş","vurgu_kelime":["altyazıda sarı görünecek 1 kelime, say içindeki yazılışıyla"],"efekt":"bu sahnenin başında duyulacak kısa ses efekti, İngilizce (ör. lion roar in a circus tent, crowd applause, wolf howling at night, footsteps on grass) ya da boş","efekt_sure":2}],
 "music":"fon müziği tarifi (İngilizce; ör. gentle emotional piano and strings, storytelling, instrumental)",
 "description":"YouTube açıklaması (2–4 cümle + 3–5 hashtag)","tags":["etiket"],"pinned":"sabitlenecek yorum (soru ile)","next":"sonraki bölüm için konu önerisi"}`;

function senaryoPrompt(ch, ep, prevs, feedback, prevScript) {
  const d = ch.data || {}, o = ep.opts || {};
  const L = [`Kanal: ${ch.name}${d.handle ? ' (' + d.handle + ')' : ''}`, d.nis ? `Niş: ${d.nis}` : null, d.audience ? `Hedef izleyici: ${d.audience}` : null,
    d.series ? `Seri: "${d.series}" — bu bölüm ${ep.day}. gün.` : null, `Bölüm konusu: ${ep.topic}`,
    o.metin ? `KULLANICININ HİKÂYE METNİ (sözleri ve sırayı DEĞİŞTİRME; yalnızca sahnelere böl, karakter ve mekânları çıkar; ders bölümü yoksa ekleme):\n${o.metin}` : `Hedef süre: yaklaşık ${o.seconds || 75} saniye (dakikada ~140 kelime).`,
    o.notes ? `Notlar:\n${o.notes}` : null,
    prevs && prevs.length ? `Serinin önceki bölümleri (tekrar etme):\n${prevs.map(p => `- Gün ${p.day}: ${p.title || p.topic}`).join('\n')}` : null,
    (d.masal_kutuphane || []).length ? `KANALIN KARAKTER KÜTÜPHANESİ (uygun olanı aynı "id" ile kullan; görünüşleri hazır): ${(d.masal_kutuphane || []).map(k => `${k.id} (${k.ad}, ${k.tur})`).join(', ')}` : null,
    YP.langBlock(d.lang)];
  if (prevScript && feedback) L.push(`\nÖnceki senaryo:\n${JSON.stringify({ title: prevScript.title, karakterler: prevScript.karakterler, mekanlar: prevScript.mekanlar, scenes: (prevScript.scenes || []).map(s => ({ say: s.say, mekan: s.mekan, kimler: s.kimler, ne: s.ne, konusan: s.konusan })) })}\nKullanıcının düzeltme isteği: ${feedback}\nYalnızca istenen kısmı değiştir; tam JSON'u yeniden ver.`);
  return L.filter(x => x != null).join('\n');
}
function senaryoNormalize(j) {
  if (!j || !Array.isArray(j.scenes) || !j.scenes.length) throw new Error('Senaryoda sahne yok');
  const karakterler = (Array.isArray(j.karakterler) ? j.karakterler : []).slice(0, 6).map(k => ({ id: slug(k.id || k.ad), ad: str(k.ad, 30), tur: ['insan', 'dortayak', 'kus'].includes(k.tur) ? k.tur : 'insan', tarif: str(k.tarif, 300), ses: String(k.ses || '').replace(/[^\w]/g, '').slice(0, 60), ...(k.kayitli ? { kayitli: true } : {}) })).filter(k => k.id);
  const mekanlar = (Array.isArray(j.mekanlar) ? j.mekanlar : []).slice(0, 6).map(k => ({ id: slug(k.id || k.ad), ad: str(k.ad, 40), tarif: str(k.tarif, 300) })).filter(k => k.id);
  const kid = new Set(karakterler.map(k => k.id)), mid = new Set(mekanlar.map(k => k.id));
  const scenes = j.scenes.slice(0, 40).map(s => ({ type: 'masal', say: str(s.say, 400), mekan: mid.has(slug(s.mekan)) ? slug(s.mekan) : (mekanlar[0] || {}).id || '', kimler: (Array.isArray(s.kimler) ? s.kimler : []).map(slug).filter(x => kid.has(x)).slice(0, 4), ne: str(s.ne, 200), konusan: kid.has(slug(s.konusan)) ? slug(s.konusan) : '', vurgu_kelime: (Array.isArray(s.vurgu_kelime) ? s.vurgu_kelime : s.vurgu_kelime ? [s.vurgu_kelime] : []).map(x => str(x, 30)).filter(Boolean).slice(0, 2), efekt: str(s.efekt, 120), efekt_sure: Math.max(1, Math.min(6, +s.efekt_sure || 2)), ...(s.efekt_path && s.efekt === s.efekt_for ? { efekt_path: s.efekt_path, efekt_for: s.efekt_for } : {}) })).filter(s => s.say);
  let nfx = 0; scenes.forEach(s => { if (s.efekt && ++nfx > 6) { s.efekt = ''; delete s.efekt_path; } });
  return { title: str(j.title, 100), hooks: H.hooksClean(j.hooks), karakterler, mekanlar, scenes, music: str(j.music, 300) || 'gentle emotional storytelling piano and soft strings, instrumental',
    description: String(j.description || '').trim().slice(0, 4000), tags: (Array.isArray(j.tags) ? j.tags : []).map(x => str(x, 40)).filter(Boolean).slice(0, 20), pinned: str(j.pinned, 300), next: str(j.next, 200) };
}

/* ---------------- 2) tasarım (araçlı Claude) ---------------- */
const TASARIM_SYSTEM = `Sen bir 2B çizgi film tasarımcısı ve sahne yönetmenisin. Bir hikâyenin karakterlerini, mekânlarını, nesnelerini ve her sahnenin yerleşimini SVG ile tasarlayacaksın. Çizimler kodla canlandırılır: karakterler hazır İSKELETLERE takılan parçalardır, her sahnede aynı çizim kullanılır (tutarlılık bundan gelir), yalnızca poz değişir.
ÇALIŞMA DÜZENİ (zorunlu):
1) girdi.json'u oku (senaryo, karakter ve mekân taslakları; varsa önceki tasarım ve kullanıcı isteği).
2) tasarim.json dosyasını yaz (biçim aşağıda). Büyük dosyayı parça parça düzenleyebilirsin (Edit).
3) Bash ile TAM OLARAK "node cizim.mjs tasarim.json" komutunu çalıştır (başında cd, sonunda && / | olmadan; Bash'te başka komut izinli değildir — ls, cat, python vb. reddedilir; dosyaları Read ile oku, Write/Edit ile yaz). kontrol/ klasörüne karakter sayfaları (6 poz), mekân önizlemeleri (pembe kesikli çizgi = zemin), nesneler (pembe dikdörtgen = karakter yeri) ve her sahnenin iki taslak karesi (a: ortası, b: sonu) çizilir; otomatik uyarılar yazılır.
4) PNG'lere Read ile BAK. Kontrol et: parçalar eklemlerde birleşiyor mu (kopuk/kayık parça yok), yüz doğru yöne (+x) bakıyor mu, karakter tanınıyor mu, oranlar doğru mu, pozlarda bozulma var mı; mekân zemin çizgisi karakterlerin bastığı yerle uyumlu mu; sahnelerde karakterler kadraj içinde, üst üste binmeden, yere basarak, olayı anlatacak şekilde duruyor mu; nesne boyutları karakterlere göre doğru mu.
5) Sorunları düzelt, tekrar çiz, tekrar bak. Karakter sayfaları ve tüm sahne kareleri iyi görünene kadar sürdür (genelde 3–6 tur). Uyarı kalmasın.
6) Bitince kısa bir özet yaz (tasarim.json zaten sonuçtur).
ÇİZİM KURALLARI
- Yalnız şu SVG öğeleri: path, circle, ellipse, rect, polygon, polyline, line, g. Öznitelikler: d, cx, cy, r, rx, ry, x, y, x1, y1, x2, y2, width, height, points, transform, fill, stroke, stroke-width, stroke-linejoin, stroke-linecap, opacity, fill-opacity, stroke-opacity, fill-rule, stroke-dasharray. Gradyan, filtre, metin, görsel YOK. Renkler #hex.
- UZUVLAR: dikdörtgen/kutu kullanma. Bacak ve kollar konik, yuvarlak uçlu path olsun (eklemde kalın, uca doğru incelir; diz/dirsek yuvarlak). Her uzvun üst ucu eklemin ~12 birim yukarısından başlasın ve eklem noktasına aynı renkte bir daire koy ki parçalar dönerken arada boşluk/köşe görünmesin. Dört ayaklıda arka_ust geniş bir but/uyluk şekli (gövdeyle kaynaşan), on_ust omuz-kol; pati yuvarlak ve hafif öne dönük. Gövde de kutu değil: göğüs, karın ve sırt eğrisi olan organik bir şekil.
- Görünüm: düz (flat) çizgi film; her şekilde koyu kontur (stroke-width 4–6, karakterin koyu tonunda), düz renk dolgu, 1–2 ton gölge/açık bölge. Sevimli ama gerçeğe yakın oranlar.
- Karakterlerin hepsi SAĞA bakar (yüz/burun +x). Yerel koordinat: x ileri, y AŞAĞI.
İSKELETLER ve ÖLÇÜLER (eklem noktaları sabittir; parçayı eklemden başlayarak çiz):
- insan: ${'{olcu_insan}'}
  parçalar: govde, bas, kol_ust, kol_alt (el dahil), bacak_ust, bacak_alt (ayak dahil). Kol ve bacak bir kez çizilir; uzak taraf için otomatik koyulaştırılır. Kıyafet, şapka, saç, bıyık bas/govde içinde.
  pozlar: dur, yuru, kos, konus, isaret, uzat, egil, el_salla, sasir, kizgin, uzgun, otur, sevin
- dortayak: ${'{olcu_dortayak}'}
  parçalar: govde, bas (boyun dahil), kuyruk, on_ust, on_alt (pati dahil), arka_ust (but/uyluk), arka_alt (pati dahil).
  pozlar: dur, yuru, kos, otur, yat, ulu, egil, kizgin, mutlu, uzgun, dik
- kus: ${'{olcu_kus}'}
  parçalar: govde, bas (gaga dahil), kanat, bacak (ayak dahil), kuyruk. pozlar: dur, yuru, uc, otur, egil, konus
- yuz (bas yerelinde): "goz": [{"x","y","r","renk","beyaz":true|false}] (göz kırpma otomatik; beyaz=false ise yalnız bebek), "kas": kaş SVG'si (ifadeye göre döner), "agiz_kapali" ve "agiz_acik" SVG'leri (konuşurken değişir). Gözü ve ağzı "bas" parçasına ÇİZME; yuz alanında ver.
- "olcek": karakterin boyu (insan 1 ≈ 330 birim boy; büyük hayvan 1.1–1.3, küçük 0.5–0.8; çocuk 0.75).
FORMAT: girdi.json'daki "format" 'dikey' ise video 1080×1920 (Shorts), 'yatay' ise 1920×1080 (YouTube); yatayda mekân genişliği en az 2400 olsun ve karakterler yan yana daha geniş (1500 birime kadar) yerleşebilir. cizim.mjs kareleri bu formatta çizer.
KAYITLI KARAKTERLER: girdi.json'da "hazir_karakterler" varsa onların parcalar/yuz/iskelet/olcek alanlarını AYNEN kopyala (kanalın seri karakterleridir, değiştirme); yalnızca sahnelerde kullan.
MEKÂNLAR: tuval genislik × 1920 (genislik 1400–2200; dikey kamera 1080 genişliği görür ve kaydırabilir). "zemin": karakterlerin ayaklarının bastığı y (öneri 1200–1300). Zeminin altı (y > zemin) yer/döşeme olmalı, boş kalmasın; gökyüzü/duvar en üstten başlar. "katmanlar": [{"derinlik":0.1,"svg":"…"}] — derinlik 0–1 arası katmanlar karakterlerin ARKASINDA (küçük değer uzakta, kamera kaydırırken daha az kayar); 1'den büyük (ör. 1.1) katman karakterlerin ÖNÜNDE (ön plandaki çimen, yaprak; az ve kenarda kullan). Tuvalin TAMAMINI doldur (0..genislik, 0..1920).
NESNELER (sahne eşyası): {"id","ad","arka":"svg","on":"svg"} — kendi (0,0) noktası zemine oturur (y negatif yukarı). "arka" karakterin arkasında (karakterin üstüne bastığı tabure, masa, vagonun iç duvarı), "on" önünde (kafes parmaklıkları, çit). Boyutu karakterlere göre düşün (insan ≈ 330×1.85 ≈ 610 birim boyunda görünür; karakterler sahnede 1.85 kat büyütülür, nesneler "olcek" ile).
SAHNE PLANI ("sahneler": senaryodaki HER sahne için AYNI SIRADA bir öğe):
{"mekan":"id","aktorler":[{"id","x","y":0,"yon":"sag|sol","poz","ifade":"normal|mutlu|kizgin|uzgun|sasir","hedef_x":null,"sure":null,"zipla":0,"gecikme":0,"olcek":null,"z":0}],"nesneler":[{"id","x","y":0,"olcek":1,"yon":"sag|sol"}],"kamera":{"tip":"genel|yakin|cok_yakin","hedef":"karakter id","kaydir":-1..1},"konusan":"id ya da boş"}
- x mekân koordinatında (0..genislik); y zeminden yukarı yükseklik (tabure/kafes tabanı üstünde durma). hedef_x verilirse karakter sahne boyunca oraya yürür (sure sn). "zipla": yükseklik (ör. 250): hedef_x ile birlikte verilirse karakter yay çizerek oraya ATLAR (çemberden atlama, dereden sıçrama; çemberi yolun ortasına ve atlama yüksekliğine koy); hedef_x olmadan yerinde zıplar. Hikâye bir eylem söylüyorsa (atladı, koştu, kaçtı, uçtu) karakteri durağan bırakma: hedef_x/zipla ile eylemi göster. z: büyük olan önde.
- Genel kamerada karakterler arası en fazla ~700 birim (ikisi de kadrajda olsun); konuşan karakteri karşısındakine döndür (yon). Konuşma ve duygu anlarında "yakin"; geniş anlatımda "genel"; ders/kapanışta karakter yalnız ve ferah mekânda.
- Sahneler arasında aynı mekânda karakterlerin yerleri tutarlı olsun (aynı kafes, aynı yer).
ÖRNEK TASARIMLAR (biçim ve kalite için; aynen kopyalama, hikâyeye göre çiz):
${JSON.stringify(ORNEK)}
tasarim.json BİÇİMİ: {"karakterler":[{"id","ad","iskelet","olcek","parcalar":{…},"yuz":{…}}],"mekanlar":[{"id","ad","genislik","zemin","katmanlar":[…]}],"nesneler":[…],"sahneler":[…]}`;

// iskelet ölçüleri tek kaynaktan (render/kukla/masal.mjs) okunur
let OLCU = null;
function tasarimSystem() {
  if (!OLCU) { const src = fs.readFileSync(path.join(__dirname, '..', 'render', 'kukla', 'masal.mjs'), 'utf8'); OLCU = {}; for (const k of ['insan', 'dortayak', 'kus']) { const m = src.match(new RegExp(k + ': \\{[\\s\\S]*?olcu: \'([^\']+)\'')); OLCU[k] = m ? m[1] : ''; } }
  return TASARIM_SYSTEM.replace('{olcu_insan}', OLCU.insan).replace('{olcu_dortayak}', OLCU.dortayak).replace('{olcu_kus}', OLCU.kus);
}
function tasarimGirdi(script, feedback, onceki, kutuphane, format) {
  return { format: format === 'yatay' ? 'yatay' : 'dikey', senaryo: { title: script.title, karakterler: script.karakterler, mekanlar: script.mekanlar, sahneler: script.scenes.map((s, i) => ({ no: i + 1, say: s.say, mekan: s.mekan, kimler: s.kimler, ne: s.ne, konusan: s.konusan })) },
    ...(kutuphane && kutuphane.length ? { hazir_karakterler: kutuphane } : {}), ...(onceki ? { onceki } : {}), ...(feedback ? { istek: feedback } : {}) };
}
function tasarimUser(script, feedback) {
  return `Senaryo girdi.json içinde (${script.scenes.length} sahne, ${script.karakterler.length} karakter, ${script.mekanlar.length} mekân).${feedback ? ` Önceki tasarım tasarim.json'da; kullanıcının isteği: "${feedback}". Yalnızca isteneni değiştir, sonra yine çizip kontrol et.` : ' "hazir_karakterler" varsa onları DEĞİŞTİRMEDEN tasarim.json\'a aynen koy.'} Çalışma düzenine uy: yaz → node cizim.mjs tasarim.json → PNG'lere bak → düzelt. Bu otomatik bir iştir: kimse soru yanıtlamaz, onay vermez; plan anlatıp durma, soru sorma — hemen girdi.json'u oku ve tasarim.json'u (bu klasöre, adı tam olarak tasarim.json) yazarak başla. Dosya büyükse önce karakterleri yaz, sonra Edit ile mekân, nesne ve sahneleri ekle. İş, tasarim.json bu klasörde geçerli JSON olarak durduğunda biter.`;
}
// tasarımı temizle (rsvg'ye gidecek SVG'ler render tarafında ayrıca süzülür)
function tasarimNormalize(j, script) {
  if (!j || !Array.isArray(j.karakterler) || !Array.isArray(j.sahneler)) throw new Error('Tasarım eksik (karakterler/sahneler yok)');
  const n = script.scenes.length; const sahneler = j.sahneler.slice(0, n); while (sahneler.length < n) sahneler.push({ ...(sahneler[sahneler.length - 1] || { mekan: (j.mekanlar[0] || {}).id, aktorler: [] }) });
  const cut = v => String(v || '').slice(0, 40000);
  return {
    karakterler: j.karakterler.slice(0, 8).map(c => ({ id: slug(c.id), ad: str(c.ad, 30), iskelet: ['insan', 'dortayak', 'kus'].includes(c.iskelet) ? c.iskelet : 'insan', olcek: Math.max(.3, Math.min(2.5, +c.olcek || 1)), parcalar: Object.fromEntries(Object.entries(c.parcalar || {}).map(([k, v]) => [k, cut(v)])), yuz: c.yuz || {} })),
    mekanlar: (j.mekanlar || []).slice(0, 8).map(p => ({ id: slug(p.id), ad: str(p.ad, 40), genislik: Math.max(1080, Math.min(4000, +p.genislik || 1600)), zemin: Math.max(600, Math.min(1800, +p.zemin || 1250)), katmanlar: (p.katmanlar || []).slice(0, 8).map(k => ({ derinlik: Math.max(0, Math.min(1.5, +k.derinlik || 0)), svg: cut(k.svg) })) })),
    nesneler: (j.nesneler || []).slice(0, 20).map(p => ({ id: slug(p.id), ad: str(p.ad, 30), arka: cut(p.arka), on: cut(p.on) })),
    sahneler: sahneler.map(s => ({ mekan: slug(s.mekan), aktorler: (s.aktorler || []).slice(0, 6).map(a => ({ ...a, id: slug(a.id) })), nesneler: (s.nesneler || []).slice(0, 10).map(x => ({ ...x, id: slug(x.id) })), kamera: s.kamera || { tip: 'genel' }, konusan: slug(s.konusan || '') })),
  };
}
/* ---------------- 3) video sonrası denetim (kareler Claude'a gösterilir) ---------------- */
const DENETIM_SYSTEM = `Sen bir çizgi film kalite kontrol uzmanısın. Sana kodla çizilmiş kısa bir hikâye videosunun her sahnesinden birer kare (sol üstte sahne numarası, soldan sağa, yukarıdan aşağı sıralı) ve sahnelerin anlatım metinleri verilir. Gorsel dosyasına Read ile bak.
Kontrol et: karakter kadraj dışında ya da yarısı kesik mi; karakterler üst üste binmiş mi; parçalar kopuk/bozuk mu (bacak gövdeden ayrı, baş yanlış yerde); karakter yere basıyor mu (havada/yerin içinde); nesneler (kafes, tabure, çember) karakterle uyumlu mu; anlatılan olay karede görünüyor mu (ör. "atladı" deniyorsa atlama var mı); konuşan karakter karşısındakine dönük mü; mekân boş/eksik mi.
Yalnızca gerçekten gördüğün sorunları yaz; küçük zevk farklarını yazma. Çıktın YALNIZCA şu JSON:
{"puan":0-100,"ozet":"tek cümle genel değerlendirme","sorunlar":[{"sahne":3,"sorun":"kısa tarif","oneri":"tasarımcıya düzeltme talimatı (somut: hangi karakter, hangi x/poz/kamera)"}]}`;
function denetimUser(script) { return `Sahneler:\n${script.scenes.map((s, i) => `${i + 1}. ${s.say}${s.ne ? ' [' + s.ne + ']' : ''}`).join('\n')}`; }
function denetimNormalize(j) { return { puan: Math.max(0, Math.min(100, Math.round(+j.puan || 0))), ozet: str(j.ozet, 300), sorunlar: (Array.isArray(j.sorunlar) ? j.sorunlar : []).slice(0, 16).map(x => ({ sahne: Math.round(+x.sahne) || 0, sorun: str(x.sorun, 200), oneri: str(x.oneri, 300) })).filter(x => x.sorun) }; }

module.exports = { DENETIM_SYSTEM, denetimUser, denetimNormalize, SENARYO_SYSTEM, senaryoPrompt, senaryoNormalize, tasarimSystem, tasarimGirdi, tasarimUser, tasarimNormalize };
