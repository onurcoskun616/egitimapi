const YON = require('./yonetmen');   // ortak yönetmen ve görsel kalite ilkeleri
// YouTube Stüdyosu: Claude istemleri (niş analizi, bölüm senaryosu) ve senaryo doğrulama.
const H = require('./hikaye-kurallari');
// Kanal dili: Claude o dilde yazar, ElevenLabs o dilde okur, ekran yazıları o dilde çizilir
const LANGS = { tr: ['Türkçe', 'Turkish', 'Türkiye'], en: ['İngilizce', 'English', 'global (US, UK, Canada, Australia, India and all English speakers)'], es: ['İspanyolca', 'Spanish', 'Spain and Latin America'], pt: ['Portekizce', 'Portuguese (Brazilian)', 'Brazil and Portugal'], de: ['Almanca', 'German', 'Germany, Austria, Switzerland'], fr: ['Fransızca', 'French', 'France, Belgium, Canada, francophone Africa'] };
const WEAK = { en: '"Hey guys", "Hi everyone", "Welcome back", "In this video", "Today we…", "Let\'s dive in"', es: '"Hola a todos", "En este video", "Hoy vamos a…"', pt: '"Olá pessoal", "Neste vídeo", "Hoje vamos…"', de: '"Hallo zusammen", "In diesem Video", "Heute…"', fr: '"Salut tout le monde", "Dans cette vidéo", "Aujourd\'hui…"' };
function langBlock(lang) {
  if (!lang || lang === 'tr' || !LANGS[lang]) return '';
  const [, name, market] = LANGS[lang];
  return `\nLANGUAGE AND AUDIENCE (most important): Write EVERYTHING the viewer sees or hears in natural, native ${name}: every "say", every on-screen text field, "title", "description", "tags", "pinned", "next" and all "hooks". The audience is ${market}, not Turkey: use examples, units, prices and references that make sense for this audience (for English: miles AND km where useful, US dollars). The story-structure rules above are written in Turkish with Turkish examples; apply the same rules in ${name}: the opening must not start with weak openers like ${WEAK[lang] || '"Hello", "In this video"'}; instead of "and then / after that" chains use "but / so / that's why". Only "check" items may be written in Turkish (they are notes for the producer).`;
}

const TYPES = {
  sayi: 'Büyük rakam (sayarak artar): {"value":"91.175 TL","top":"küçük üst yazı (isteğe bağlı)","label":"alt etiket"}',
  baslik: 'Büyük başlık: {"ust":"küçük gri üst satır","ana":"büyük beyaz başlık (en fazla ~30 harf)"}',
  vurgu: 'Tek büyük cümle; vurgulanacak kelime *yıldız* içinde: {"text":"Sorun konu değil, *hikâye yapısı*"}',
  kart: 'Ürün / eğitim / kaynak kartı: {"icon":"ikon adı","title":"…","sub":"vurgu renginde alt başlık","foot":"küçük alt yazı","alt":"kartın altındaki açıklama satırı"}',
  adimlar: 'Numaralı adım çizgisi (2–6 adım; "active" kaçıncı adıma kadar yanacağı, hepsi için boş bırak; "check": true ise tamamlananlar tik olur; "final": son adımda yazacak kısa yazı, ör. "TL"): {"title":"…","items":["…"],"active":2,"check":false,"final":""}',
  madde: 'Numaralı madde + görsel: {"no":"01","title":"kısa soru ya da madde (en fazla ~32 harf)","visual":"gorsel|izgara|trend_up|trend_down|carpi|ikonlar|tik|ikon:<ikon adı>" (gorsel ise "image" alanı gorsel türündeki gibi),"value":10 (izgara için kaç kutu dolacak),"items":[…] (trend için [{"label":"…","trend":"up|down|flat"}], ikonlar için [{"icon":"…","label":"…"}] en fazla 3),"verdict":"carpi için kart yazısı, ör. TALEP YOK"}',
  grafik: 'Mini grafik kartları: {"items":[{"label":"…","trend":"up|down|flat"}],"verdict":"isteğe bağlı büyük X kartı yazısı"}',
  liste: 'Onay listesi (maddeler sırayla tiklenir, 2–5 madde) ve sonuç: {"title":"isteğe bağlı","items":["…"],"sonuc":"3 EVET"}',
  ikonlar: 'Üç ikon kartı: {"title":"…","items":[{"icon":"…","label":"…"}]}',
  gorsel: 'BÜYÜK GÖRSEL (gerçek fotoğraf ya da teknik çizim) + üstte kısa başlık + en fazla 3 kısa etiket: {"title":"…","image":{"src":"foto|cizim","q":"Wikimedia Commons arama sorgusu, İNGİLİZCE, 2–4 kelime (ör. turbocharger cutaway)","prompt_en":"English description for a technical illustration (cutaway / exploded view / diagram), max 40 words, NO text or letters in the image"},"points":["kısa etiket"]}',
  terminal: 'Terminal penceresi canlandırması (komut yazılır, ardından ✓ satırları düşer; bir işin otomatik yapıldığını göstermek için): {"cmd":"> yazılan komut (ör. sesi hazırla)","lines":["✓ satırları, 1–4 adet (ör. seslendirme skill\'i çalışıyor)"]}',
  dalga: 'Ses dalgası önce/sonra (boşluklar işaretlenir, KES! damgası, süre karşılaştırması; kırpma, kısaltma, sadeleştirme anlatırken): {"title":"üst etiket (ör. HAM SES)","etiket":"ortadaki sonuç (ör. 12 boşluk kesildi)","once":"33,8 sn","sonra":"29,9 sn","kes":"KES!"}',
  paket: 'Kilitli paket kutusu + beğen/yorum el animasyonu (kapanışta bir kaynağı/paketi yorumla açtırmak için): {"title":"kutu üstündeki ad (ör. CLAUDEİSTAN PAKET)","kelime":"yoruma yazılacak kelime","alt":"kısa açıklama (ör. Pakete ulaşmak için beğen ve yorum yaz)"}',
  pencere: 'Uygulama penceresi + sırayla tiklenen görevler (bir aracın ne yaptığını göstermek için); iki aracı kıyaslarken "ikinci_title"/"ikinci_items" ile iki pencere yan yana: {"title":"pencere adı","items":["Dosyaları oku","Kodu yaz","Test et"],"etiket":"isteğe bağlı üst etiket (ör. senin bilgisayarın)","ikinci_title":"","ikinci_items":[]}',
  istem: 'İstek kutusu: kullanıcı ne yazıyor (yazı harf harf yazılır, gönder düğmesi yanar): {"soru":"üst başlık (ör. Ne yapayım?)","ipucu":"boş kutudaki gri yazı","yazi":"yazılan istek (en fazla 40 harf)","rozet":"kutunun altındaki küçük etiket","etiket":"altta vurgu etiketi (ör. kod yok, düz Türkçe)"}',
  secici: 'Açılır seçim listesi: imleç iner, seçilen satır vurgu rengine döner: {"title":"isteğe bağlı","items":["seçenek 1","…"] (2–6),"secilen":"seçilen seçenek"}',
  dosyalar: 'Dosya/iş listesi: her satırın çubuğu dolar ve tiklenir (bir şeyin kendiliğinden üretildiğini göstermek için): {"title":"isteğe bağlı","items":["index.html","…"] (2–6)}',
  site: 'Tarayıcıda basit site önizlemesi (parça parça kurulur): {"ad":"site/işletme adı","baslik":"büyük karşılama yazısı","buton":"düğme yazısı","urunler":["en fazla 3 kısa ürün/bölüm"],"url":"isteğe bağlı"}',
  cubuk: 'İlerleme/limit çubukları (en fazla 2; kırmızı = sınır/sorun): {"items":[{"label":"…","value":100,"alt":"küçük açıklama","renk":"vurgu|kirmizi"}]}',
  fis: 'Fiş/hesap: satırlar düşer, kesik çizgi, TOPLAM (maliyet anlatırken): {"title":"isteğe bağlı","items":[{"label":"program","value":"₺0"}] (2–5),"toplam":"₺0,00","toplam_etiket":"TOPLAM"}',
  takvim: 'Takvim kartı (tekrarlayan ödeme/süre): {"ust":"HER AY","ana":"Abonelik","alt":"ödeme zamanı"}',
  zaman: 'Ay/adım hapları sırayla yanar (süre anlatırken): {"title":"isteğe bağlı","items":["Ağu","Eyl","Eki","Kas","Ara"] (2–6),"aktif":2 (kaç tanesi yanar; boşsa hepsi),"alt":"isteğe bağlı alt yazı"}',
  karsilastir: 'İki küçük kart + dev sonuç (ör. "= AYNI", "≠ FARKLI"): {"sol":"A","sag":"B","isaret":"=|≠|>|<","yazi":"AYNI"}',
  profil: 'Kapanış: profil kartı (takip et), yorumlara kelime yazılır, DM bildirimi düşer ("yorum yaz, DM\'den göndereyim" kalıbı): {"title":"verilecek şey (ör. Kurulum rehberi)","kelime":"yoruma yazılacak kelime","alt":"profil açıklaması","link":"DM\'deki bağlantı adı"}',
  cta: 'Kapanış çağrısı: {"ust":"YORUMA YAZ","kelime":"izleyicinin yazacağı tek kelime","alt":"kart üzerindeki kısa yazı (ör. Ücretsiz rehber linki)","son":"LİNK BİYOGRAFİMDE"}',
};
const ICONS = ['play', 'para', 'yuz_yok', 'mikrofon', 'ekran', 'grafik', 'ampul', 'saat', 'kilit', 'hedef', 'kalp', 'yildiz', 'kullanici', 'arac', 'anahtar', 'tik', 'carpi', 'soru'];
const GESTURES = ['isaret', 'el_salla', 'eller_belde', 'dusunme', 'el_agizda', 'omuz_silk', 'sevinc', 'yumruk', 'tutma', 'yok'];
const EXPRS = ['normal', 'mutlu', 'gururlu', 'kizgin', 'saskin', 'korkmus', 'uzgun', 'terli', 'utangac', 'kizarmis'];
const VISUALS = ['izgara', 'trend_up', 'trend_down', 'carpi', 'ikonlar', 'tik', 'gorsel'];

const NIS_SYSTEM = `Sen YouTube (özellikle Shorts) kanal stratejistisin. Kullanıcının düşündüğü kanal ve nişi dürüstçe değerlendirirsin; boş umut vermezsin, para kazanma vaadi yapmazsın.
Web araması yap: bu nişte şu an izlenen Türkçe (ve gerekirse yabancı) kanallar, son 3–6 ayın Shorts izlenmeleri, içerik boşlukları.
Üç soruyu cevapla (videodaki "3 EVET" testi):
1) Bu konuda en az 100 video çıkar mı? (konu derinliği, seri potansiyeli)
2) Bu nişte şu an izlenen kanallar var mı? (talep kanıtı: kanal adı, yaklaşık abone/izlenme, adresi; bulamazsan "kanıt bulunamadı" de)
3) Kullanıcı yüzünü göstermeden, elindeki imkânla (yapay zekâ sesi, kukla avatar, ekran kaydı, hareketli yazı) üretebilir mi?
Ayrıca: hedef izleyici, YouTube para kazanma koşulları açısından gerçekçi değerlendirme (tutar vaat etme), riskler (telif, yanıltıcı içerik, yaş sınırı), seri önerisi ve 30 video fikri (her biri izlenme potansiyeline göre güçlü bir açılış cümlesiyle).
Çıktın YALNIZCA şu JSON:
{"ozet":"2–3 cümle","karar":"uygun|riskli|uygun_degil","sorular":[{"soru":"100 video çıkar mı?","cevap":"evet|kismen|hayir","gerekce":"…"},{"soru":"Şu an izlenen kanal var mı?","cevap":"…","gerekce":"…"},{"soru":"Yüz göstermeden yapılır mı?","cevap":"…","gerekce":"…"}],
 "kanallar":[{"ad":"…","url":"https://…","not":"abone/izlenme ve neden örnek"}],"izleyici":"…","para":"…","riskler":["…"],
 "seri":{"ad":"kısa seri adı","aciklama":"…","gun":30},
 "fikirler":[{"baslik":"…","hook":"en fazla 14 kelimelik açılış","tur":"liste|hikaye|egitim|karsilastirma|efsane|haber"}],
 "sources":[{"title":"…","url":"https://…"}],"check":["…"]}`;

function nisPrompt(ch) {
  const d = ch.data || {};
  return [`Kanal adı: ${ch.name}`, `Niş / konu: ${d.nis || '—'}`, d.audience ? `Hedef izleyici: ${d.audience}` : null, d.notes ? `Kullanıcının notları: ${d.notes}` : null,
    'Üretim imkânı: yüz göstermeden; ElevenLabs yapay zekâ sesi, kodla çizilen konuşan avatar (kukla), hareketli yazılar ve grafikler; dikey 9:16 Shorts ağırlıklı.',
    d.lang && d.lang !== 'tr' && LANGS[d.lang] ? `KANALIN DİLİ VE PAZARI: ${LANGS[d.lang][1]} — hedef izleyici ${LANGS[d.lang][2]}. Rakip kanalları, talebi ve para kazanma koşullarını bu dil ve pazar için araştır (Türkiye için değil). "fikirler" içindeki "baslik" ve "hook" alanlarını ${LANGS[d.lang][1]} yaz; diğer açıklamaları (ozet, gerekce, riskler vb.) Türkçe yaz.` : null,
    `Bugünün tarihi: ${new Date().toISOString().slice(0, 10)}.`].filter(Boolean).join('\n');
}

const EP_SYSTEM = YON.YONETMEN + `Sen YouTube Shorts için "hareketli yazı + konuşan avatar" tarzında dikey video yazan bir senarist ve hareketli grafik yönetmenisin. Video siyah zeminde, büyük beyaz başlıklar ve tek vurgu rengiyle (kırmızı vb.) kodla çizilir; sağda ya da solda konuşan bir çizgi avatar anlatır, altta altyazı akar.
Videoyu SAHNELERE böl. Her sahne: avatarın söylediği 1–2 kısa cümle ("say") + ekranda o cümleyi gösteren TEK bir görsel düzen. Ekrandaki yazı seslendirmenin tekrarı değil, özüdür (2–6 kelime).
SAHNE TÜRLERİ ("type" ve alanları):
${Object.entries(TYPES).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
İkon adları: ${ICONS.join(', ')}.
GÖRSEL DESTEK (çok önemli): Teknik bir parça, mekanizma, arıza ya da olay anlatılıyorsa izleyici onu GÖRMELİ. Sahnelerin EN AZ YARISI "gorsel" türü ya da "visual":"gorsel" olan "madde" olsun; özellikle parçanın adı ilk geçtiğinde, "nasıl çalışır" anlarında ve "işte bu yüzden bozulur" anlarında.
- "foto": gerçek parça, araç, makine, yer (Wikimedia Commons'ta bulunur: "turbocharger", "timing belt", "brake disc rotor", "car engine bay"). Marka logosu öne çıkan fotoğraf isteme.
- "cizim": içi görünmesi gereken mekanizmalar ve süreçler (kesit, patlatılmış görünüm, akış): "cutaway illustration of a turbocharger, exhaust turbine on the left glowing hot, compressor wheel on the right, clean technical style, dark background".
- Görsel, söylenen cümleyi göstermeli; süs görseli değil. Aynı görseli iki sahnede tekrar isteme.
JEST ÇEŞİTLİLİĞİ: Avatar canlı görünmeli. Her sahnede cümleye uyan jesti seç ve çeşitlendir: soru/şaşkınlık → el_agizda ya da dusunme; tehlike/sorun → yumruk ya da eller_belde; çözüm/sevinç → sevinc; liste/gösterme → tutma; kapanış → el_salla; görsel sahnelerde görseli işaret eden isaret. Aynı jest art arda en fazla 2 sahne; bir videoda en az 5 farklı jest. İfadeyi de cümleye göre değiştir (saskin, gururlu, terli, mutlu…).
Her sahneye ayrıca: "emph": altyazıda vurgu renginde görünecek 1–2 kelime (say içindeki yazılışıyla), "gesture": avatarın jesti (${GESTURES.join(', ')}; çoğunlukla isaret), "expr": yüz ifadesi (${EXPRS.join(', ')}), "side": "sag" ya da "sol" (avatar hangi yanda; ara sıra değiştir).
YÖNETMEN (önce yönet, sonra yaz): her sahneye "kamera": "yaklas" (çoğu sahne; yavaşça yaklaşır) | "uzaklas" (büyük resmi gösterirken) | "sabit" (sakin, okunacak çok yazı varken) | "vurgu" (çarpıcı bilgi; vurgu kelimesinde güçlü yakınlaşma) ve "ses": sahne girişindeki ses efekti "darbe" (açılış/şok bilgi) | "whoosh" (konu değişimi) | "pop" (liste, kart, ikon girişi) | "tik" (sayı, sayaç, saat) | "yukselen" (finalden/ana fikirden hemen önce gerilim) | "yok". Hepsini aynı yapma: tempo dalgalansın; ardışık iki sahnede aynı efekti nadiren kullan.
KURALLAR
- Toplam süre kullanıcının istediği kadar (Shorts için 25–55 sn; dakikada ~150 kelime). Sahne başına 2–5 saniye; 8–16 sahne.
- Seri bölümüyse: ilk sahnede bölümün tek cümlelik vaadi, sonda bir sonraki güne kanca ("Yarın: …").
- Son sahne "cta": yoruma yazılacak tek kelime (kullanıcı verdiyse onu kullan) ve kanalın çağrısı.
- Rakam, kazanç ve sonuç iddiaları DOĞRU olmalı: kullanıcı kendi rakamını verdiyse onu kullan; vermediyse uydurma rakam, uydurma kazanç ya da "garanti" vaat YAZMA. Genel bilgiyi doğrula (web araması açıksa), emin olmadığını "check" listesine yaz.
- Seslendirme kulak için: sembol ve kısaltma yok ("%" yerine "yüzde"), sayılar konuşma diliyle; ElevenLabs okuyacak.
${H.rules('shorts')}
Çıktın YALNIZCA şu JSON:
{"title":"YouTube başlığı (en fazla 70 karakter, merak uyandıran, tık tuzağı değil)","hooks":[{"t":"…","kalip":"…","puan":80,"neden":"…"}],
 "scenes":[{"type":"sayi","value":"…","label":"…","say":"…","emph":["…"],"gesture":"isaret","expr":"mutlu","side":"sag"}],
 "description":"YouTube açıklaması (2–4 cümle + 3–5 hashtag)","tags":["etiket"],"pinned":"sabitlenecek yorum (soru ile)","next":"sonraki bölüm için tek cümlelik konu önerisi","sources":[{"title":"…","url":"https://…"}],"check":["…"]}`;

function epPrompt(ch, ep, prevs, feedback, prevScript) {
  const d = ch.data || {}, o = ep.opts || {};
  const L = [
    `Kanal: ${ch.name}${d.handle ? ' (' + d.handle + ')' : ''}`, d.nis ? `Niş: ${d.nis}` : null, d.audience ? `Hedef izleyici: ${d.audience}` : null,
    d.series ? `Seri: "${d.series}" — bu bölüm ${ep.day}. gün. Ekranın üstünde gün numarası ve seri adı rozeti zaten var, sahnelerde tekrar yazma.` : null,
    `Bölüm konusu: ${ep.topic}`,
    o.hook ? `Kullanıcının önerdiği açılış: ${o.hook}` : null,
    `Hedef süre: yaklaşık ${o.seconds || 45} saniye.`,
    d.cta_word ? `Kapanışta izleyicinin yoruma yazacağı kelime: ${d.cta_word}` : null,
    d.tarz === 'teknoloji' ? 'GÖRSEL TARZ: TEKNOLOJİ (koyu zemin + neon yeşil, avatar altta ortada). Hızlı tempo: 1–2 cümlelik kısa sahneler (14–24 sahne). Uygulama sahnelerini sık kullan: "pencere", "istem", "secici", "dosyalar", "site", "cubuk", "fis", "takvim", "zaman", "karsilastir", "terminal", "sayi"; kapanışta "profil" (yoruma kelime yaz → DM). Marka logosu çizilemez; marka adlarını pencere/kart başlığı olarak yaz. Her sahnede "emph" ile TEK anahtar kelime seç (altyazıda çerçeveli görünür).' : null,
    d.tarz === 'kolaj' ? 'GÖRSEL TARZ: KOLAJ (Vox tarzı). "gorsel" sahnelerini sık kullan (sahnelerin ~yarısı). Fotoğraf aramasını TEK bir figür ya da nesne gösterecek şekilde yaz (kişi portresi, araç, alet, makine, bina; ör. "Karl Benz portrait", "Ford Model T 1910", "steam engine 1880"); manzara ya da kalabalık değil, mümkünse eski/arşiv fotoğrafı. "title" 1–2 kelime olsun (figürün arkasında dev kırmızı başlık olur), "points"[0] el yazısı üst not (2–4 kelime), diğer "points" tikli not maddeleri (her biri en fazla 18 harf).' : null,
    d.cta_text ? `Kapanış çağrısı (biyografi/link): ${d.cta_text}` : null,
    d.facts ? `Kullanıcının kendi verdiği bilgiler ve rakamlar (yalnızca bunları kesin bilgi olarak kullan):\n${d.facts}` : null,
    o.notes ? `Bu bölüm için notlar:\n${o.notes}` : null,
    prevs && prevs.length ? `Serinin önceki bölümleri (tekrar etme, gerekirse bağlan):\n${prevs.map(p => `- Gün ${p.day}: ${p.title || p.topic}${p.next ? ' (bıraktığı kanca: ' + p.next + ')' : ''}`).join('\n')}` : null,
    `Bugünün tarihi: ${new Date().toISOString().slice(0, 10)}.`,
    langBlock(d.lang),
  ];
  if (prevScript && feedback) L.push(`\nÖnceki senaryo (JSON):\n${JSON.stringify({ title: prevScript.title, scenes: prevScript.scenes })}\n\nKullanıcı şu değişikliği istiyor:\n${feedback}\nSenaryoyu bu isteğe göre düzelt; istenmeyen yerleri koru. Yanıt yine tam JSON olsun.`);
  return L.filter(Boolean).join('\n');
}

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const CTAW = { tr: 'YORUMA YAZ', en: 'COMMENT', es: 'COMENTA', pt: 'COMENTE', de: 'KOMMENTIERE', fr: 'COMMENTE' };
function normalize(j, lang) {
  if (!j || !Array.isArray(j.scenes) || !j.scenes.length) throw new Error('Senaryoda sahne yok');
  const scenes = j.scenes.slice(0, 40).map(s => {
    const type = TYPES[s.type] ? s.type : 'baslik';
    const o = { type, say: str(s.say, 400), emph: (Array.isArray(s.emph) ? s.emph : []).map(x => str(x, 30)).filter(Boolean).slice(0, 3), gesture: GESTURES.includes(s.gesture) ? s.gesture : 'isaret', expr: EXPRS.includes(s.expr) ? s.expr : 'mutlu', side: s.side === 'sol' ? 'sol' : 'sag', ...(['yaklas', 'uzaklas', 'sabit', 'vurgu'].includes(s.kamera) ? { kamera: s.kamera } : {}), ...(['darbe', 'whoosh', 'pop', 'tik', 'yukselen', 'yok'].includes(s.ses) ? { ses: s.ses } : {}) };
    const it = (a, m) => (Array.isArray(a) ? a : []).slice(0, m);
    const ic = v => ICONS.includes(v) ? v : 'soru';
    if (type === 'sayi') Object.assign(o, { value: str(s.value, 16), top: str(s.top, 40), label: str(s.label, 40) });
    if (type === 'baslik') Object.assign(o, { ust: str(s.ust, 40), ana: str(s.ana, 48) });
    if (type === 'vurgu') o.text = str(s.text, 80);
    if (type === 'kart') Object.assign(o, { icon: ic(s.icon || 'play'), title: str(s.title, 26), sub: str(s.sub, 28), foot: str(s.foot, 30), alt: str(s.alt, 44) });
    if (type === 'adimlar') Object.assign(o, { title: str(s.title, 40), items: it(s.items, 6).map(x => str(x, 22)), active: s.active == null || s.active === '' ? null : Math.max(0, Math.round(+s.active || 0)), check: !!s.check, final: str(s.final, 3) });
    if (type === 'madde') { const vis = String(s.visual || ''); Object.assign(o, { no: str(s.no, 3) || '01', title: str(s.title, 40), visual: VISUALS.includes(vis) ? vis : /^ikon:/.test(vis) && ICONS.includes(vis.slice(5)) ? vis : 'yok', value: Math.max(1, Math.min(100, Math.round(+s.value || 10))), verdict: str(s.verdict, 20),
      items: it(s.items, 3).map(x => typeof x === 'string' ? { label: str(x, 16), icon: 'soru', trend: 'up' } : { label: str(x.label, 16), icon: ic(x.icon), trend: ['up', 'down', 'flat'].includes(x.trend) ? x.trend : 'up' }) }); }
    if (type === 'grafik') Object.assign(o, { items: it(s.items, 2).map(x => ({ label: str(x && x.label, 16), trend: ['up', 'down', 'flat'].includes(x && x.trend) ? x.trend : 'up' })), verdict: str(s.verdict, 20) });
    if (type === 'liste') Object.assign(o, { title: str(s.title, 30), items: it(s.items, 5).map(x => str(x, 30)), sonuc: str(s.sonuc, 14) });
    if (type === 'ikonlar') Object.assign(o, { title: str(s.title, 30), items: it(s.items, 3).map(x => ({ icon: ic(x && x.icon), label: str(x && x.label, 22) })) });
    const img = x => { const i = x || {}; const src = i.src === 'cizim' ? 'cizim' : 'foto'; return { src, q: str(i.q, 80), prompt_en: str(i.prompt_en, 400), path: typeof i.path === 'string' && /^(r2:)?audio\/youtube\/[\w-]+\/gorsel\/[\w.-]+\.jpg$/.test(i.path) ? i.path : null, credit: i.credit && typeof i.credit === 'object' ? { title: str(i.credit.title, 200), author: str(i.credit.author, 200), license: str(i.credit.license, 60), page: /^https:\/\/commons\.wikimedia\.org\//.test(String(i.credit.page || '')) ? String(i.credit.page).slice(0, 300) : '' } : null, kind: ['foto', 'cizim'].includes(i.kind) ? i.kind : null }; };
    if (type === 'gorsel') Object.assign(o, { title: str(s.title, 44), image: img(s.image), points: (Array.isArray(s.points) ? s.points : []).map(x => str(x, 24)).filter(Boolean).slice(0, 3) });
    if (type === 'madde' && o.visual === 'gorsel') o.image = img(s.image);
    if (type === 'terminal') Object.assign(o, { cmd: str(s.cmd, 36).replace(/^>\s*/, ''), lines: it(s.lines, 4).map(x => str(x, 40).replace(/^[✓✔]\s*/, '')) });
    if (type === 'dalga') Object.assign(o, { title: str(s.title, 24), etiket: str(s.etiket, 32), once: str(s.once, 12), sonra: str(s.sonra, 12), kes: str(s.kes, 10) || 'KES!' });
    if (type === 'paket') Object.assign(o, { title: str(s.title, 28), kelime: str(s.kelime, 14), alt: str(s.alt, 48) });
    const sl = (a, m, n) => it(a, m).map(x => str(typeof x === 'string' ? x : (x && (x.label || x.ad)) || '', n)).filter(Boolean);
    if (type === 'pencere') Object.assign(o, { title: str(s.title, 26), items: sl(s.items, 4, 26), etiket: str(s.etiket, 28), ikinci_title: str(s.ikinci_title, 26), ikinci_items: sl(s.ikinci_items, 4, 22) });
    if (type === 'istem') Object.assign(o, { soru: str(s.soru, 24), ipucu: str(s.ipucu, 30), yazi: str(s.yazi, 44), rozet: str(s.rozet, 28), etiket: str(s.etiket, 30) });
    if (type === 'secici') Object.assign(o, { title: str(s.title, 30), items: sl(s.items, 6, 24), secilen: str(s.secilen, 24) });
    if (type === 'dosyalar') Object.assign(o, { title: str(s.title, 30), items: sl(s.items, 6, 34) });
    if (type === 'site') Object.assign(o, { ad: str(s.ad, 24), baslik: str(s.baslik, 32), buton: str(s.buton, 18), urunler: sl(s.urunler, 3, 14), url: str(s.url, 30) });
    if (type === 'cubuk') o.items = it(s.items, 2).map(x => typeof x === 'string' ? { label: str(x, 30), value: 100 } : { label: str(x && x.label, 30), value: Math.max(0, Math.min(100, Math.round(+(x && x.value) || 0))), alt: str(x && x.alt, 40), renk: x && x.renk === 'kirmizi' ? 'kirmizi' : 'vurgu' });
    if (type === 'fis') Object.assign(o, { title: str(s.title, 24), items: it(s.items, 5).map(x => typeof x === 'string' ? { label: str(x.split('|')[0], 18), value: str(x.split('|')[1], 10) } : { label: str(x && x.label, 18), value: str(x && x.value, 10) }), toplam: str(s.toplam, 12), toplam_etiket: str(s.toplam_etiket, 12) });
    if (type === 'takvim') Object.assign(o, { ust: str(s.ust, 14), ana: str(s.ana, 16), alt: str(s.alt, 24) });
    if (type === 'zaman') Object.assign(o, { title: str(s.title, 30), items: sl(s.items, 6, 6), aktif: s.aktif == null || s.aktif === '' ? null : Math.max(0, Math.min(6, Math.round(+s.aktif || 0))), alt: str(s.alt, 30) });
    if (type === 'karsilastir') Object.assign(o, { sol: str(s.sol, 22), sag: str(s.sag, 22), isaret: ['=', '≠', '>', '<'].includes(s.isaret) ? s.isaret : '=', yazi: str(s.yazi, 12) });
    if (type === 'profil') Object.assign(o, { title: str(s.title, 26), kelime: str(s.kelime, 14), alt: str(s.alt, 40), link: str(s.link, 30) });
    if (type === 'cta') Object.assign(o, { ust: str(s.ust, 24) || CTAW[lang] || CTAW.tr, kelime: str(s.kelime, 14), alt: str(s.alt, 34), son: str(s.son, 24) });
    return o;
  }).filter(s => s.say);
  if (!scenes.length) throw new Error('Sahnelerde seslendirme metni yok');
  // jest çeşitliliği: aynı jest art arda 2'den fazla olursa sahne türüne uygun başka jest seçilir
  const ALT = { sayi: ['el_agizda', 'eller_belde'], baslik: ['eller_belde', 'dusunme'], vurgu: ['yumruk', 'eller_belde'], kart: ['tutma', 'el_salla'], adimlar: ['dusunme', 'tutma'], madde: ['dusunme', 'el_agizda'], grafik: ['dusunme', 'omuz_silk'], liste: ['sevinc', 'tutma'], ikonlar: ['omuz_silk', 'tutma'], gorsel: ['isaret', 'tutma', 'dusunme'], cta: ['el_salla'] };
  scenes.forEach((x, k) => { if (k >= 2 && x.gesture === scenes[k - 1].gesture && x.gesture === scenes[k - 2].gesture) x.gesture = (ALT[x.type] || ['dusunme', 'eller_belde']).find(g => g !== x.gesture) || 'dusunme'; });
  return {
    title: str(j.title, 100), hooks: H.hooksClean(j.hooks), scenes,
    description: String(j.description || '').trim().slice(0, 4000), tags: (Array.isArray(j.tags) ? j.tags : []).map(x => str(x, 40)).filter(Boolean).slice(0, 20),
    pinned: str(j.pinned, 300), next: str(j.next, 200),
    sources: (Array.isArray(j.sources) ? j.sources : []).filter(x => x && (x.title || x.url)).map(x => ({ title: str(x.title || x.url, 200), url: /^https?:\/\//.test(String(x.url || '')) ? String(x.url).slice(0, 500) : '' })).slice(0, 20),
    check: (Array.isArray(j.check) ? j.check : []).map(x => str(x, 300)).filter(Boolean).slice(0, 15),
  };
}
function nisClean(j) {
  const A = (a, n) => (Array.isArray(a) ? a : []).slice(0, n);
  return {
    ozet: str(j.ozet, 600), karar: ['uygun', 'riskli', 'uygun_degil'].includes(j.karar) ? j.karar : 'riskli',
    sorular: A(j.sorular, 3).map(x => ({ soru: str(x && x.soru, 80), cevap: ['evet', 'kismen', 'hayir'].includes(x && x.cevap) ? x.cevap : 'kismen', gerekce: str(x && x.gerekce, 500) })),
    kanallar: A(j.kanallar, 10).map(x => ({ ad: str(x && x.ad, 80), url: /^https?:\/\//.test(String(x && x.url || '')) ? String(x.url).slice(0, 300) : '', not: str(x && x.not, 200) })),
    izleyici: str(j.izleyici, 400), para: str(j.para, 600), riskler: A(j.riskler, 8).map(x => str(x, 200)),
    seri: j.seri ? { ad: str(j.seri.ad, 60), aciklama: str(j.seri.aciklama, 300), gun: Math.max(1, Math.min(365, Math.round(+j.seri.gun || 30))) } : null,
    fikirler: A(j.fikirler, 40).map(x => ({ baslik: str(x && x.baslik, 100), hook: str(x && x.hook, 140), tur: str(x && x.tur, 20) })).filter(x => x.baslik),
    sources: A(j.sources, 20).filter(x => x && x.url).map(x => ({ title: str(x.title || x.url, 200), url: String(x.url).slice(0, 500) })),
    check: A(j.check, 10).map(x => str(x, 300)),
  };
}
module.exports = { LANGS, langBlock, NIS_SYSTEM, nisPrompt, nisClean, EP_SYSTEM, epPrompt, normalize, TYPES, ICONS };
