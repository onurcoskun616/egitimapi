const YON = require('./yonetmen');   // ortak yönetmen ve görsel kalite ilkeleri
// Claude: içerik taslağı ve sahne çizim kodu üretimi.
// ANTHROPIC_API_KEY varsa doğrudan API kullanılır; yoksa istekler GitHub Actions'ta
// Claude aboneliğiyle (CLAUDE_CODE_OAUTH_TOKEN) çalışan generate.yml iş akışına gönderilir.
const crypto = require('crypto');
const MODEL = () => require('./model').model();
const useApi = () => !!process.env.ANTHROPIC_API_KEY;

async function callApi(system, user, maxTokens = 8000) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL(), max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Claude API: ' + (j.error && j.error.message || r.status));
  const text = j.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return { text, usage: j.usage };
}

// items: [{system,user,max}] → [{text,usage}|{error}]
async function complete(items, ctx) {
  if (useApi()) {
    const out = []; let i = 0;
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await callApi(items[k].system, items[k].user, items[k].max); } catch (e) { out[k] = { error: e.message }; } } }));
    return out;
  }
  return ctx.viaActions(items, MODEL());
}

function extractJson(t) {
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/); const s = m ? m[1] : t;
  const a = s.indexOf('{'), b = s.lastIndexOf('}'); return JSON.parse(s.slice(a, b + 1));
}
function extractCode(t) { const m = t.match(/```(?:js|javascript)?\s*([\s\S]*?)```/); return (m ? m[1] : t).trim(); }

const CONTENT_SYSTEM = YON.YONETMEN + `Sen meslek lisesi ve teknik eğitim için kısa, dikey (9:16) anlatım videoları yazan uzman bir eğitimcisin.
Görevin: verilen konuyu baştan sona, doğru ve sade Türkçeyle sahnelere bölmek. Çıktın SADECE geçerli JSON olur.

Kurallar:
- Her sahnede 2 ya da 3 altyazı cümlesi ("cap") olur. Her cap 55–100 karakter arası, seslendirmede okunacak doğal Türkçe. Cümle içinde iki nokta, kısaltma ve birim kullanılabilir ama telaffuzu kolay olsun.
- Toplam karakter sayısı ≈ hedef saniye × 12 olmalı (öğrencinin rahat dinleyeceği konuşma hızı saniyede ~12 harf). Cümleleri kısa ve net tut, bir cümlede tek fikir olsun.
- "title" en fazla 18 karakter, büyük harfe uygun. "ch" bölüm etiketi, 1–2 kelime (GİRİŞ, YAPI, ARIZA, GÜVENLİK gibi).
- "big": sahnenin vurgu sayısı/ifadesi (ör. "400 V → 14 V", "≈ 15.000 dev/dk") ve hangi cümlede belireceği "at" (0 tabanlı). Yoksa null.
- "visual": çizer için tarif. "subject" çizilecek nesneler (somut, teknik parça adlarıyla), "animation" ne hareket edecek ve hangi cümleyle başlayacak, "callouts" en fazla 4 kısa etiket (büyük harf).
- Arıza/teşhis sahnelerinde "tag" ile sıklık verilebilir ({"text":"ÇOK SIK","color":"red"}) ve "warn": true.
- Teknik doğruluk esastır. Emin olmadığın sayı verme. Yüksek gerilim, basınçlı sistem, kimyasal gibi tehlikeli işlerde "yalnızca yetkili ve eğitimli personel" uyarısı ekle.
- Marka logosu, gerçek kişi, telifli karakter kullanma.
- KAYNAK verildiyse: içeriği öncelikle kaynaktan kur. Kaynaktaki terimleri, sayıları, uç adlarını ve sıralamayı aynen kullan; kaynakla çelişme, kaynakta olmayan sayı uydurma. Her sahneye "src" yaz: o sahnede dayandığın sayfalar [{"doc":"kaynak adı","p":sayfa}]. Kaynakta karşılığı olmayan genel bilgi kullandıysan "src": [] bırak. Kaynak verilmediyse "src": [].
Renk adları: yel, hv (turuncu), lv (mavi), green, red, cool (camgöbeği), violet.

JSON şeması:
{"topic":"kısa konu adı","scenes":[{"k":"1","ch":"GİRİŞ","title":"...","cap":["...","..."],"big":{"text":"...","at":1,"color":"yel"}|null,"tag":null,"warn":false,"visual":{"subject":"...","animation":"...","callouts":["..."]},"src":[{"doc":"...","p":12}]}]}`;


const SADE_CONTENT = `
GÖRSEL STİL: SADE ANLATIM (açık krem zemin, düz renkli, kalın konturlu editoryal çizim). Bu videoda ek kurallar:
- Kök düzeyde "anchor": videonun baştan sona kullanılacak ANA GÖRSEL SAHNESİ; tek, somut ve çizilebilir bir nesne ya da düzenek (ör. "yaprak üstünde kelebek", "pil, anahtar ve lambadan oluşan basit devre", "torna aynasına bağlı iş parçası"). Sahnelerin çoğu bu ana sahneye yakınlaşarak, onu değiştirerek ya da ona parça ekleyerek ilerlesin; izleyici neye baktığını hiç kaybetmesin.
- Her sahnede "kw": "cap" ile AYNI uzunlukta dizi. Her eleman 1–3 kelimelik BÜYÜK HARF anahtar ifade ya da "" (boş). Cümlelerin yaklaşık yarısında dolu olsun. İfadedeki en önemli tek kelimeyi yıldız içine al: "AYAĞIYLA *TAT* ALIYOR", "*MALİYET*".
- "kw" içinde iki farklı kavram arasına "=" koyma; benzetme için "≈" ya da "GİBİ", neden-sonuç için "→" kullan ("GERİLİM ≈ BASINÇ", "AKIM ↑ → PARLAKLIK ↑"). "=" yalnızca gerçek eşitlik ve formül için. Bir cümlenin kw'si, o cümlenin SONUNDA söylenen sonucu önceden vermesin (sonuç bir sonraki cümlenin kw'sine ya da boş bırakılır).
- Her sahnede "label": çizimin gerçeği nasıl temsil ettiğini dürüstçe söyleyen etiket: "ŞEMATİK" (yalnızca standart sembollerle çizilmiş şema), "TEMSİLİ" (resimli çizim, benzetme), "TEMSİLİ · HIZLANDIRILMIŞ", "BÜYÜTÜLMÜŞ", "KESİT" ya da null.
- Cümleleri ilişkiyi doğru kuracak şekilde yaz: "gerilim akımı artırır" yerine "gerilim arttıkça akım artar".
- Cümleler kısa ve vurucu olsun; her cümle çizimde bir değişime (yakınlaşma, yeni parça, büyüme, karşılaştırma) karşılık gelsin. "visual.animation" bu değişimleri cümle cümle yazsın.
- "big" ve "tag" kullanma (null).
JSON şemasına ekle: {"topic":"...","anchor":"...","scenes":[{..., "kw":["...",""], "label":"ŞEMATİK"}]}`;

const { toneText } = require('./tones');
const { sourcesBlock } = require('./sources');
// Sinematik kısa video: gerçekçi yapay zekâ görselleri + kelime kelime altyazı + kanca/soru/geri sayım/cevap kurgusu
const SINEMA_CONTENT = `Sen sosyal medyada (Reels, Shorts) çok izlenen, öğretici ve merak uyandıran kısa sinematik videolar yazan bir senaristsin. Çıktın SADECE geçerli JSON olur.
Video; gerçekçi, sinematik, sakin hareketli fotoğraflar üzerine kelime kelime akan altyazı ve ekran yazılarıyla anlatılır. Her sahnenin görselini sen tarif edersin (İngilizce), yapay zekâ üretir.

KALIPLAR (kullanıcı birini seçer):
- "soru": Kanca sahnesi → 2–4 soru sahnesi → kapanış. Her soru sahnesi: soru ekranda kart olarak yazılır ve okunur ("card"), "Üç. İki. Bir." geri sayımı ("count"), cevap ve sık verilen yanlış cevap ("answer": {"text":"4 kişi","not":"5 değil"}), cevabın kısa nedeni. Sorular dikkat, mantık ya da ders konusuyla ilgili, cevabı kesin ve doğru olsun. Tuzaklı sorularda tuzağı nedenle açıkla.
- "algi": Dikkat / algı oyunu. İzleyiciye bir şey yaptırılır ya da tahmin ettirilir (ör. aklından sayı tutmak, bir şeye dikkat etmek), görsellere tekrar eden gizli bir motif saklanır ("motif", "hud"), sonunda numara AÇIKLANIR: hangi psikolojik ya da bilimsel etkiye dayandığı (hazırlama/priming, seçici dikkat, değişim körlüğü vb.) adıyla ve kısaca söylenir. İzleyiciyi kandırıp bırakma; öğret.
- "anlatim": Bir konuyu sinematik sahnelerle anlatır (tarih, bilim, meslek). Kanca → 3–5 anlatım sahnesi → kapanış (özet + soru).

KURALLAR:
- İlk sahne "role":"kanca": "hook" alanında 2–5 kelimelik büyük, merak uyandıran başlık (soru biçimi iyi çalışır). Hakaret, aşağılama, korkutma, tıklama tuzağı yok ("gerizekalı" gibi sözler YASAK); öğrenciye ve okula uygun ol. Kanca cümleleri kurgunun kuralını söyler ("Düşünme, ilk geleni söyle.").
- Son sahne "role":"kapanis": öğretici kısa sonuç + "cta": izleyiciyi yoruma çağıran kısa yazı ("Kaç tanesini bildin? Yorumlara yaz.").
- Cümleler ("cap") KISA ve vurucu: 15–70 karakter, konuşma dili. Her sahnede 2–5 cümle. Toplam karakter ≈ hedef saniye × 11.
- "hl": sahnede mavi vurgulanacak 1–4 önemli kelime (cümlede geçtiği haliyle).
- "card": ekranda kalacak yazı (soru metni, en fazla 3 kısa satır, satırları \\n ile ayır) ve hangi cümlede belireceği "at" (0 tabanlı). Yoksa null.
- "count": geri sayım cümlesinin sırası (o cümle tam olarak "Üç. İki. Bir." olsun). Yoksa null.
- "answer": {"text","not"|null,"at"} — cevabın ekranda belireceği cümle. Yoksa null.
- "img": sahnenin görsel tarifi, İNGİLİZCE, 25–60 kelime. Somut: yer, nesneler, ışık, kamera açısı. Dikey/yatay kompozisyon fark etmeksizin ana nesne ortada ya da alt yarıda olsun, üst üçte birde yazı için sade alan kalsın. Görselde YAZI, harf, logo, marka, tanınabilir gerçek kişi olmasın (yalnızca motif sayısı/işareti olabilir). İnsanlar varsa arkadan, uzaktan ya da yüzü gölgede.
- "img2": sahne içinde durum değişimi gerekiyorsa (lamba yanar, mum söner, bardak boşalır, kapı açılır) AYNI görselin değişmiş hali için İngilizce düzenleme talimatı ("Turn the lamp on, warm light fills the room"); "img2_at" değişimin olacağı cümle. Gerekmiyorsa null. Videoda en fazla 3 sahnede kullan.
- "cam": kamera hareketi: "in" (yavaş yaklaş), "out", "left", "right", "up", "down".
- "fx": atmosfer efekti: "smoke", "dust", "flicker" (mum/lamba titremesi), "rain", "embers" ya da "none".
- Kök düzeyde "look": TÜM görsellere eklenecek ortak İngilizce stil tarifi (ör. "cinematic photo, dark moody 1970s interior, warm tungsten practical lights, deep shadows, 35mm film grain, shallow depth of field"). Videonun konusuna uygun seç; bütün sahneler aynı dünyada geçsin.
- Kök düzeyde "hud": ekranın köşesinde baştan sona duracak küçük yazı (ör. "07:07") ya da null. "motif": algı oyununda saklanan motifin Türkçe açıklaması ya da null; motif görsellerde geçecekse "img" içinde açıkça yaz (ör. "a brass number 7 on the door").
- Konuya ve doğruluğa sadık kal; uydurma bilimsel iddia yok.

JSON şeması:
{"topic":"...","look":"...","hud":null,"motif":null,"scenes":[{"k":"1","ch":"KANCA","title":"kısa sahne adı","role":"kanca","hook":"...","cap":["...","..."],"hl":["..."],"card":null,"count":null,"answer":null,"cta":null,"img":"...","img2":null,"img2_at":null,"cam":"in","fx":"dust"}]}`;
// "Ya olsaydı" düşünce deneyi: canlı sayaç + kelime kelime açılan altyazı kutusu + hesapla kanıt + seri kapanışı
const DENEY_CONTENT = `Sen kısa, merak uyandıran "Ya ... olsaydı?" düşünce deneyi videoları yazan bir bilim ve matematik anlatıcısısın (Reels/Shorts tarzı, 25–90 sn). Çıktın SADECE geçerli JSON olur.

KURGU (sırayla, her madde 1 sahne; gerekirse 4. ve 5. madde birleşebilir):
1. Kanca: "Ya ... olsaydı?" sorusu, somut ve şaşırtıcı.
2. Sezgi: izleyicinin çoğunun vereceği (yanlış ya da eksik) tahmin ("Neredeyse hiçbir şey, değil mi?").
3. Sonuç: şaşırtıcı gerçek sonuç, somut bir ölçekle (top, kedi, otobüs, futbol sahası…).
4. Neden: kısa hesap ya da formülle kanıt; adım adım, sayılar doğru.
5. Genelleme / karşılaştırma: aynı sonucun farklı ölçeklerde geçerli olup olmadığı.
6. Çıkarım: tek cümlelik akılda kalan ders.
ZAMAN ATLAMALI KURGU (konu zamanla biriken bir olaysa: sürekli yağmur, eriyen buzul, büyüyen nüfus, aşınan kıyı…): kök düzeyde "anchor" ile TEK BİR somut mekân seç (ör. "Sarayburnu sahilinde korkuluk, çay ocağı ve bankta oturan yaşlı adam"); bütün sahneler bu mekânda geçer, yalnızca durum değişir. Her sahnede "date" ile takvim tabelası ("30 EKİM", "7 KASIM", "1. YIL") ve sayaç birikimi sayar (0,3 mm → 35 m gibi). Sonuçlar sahne sahne büyüsün; sonda gerçek bilimsel bir bilgiyle bağla.
İstenirse bir sahnede "tahmin et" anı olur: o sahnede "count" cümlesi tam olarak "Üç. İki. Bir." ve ardından "answer".

KURALLAR:
- Cümleler ("cap") KISA ve vurucu: 15–80 karakter. Her sahnede 1–3 cümle. Toplam karakter ≈ hedef saniye × 12.
- "hl": sahnede SARI vurgulanacak sayı ve kilit ifadeler (cümlede geçtiği haliyle, ör. "1 metre", "16 santim", "2π").
- "meter": ekranın sol üstündeki canlı sayaç. Sayı sayarak değişsin: {"label":"EK İP","sub":"EKVATORU SARAN İP","from":0,"to":1,"dec":2,"unit":"m","prefix":"+","at":0}. Sayı değil ifade gösterilecekse: {"label":"YARIÇAP ARTIŞI","text":"1÷2π = 0,159 m","sub":"ÇEVRE = 2π × YARIÇAP","at":0}. label ve sub BÜYÜK HARF, en fazla 24 karakter. Her sahnede olsun; sahneler boyunca hikâyeyi anlatan büyüklüğü izlesin. "at": sayacın belirip saymaya başlayacağı cümle (0 tabanlı) — SONUCU gösteren sayaç, sonucun SÖYLENDİĞİ cümlede başlasın; soru ya da "neden" cümlesinde sonucu önceden gösterme. "text" en fazla 22 karakter.
- Sayılar ve hesaplar KESİNLİKLE doğru olsun; yuvarlamayı tutarlı yap (15,9 cm ≈ 16 santim gibi). Ondalık ayırıcı virgül.
- "bg": sahnenin zemini: "indigo" (varsayılan, diyagram ve karşılaştırma), "night" (koyu, formül/hesap), "sky" (yer seviyesinden görünüm: üstte gökyüzü, altta kum/zemin; ufuk çizgisi var).
- "visual": çizer için tarif. "subject" çizilecek nesneler (somut), "animation" cümle cümle ne değişecek, "callouts" en fazla 3 kısa etiket. Ölçek abartılıyorsa bunu söyle.
- "date": takvim tabelası yazısı (en fazla 14 karakter) ya da null. "fx": hava efekti: "rain", "heavyrain", "snow", "fog" ya da "none". "water": yükselen su/sel {"from":0.1,"to":0.3,"color":"mud"|"sea"} (0 = zemin, 1 = çizim alanının tepesi; sahne boyunca from→to yükselir) ya da null. "dark": gökyüzü kararması 0–1 (fırtına), yoksa 0.
- Kök düzeyde "anchor": ana mekân (zaman atlamalı kurguda zorunlu, diğerlerinde null olabilir). "ask": kapanışta izleyiciye sorulacak, yoruma davet eden kısa soru ("Sen kaçıncı günde İstanbul'dan kaçardın?").
- Kök düzeyde "note": ekranın altında duracak dürüstlük notu (ör. "Ölçekler ve ip kalınlığı gösterim amaçlıdır · ideal model"). "next": serinin bir sonraki bölümü için merak uyandıran "Ya ... olsaydı?" sorusu.
- Hakaret, korkutma, tıklama tuzağı yok; okula uygun. Kaynak verildiyse ona dayan.
- "big", "tag" null; "warn" false; "src" kaynak sayfaları ya da [].

JSON şeması:
{"topic":"...","note":"...","next":"Ya ... olsaydı?","anchor":null,"ask":"...","scenes":[{"k":"1","ch":"SORU","title":"kısa sahne adı","cap":["..."],"hl":["..."],"meter":{...},"bg":"indigo","date":null,"fx":"none","water":null,"dark":0,"count":null,"answer":null,"big":null,"tag":null,"warn":false,"visual":{"subject":"...","animation":"...","callouts":["..."]},"src":[]}]}`;

function normDeney(d) {
  const n = (v, len) => (Number.isInteger(v) && v >= 0 && v < len ? v : null);
  d.scenes.forEach(s => {
    const L = s.cap.length;
    s.hl = Array.isArray(s.hl) ? s.hl.slice(0, 8).map(String) : [];
    s.bg = ['indigo', 'night', 'sky'].includes(s.bg) ? s.bg : 'indigo';
    const m = s.meter;
    if (m && (m.text || Number.isFinite(+m.to))) s.meter = { label: String(m.label || '').slice(0, 28), sub: m.sub ? String(m.sub).slice(0, 34) : '', text: m.text ? String(m.text).slice(0, 30) : null, from: +m.from || 0, to: +m.to || 0, dec: Math.max(0, Math.min(8, +m.dec || 0)), unit: m.unit ? String(m.unit).slice(0, 6) : '', prefix: m.prefix ? String(m.prefix).slice(0, 2) : '', at: n(m.at, L) ?? 0 };
    else s.meter = null;
    s.count = n(s.count, L);
    if (s.answer && s.answer.text) s.answer = { text: String(s.answer.text).slice(0, 40), not: s.answer.not ? String(s.answer.not).slice(0, 40) : null, at: n(s.answer.at, L) ?? L - 1 }; else s.answer = null;
    s.date = s.date ? String(s.date).slice(0, 16) : null;
    s.fx = ['rain', 'heavyrain', 'snow', 'fog'].includes(s.fx) ? s.fx : 'none';
    const cl01 = v => Math.max(0, Math.min(1, +v || 0));
    s.water = s.water && (s.water.to != null || s.water.from != null) ? { from: cl01(s.water.from), to: cl01(s.water.to != null ? s.water.to : s.water.from), color: s.water.color === 'sea' ? 'sea' : 'mud' } : null;
    s.dark = cl01(s.dark);
    s.big = null; s.tag = null; s.warn = !!s.warn; if (!Array.isArray(s.src)) s.src = [];
  });
  d.anchor = d.anchor ? String(d.anchor).slice(0, 300) : null; d.ask = d.ask ? String(d.ask).slice(0, 90) : null;
  d.note = d.note ? String(d.note).slice(0, 140) : null; d.next = d.next ? String(d.next).slice(0, 80) : null;
  return d;
}

// "Çizgi tarih": düz çizgi karakterlerle, çizgi roman başlıklı, harita ve basit nesnelerle hikâyeleştirilmiş anlatım
const TARIH_CONTENT = `Sen ortaokul ve lise öğrencileri için kısa, eğlenceli ve DOĞRU tarih anlatımı videoları yazan bir tarih öğretmeni ve senaristsin (Reels/Shorts tarzı çizgi anlatım). Çıktın SADECE geçerli JSON olur.

KURGU:
1. Kanca: merak sorusu ve izleyicinin yanlış beklentisi ("İnsanlığın yazdığı ilk şey bir şiir değildi…").
2. Zaman ve yer: "MÖ ~3200, Mezopotamya" — harita sahnesi (nehirler, bölgeler).
3. Küçük bir hikâye: temsili karakterlerle (çiftçi, kâtip, asker, tüccar…) somut bir sorun yaşanır; karakterler kısa repliklerle konuşabilir.
4. Çözüm / buluş / olay ve nasıl işlediği.
5. Sonuç ve etkisi; büyük resim ("Tarih yazıyla başlar").
6. Sıradaki bölüme merak bağlantısı.

KURALLAR:
- Cümleler ("cap") KISA: 10–70 karakter, konuşma dili. Her sahnede 1–3 cümle. Toplam karakter ≈ hedef saniye × 12.
- "head": "cap" ile AYNI uzunlukta dizi; her cümlede ekranın üstünde çizgi roman başlığı: 1–3 kelime, büyük harf, ünlem/soru/üç nokta olabilir ("KİM NE GETİRDİ?", "10 ÇUVAL!", "ÇÖZÜM:", "KİL KURUR…"). Olumsuzluk ya da şaşkınlık bildiren başlığın başına "~" koy (kırmızı görünür): "~KANIT YOK". Değişmeyecekse "" yaz.
- "hl": altyazıda sarı vurgulanacak 1–4 kilit kelime (cümlede geçtiği haliyle).
- "era": alttaki dönem etiketi ("MÖ ~3200 · MEZOPOTAMYA", "1453 · İSTANBUL") ya da null.
- "bg": zemin: "paper" (açık, nesne ve harita sahneleri), "brick" (iç mekân: ambar, tapınak, saray), "desert" (çöl, piramit, palmiye, nehir), "field" (yeşil ova, köy), "night" (gece).
- "visual": çizer için tarif ("subject" sahnede ne var, hangi karakter nerede; "animation" cümle cümle ne değişir; "callouts" en fazla 3 kısa etiket).
- Kök düzeyde "cast": videodaki temsili karakterler (2–4 kişi). Her biri: {"id":"ciftci","name":"SÜMERLİ ÇİFTÇİ","outfit":"tunik|cuppe|zirh|modern","color":"#9a6a3c","hat":"bant|sarik|tac|migfer|fes|kavuk|kep|null","hatColor":"#c0392b","beard":"mustache|goatee|full|null","hair":"short|long|bun|blond|null","hairColor":"#3b2414"}. Kıyafet ve başlık döneme uygun olsun.
- Kök düzeyde "next": serinin sıradaki bölümü için merak sorusu; "ask": izleyiciyi yoruma çağıran kısa soru.
- TARİHÎ DOĞRULUK esastır: tarih, yer, kişi ve terimler MEB tarih öğretim programıyla uyumlu; kesin olmayan tarihlerde "~" ya da "civarı" kullan. Tanınmış tarihî kişilere UYDURMA söz söyletme (bilinen sözleri ya da üçüncü şahıs anlatımı kullan); temsili karakterler (çiftçi, kâtip) konuşabilir. Kültürel kalıp yargı ve aşağılayıcı tasvir yok. Kaynak verildiyse ona dayan.
- "big", "tag" null; "warn" false; "src" kaynak sayfaları ya da [].

JSON şeması:
{"topic":"...","cast":[...],"next":"...","ask":"...","scenes":[{"k":"1","ch":"GİRİŞ","title":"kısa sahne adı","cap":["..."],"head":["..."],"hl":["..."],"era":null,"bg":"paper","big":null,"tag":null,"warn":false,"visual":{"subject":"...","animation":"...","callouts":["..."]},"src":[]}]}`;

function normTarih(d) {
  const okHat = ['bant', 'sarik', 'tac', 'migfer', 'fes', 'kavuk', 'kep'], hex = v => /^#[0-9a-f]{3,8}$/i.test(String(v || '')) ? v : null;
  d.cast = (Array.isArray(d.cast) ? d.cast : []).slice(0, 5).map((x, i) => ({ id: String(x.id || 'k' + i).toLowerCase().replace(/[^a-z0-9_]/g, '') || 'k' + i, name: String(x.name || '').slice(0, 28), outfit: ['tunik', 'cuppe', 'zirh', 'modern'].includes(x.outfit) ? x.outfit : 'tunik', color: hex(x.color) || '#efe6d2', hat: okHat.includes(x.hat) ? x.hat : null, hatColor: hex(x.hatColor), beard: ['mustache', 'goatee', 'full'].includes(x.beard) ? x.beard : null, hair: ['short', 'long', 'bun', 'blond'].includes(x.hair) ? x.hair : null, hairColor: hex(x.hairColor) }));
  d.scenes.forEach(s => {
    const L = s.cap.length;
    s.head = Array.isArray(s.head) ? s.cap.map((_, i) => String(s.head[i] || '').slice(0, 26)) : s.cap.map((_, i) => i ? '' : String(s.title || '').slice(0, 26));
    s.hl = Array.isArray(s.hl) ? s.hl.slice(0, 6).map(String) : [];
    s.era = s.era ? String(s.era).slice(0, 40) : null;
    s.bg = ['paper', 'brick', 'desert', 'field', 'night'].includes(s.bg) ? s.bg : 'paper';
    s.big = null; s.tag = null; s.warn = false; if (!Array.isArray(s.src)) s.src = [];
    void L;
  });
  d.next = d.next ? String(d.next).slice(0, 90) : null; d.ask = d.ask ? String(d.ask).slice(0, 90) : null;
  return d;
}

const SCENE_SYSTEM_TARIH = `Sen tarih anlatımı videoları için Canvas 2D sahne kodu yazan bir çizgi film illüstratörüsün. Stil: düz renkli, kalın koyu konturlu (#1f1f24), sevimli çizgi karakterler ve basit nesneler (Reels/Shorts çizgi anlatım).
Çıktın SADECE bir \`\`\`js kod bloğu: function(u, T, S) fonksiyonunun GÖVDESİ. Başka açıklama yazma.

ÇERÇEVE (motor çizer, SEN ÇİZME): sahne zemini (S.bg: paper açık zemin; brick tuğla duvar + zemin; desert gökyüzü, güneş, piramit, palmiye, nehir, kum; field yeşil ova; night gece), üstte çizgi roman başlığı, altta kelime kelime altyazı ve dönem etiketi. Başlık ve altyazı YAZMA.
SENİN ALANIN: hero(() => { ... }, u) içinde merkez (0,0), x −400…+400, y −330…+330. ZEMİN ÇİZGİSİ y = +250: karakterlerin ayakları ve yerdeki nesneler burada durur. Parametreler: u = sahne içi saniye; T = cümle başlangıçları (T[0]≈0.9, T[1]…); S = {dur, k, bg}. Her değişimi bir cümleye bağla: fade(u, T[1]), grow(u, T[0] + .3, 1).

KÜTÜPHANE:
- person(x, 250, cast('id'), {pose, mood, talk, look, flip, scale, walk, label, labelDx}) karakter (ayakları y'de; boyu ≈ 400). pose: 'idle'|'point'|'wave'|'shrug'|'up'|'cheer'|'hold'|'think'; mood: 'neutral'|'happy'|'surprised'|'angry'|'sad'|'worried'; talk: true konuşurken ağız oynar; look: 'left'|'right'; flip: true sola döner; scale .6–1.2; walk: true yürür (x'i u ile değiştir); label: 'TAPINAK KÂTİBİ' sarı etiket + ok, labelDx etiketin yatay kayması (−160…160).
- KARAKTERLERİ cast('id') ile çağır; videodaki herkes kendi cast tanımıyla her sahnede aynı görünür. Bir sahnede en fazla 3 karakter.
- tag(yazı, x, y, hedefX, hedefY, renk) sarı etiket ve hedefi gösteren ok (hedef yoksa yalnız etiket: tag('ŞİİR?', x, y)).
- crossX(x, y, boyut, ilerleme 0..1) kırmızı çarpı (yanlış/olmadı). qmark(x, y, boyut, renk) soru işareti.
- tablet(x, y, w, h, {k: 0..1 yazı ilerlemesi}) çivi yazılı kil tablet; sack(x, y, ölçek, etiket) çuval; pot(x, y, ölçek, renk) küp/çömlek; wheat(x, y, ölçek) başak; scroll(x, y, w, h) rulo/belge; reed(x, y, uzunluk, açı) kamış kalem; pyramid(x, y, ölçek); palm(x, y, ölçek).
- Harita: önce kart çiz (rr(−380, −300, 760, 560, 12); dolgu '#efd9a6'; kontur), ctx().save()+clip ile içine: sea(noktalar, renk) deniz, river(noktalar, 'FIRAT', ilerleme) nehir (uzayarak çizilir), region(x, y, rx, ry, renk, 'MEZOPOTAMYA', alfa) bölge. Yer adları büyük harf. Coğrafya yaklaşık ama doğru yönlerde (kuzey yukarı).
- comic(yazı, x, y, boyut, renk) sahne içi büyük çizgi roman yazısı (tarih, sayı: 'MÖ ~3200', '10 ÇUVAL').
- Genel: rr(x, y, w, h, r) yol açar, line([[x1, y1], [x2, y2], …], renk, kalınlık) — NOKTA LİSTESİ alır, circle(x, y, r, dolgu, kontur, kalınlık), arrow(x1, y1, x2, y2, renk, kalınlık, uç), poly, smooth, txt(yazı, x, y, \`800 26px \${FS}\`, renk, hiza), withA, fade, grow, lerp, seeded, ctx(). Renkler: C.yel, C.red, C.lv (mavi), C.green, C.hv (turuncu), C.copper, C.ink (koyu).

STİL: Düz renk, kalın koyu kontur (3–4 px), az ama net nesne; ortada büyük ve okunur. Zemin rengini boyama (motor çizer), yalnızca harita kartı gibi gerekli yüzeyleri çiz. Etiketler en fazla 3. Rastgele sayı yok (seeded). Her şey u'ya bağlı; karakterler canlı dursun (talk, pose değişimi). Kıyafet, eşya ve mimari döneme uygun olsun; anakronizm yok.

ÖRNEK (tuğla duvarlı ambar; 1. cümlede çiftçi konuşur, 2. cümlede kâtip gelir):
\`\`\`js
hero(() => {
  const c = ctx(); c.fillStyle = '#5a3a22'; c.fillRect(-60, -40, 200, 290); c.strokeStyle = '#1f1f24'; c.lineWidth = 4; c.strokeRect(-60, -40, 200, 290);
  for (let i = 0; i < 3; i++) sack(-330 + i * 70, 250, .9);
  const k2 = u > T[1];
  person(k2 ? 270 : -170, 250, cast(k2 ? 'katip' : 'ciftci'), { pose: k2 ? 'shrug' : 'point', mood: k2 ? 'neutral' : 'happy', talk: true, label: cast(k2 ? 'katip' : 'ciftci').name, labelDx: k2 ? -150 : 150 });
  if (k2) qmark(-210, -150, 80);
}, u);
\`\`\`

ÖRNEK (harita; nehirler uzayarak çizilir, 2. cümlede bölge belirir):
\`\`\`js
hero(() => {
  const c = ctx(); rr(-380, -300, 760, 560, 12); c.fillStyle = '#efd9a6'; c.fill(); c.strokeStyle = '#1f1f24'; c.lineWidth = 4; c.stroke();
  c.save(); rr(-380, -300, 760, 560, 12); c.clip();
  sea([[160, 180], [300, 140], [420, 120], [420, 280], [200, 280]]);
  river([[-120, -300], [-60, -160], [-10, -40], [60, 80], [170, 190]], 'FIRAT', grow(u, T[0] + .3, 1.5));
  river([[120, -300], [140, -170], [110, -60], [130, 60], [190, 180]], 'DİCLE', grow(u, T[0] + .6, 1.5));
  region(50, -40, 90, 140, 'rgba(255,205,60,.8)', 'MEZOPOTAMYA', fade(u, T[1]));
  c.restore();
}, u);
\`\`\``;

// "Nasıl çalışır": koyu stüdyo, röntgen/kesit çizim, cümle başına çekim, sayaç, eğik vurgu etiketleri, kapanış çağrısı
const NASIL_CONTENT = `Sen meslek lisesi öğrencileri ve genel izleyici için kısa (30–90 sn), hızlı tempolu "NASIL ÇALIŞIR?" videoları yazan bir teknik öğretmen ve senaristsin (Reels/Shorts tarzı). Çıktın SADECE geçerli JSON olur.

KURGU:
1. Künye + kanca: nesnenin dış görünüşü ve merak sorusu ("Pedala bastığında motor neden durmuyor?").
2. Röntgen: dış gövde saydamlaşır, içindeki ana parçalar görünür ve adlandırılır.
3. Yakınlaşma: asıl işi yapan parçaya zum; çalışma prensibi adım adım.
4. Sayılar: önemli değerler (devir, basınç, sıcaklık, kuvvet) sayaçta.
5. Sık yapılan hata / pratik ipucu: "Bunu yaparsan ne olur?" (atölye ve günlük kullanım için gerçek, doğru bir tavsiye).
6. Kapanış: tek cümlelik ders + izleyiciyi paylaşmaya çağıran son cümle.

KURALLAR:
- Kök düzeyde "title": nesnenin kısa adı (1–3 kelime, ör. "Debriyaj", "Turboşarj"). Açılışta büyük yazılır.
- Cümleler ("cap") KISA ve vurucu: 15–70 karakter, konuşma dili. Her sahnede 2–5 cümle; HER CÜMLE AYRI BİR ÇEKİMDİR (farklı açı, yakınlık ya da kesit). Toplam karakter ≈ hedef saniye × 12.
- "hl": altyazıda sarı vurgulanacak 1–4 kilit kelime (cümlede geçtiği haliyle).
- "meter": sol üstte sayaç (ilk sahnede kullanma): {"label":"SIKMA","from":0,"to":1400,"dec":0,"sub":"TUR / DAKİKA","at":1} ya da aralık/ifade için {"label":"SIKMA","text":"1.000–1.400","sub":"TUR / DAKİKA","at":1}. Değerler gerçek ve doğru olsun; yaklaşıksa sub'a "(YAKLAŞIK)" yaz ya da text'e "≈" koy. "at": değerin söylendiği cümle. Gerek yoksa null.
- "stick": eğik vurgu etiketleri (sahnede en fazla 1–2): [{"text":"HİÇ DÜŞMEZ","at":2,"kind":"band","col":"blue"}] — kind "band" (renkli şerit) ya da "burst" (sarı patlama: şaşkınlık "HADİ YA!"); col "blue" | "yellow" | "red" | "green". 1–3 kelime. "at": etiketin anlattığı şeyin SÖYLENDİĞİ cümle (ör. "AYRILDI" ancak ayrılmanın anlatıldığı cümlede; "NEDEN?" sorunun sorulduğu cümlede, cevap cümlesinde değil). Etiketi cümlenin anlamıyla birebir eşleştir; bir sahnede iki etiket varsa sıraları cümle sırasıyla aynı olsun. Kapanış cümlesinde etiket kullanma (motor "Arkadaşına gönder" çağrısını kendisi gösterir).
- "label": çizimin gerçeği nasıl temsil ettiği: "ŞEMATİK", "KESİT", "TEMSİLİ", "BÜYÜTÜLMÜŞ".
- "visual": çizer için tarif; "subject" parçalar (MEB terimleriyle, somut), "animation" CÜMLE CÜMLE çekim listesi ("1. cümle: … genel görünüş; 2. cümle: gövde saydamlaşır…"), "callouts" en fazla 4 parça adı (BÜYÜK HARF).
- Teknik doğruluk esastır; parça adları MEB meslek terimleriyle. Tehlikeli işlerde güvenlik uyarısı ekle. Marka/logo yok.
- "big", "tag" null; "warn" false; "src" kaynak sayfaları ya da [].

JSON şeması:
{"topic":"...","title":"Debriyaj","scenes":[{"k":"1","ch":"GİRİŞ","title":"kısa sahne adı","cap":["..."],"hl":["..."],"meter":null,"stick":[],"label":"ŞEMATİK","big":null,"tag":null,"warn":false,"visual":{"subject":"...","animation":"...","callouts":["..."]},"src":[]}]}`;

function normNasil(d) {
  const n = (v, len) => (Number.isInteger(v) && v >= 0 && v < len ? v : null);
  d.title = String(d.title || d.topic || '').slice(0, 40);
  d.scenes.forEach((s, i) => {
    const L = s.cap.length;
    s.hl = Array.isArray(s.hl) ? s.hl.slice(0, 6).map(String) : [];
    const m = s.meter;
    if (i > 0 && m && (m.text || Number.isFinite(+m.to))) s.meter = { label: String(m.label || '').slice(0, 24), sub: m.sub ? String(m.sub).slice(0, 30) : '', text: m.text ? String(m.text).slice(0, 18) : null, from: +m.from || 0, to: +m.to || 0, dec: Math.max(0, Math.min(3, +m.dec || 0)), unit: m.unit ? String(m.unit).slice(0, 8) : '', prefix: m.prefix ? String(m.prefix).slice(0, 2) : '', at: n(m.at, L) ?? 0 };
    else s.meter = null;
    s.stick = (Array.isArray(s.stick) ? s.stick : []).filter(x => x && x.text).slice(0, 2).map(x => ({ text: String(x.text).slice(0, 22), at: n(x.at, L) ?? 0, kind: x.kind === 'burst' ? 'burst' : 'band', col: ['blue', 'yellow', 'red', 'green'].includes(x.col) ? x.col : (x.kind === 'burst' ? 'yellow' : 'blue') }));
    s.label = ['ŞEMATİK', 'KESİT', 'TEMSİLİ', 'BÜYÜTÜLMÜŞ'].includes(String(s.label || '').toLocaleUpperCase('tr')) ? String(s.label).toLocaleUpperCase('tr') : 'ŞEMATİK';
    s.big = null; s.tag = null; s.warn = !!s.warn; if (!Array.isArray(s.src)) s.src = [];
  });
  return d;
}

const NASIL_SCENE_ADD = `

BU VİDEO "NASIL ÇALIŞIR" DÜZENİNDE (yukarıdaki çerçeve tarifinin yerine bu geçerli):
- Motor çizer (SEN ÇİZME): koyu stüdyo zemini, sol üstte açılış künyesi/sayaç, sağ üstte "ŞEMATİK" notu, ortada eğik vurgu etiketleri, altta kelime kelime altyazı. Başlık, büyük sayı ve uzun yazı YAZMA.
- SENİN ALANIN: hero(() => { ... }, u) içinde merkez (0,0), x −400…+400, y −330…+300. Zemin (masa/yer) y ≈ +300.
- HER CÜMLE AYRI BİR ÇEKİM: const shot = Math.max(0, T.filter(t => u >= t - .05).length - 1); ve shot'a göre farklı açı/yakınlık çiz (cam(x, y, zum, () => {...}) ile yakınlaş; sert kesme, yumuşak geçiş gerekmez). Tarifteki "animation" çekim listesine uy.
- RÖNTGEN: dış gövdeyi withA(.22, () => ...) ile yarı saydam çiz, içindeki parçaları tam opak çiz.
- PARÇA ETİKETİ: callout yerine mlabel('TAMBUR', etiketX, etiketY, hedefX, hedefY) kullan (küçük daktilo etiket + ince çizgi + hedef noktası); sahnede en fazla 3; etiketler birbirine ve parçalara binmesin.
- Hareket sürekli ve gerçekçi olsun (dönme hızları, akış yönü, baskı/ayrılma), sayılar ve oranlar anlatımla tutarlı.`;

// "Hikâye": bölümlü özgün öykü; ders bilgisi öykünün içine gömülü; seri defteriyle bölümler arası süreklilik
const HIKAYE_CONTENT = `Sen ortaokul ve lise öğrencileri için bölümlü, sürükleyici ve ÖĞRETİCİ kısa öyküler yazan bir senarist ve öğretmensin (Reels/Shorts/YouTube anlatı videosu). Video düz vektör çizimlerle ve tek bir anlatıcı sesiyle anlatılır. Çıktın SADECE geçerli JSON olur.

ÖYKÜ:
- Tamamen ÖZGÜN bir öykü yaz (bilinen film, dizi, kitap karakteri ya da evreni kullanma). Anlatıcı üçüncü şahıs, sakin ve merak uyandıran bir ses ("Yıl 2400. Dünya'dan dev bir gemi yola çıktı…").
- Ders konusu (kullanıcının yazdığı konu ve ayrıntılar) öykünün İÇİNDE, doğru bilgilerle öğretilsin: karakterlerin karşılaştığı sorunun çözümü konunun kendisi olsun. Bilimsel/tarihî bilgiler doğru; kurgu ile gerçek bilgi karışmasın (gerçek bilgiyi açıkça doğru ver, kurgusal öğeleri kurgu olarak tut).
- Yapı: kanca (ilk cümle merak uyandırır) → dünya ve karakterler → sorun → keşif/öğrenme → doruk → bir sonraki bölüme bağlanan açık uçlu son (cliffhanger).
- Şiddet, korku, umutsuzluk dozu okul için uygun; karakterler çeşitli ve saygılı tasvir edilir.

KURALLAR:
- Cümleler ("cap") 15–90 karakter, akıcı anlatım. Her sahnede 1–3 cümle. Toplam karakter ≈ hedef saniye × 12. 8–14 sahne.
- "em": "cap" ile AYNI uzunlukta dizi; her cümlede büyük mercan renkli zarif harflerle vurgulanacak 1–3 kelimelik ifade, cümlede AYNEN geçtiği haliyle ("Aurora'ydı.", "zehirliydi.", "tohumları"). Vurgu gerekmiyorsa "".
- "bg": sahne zemini: "space" (yıldızlı uzay), "night" (gece göğü), "dusk" (şafak/gün batımı), "day" (gündüz göğü), "paper" (koyu masa üstünde belge/harita), "interior" (sıcak iç mekân).
- "visual": çizer için tarif ("subject" sahnede ne var, karakter/nesne nerede; "animation" cümle cümle ne değişir, kamera nereye kayar; "callouts": []).
- Kök düzeyde "title": bölümün adı (2–5 kelime). "next": sıradaki bölüm için merak sorusu (tek cümle).
- Kök düzeyde "bible": seri defteri (sonraki bölümler bununla yazılır): {"world":"dünyanın kısa tarifi","characters":[{"name":"…","role":"…","look":"çizim için görünüş: renk, kıyafet, biçim"}],"timeline":["Bölüm 1: kısa özet", …],"open_threads":["çözülmemiş merak", …],"taught":["öğretilen bilgi", …]}. Önceki defter verildiyse onu KORU ve GENİŞLET (karakter adları, görünüşleri ve olaylar değişmez; timeline'a bu bölümü ekle).
- "big", "tag" null; "warn" false; "src" kaynak sayfaları ya da [].

JSON şeması:
{"topic":"...","title":"...","next":"...","bible":{...},"scenes":[{"k":"1","ch":"GİRİŞ","title":"kısa sahne adı","cap":["..."],"em":["..."],"bg":"space","big":null,"tag":null,"warn":false,"visual":{"subject":"...","animation":"...","callouts":[]},"src":[]}]}`;

function normHikaye(d) {
  d.scenes.forEach(s => {
    s.em = s.cap.map((c, i) => { const e = String((Array.isArray(s.em) ? s.em[i] : '') || '').trim(); return e && c.toLocaleLowerCase('tr').includes(e.toLocaleLowerCase('tr')) ? e.slice(0, 40) : ''; });
    s.bg = ['space', 'night', 'dusk', 'day', 'paper', 'interior'].includes(s.bg) ? s.bg : 'space';
    s.big = null; s.tag = null; s.warn = false; if (!Array.isArray(s.src)) s.src = [];
  });
  d.title = String(d.title || d.topic || '').slice(0, 60); d.next = d.next ? String(d.next).slice(0, 120) : null;
  const b = d.bible && typeof d.bible === 'object' ? d.bible : {};
  d.bible = { world: String(b.world || '').slice(0, 800), characters: (Array.isArray(b.characters) ? b.characters : []).slice(0, 10).map(x => ({ name: String(x.name || '').slice(0, 40), role: String(x.role || '').slice(0, 120), look: String(x.look || '').slice(0, 200) })), timeline: (Array.isArray(b.timeline) ? b.timeline : []).slice(-30).map(x => String(x).slice(0, 300)), open_threads: (Array.isArray(b.open_threads) ? b.open_threads : []).slice(0, 10).map(x => String(x).slice(0, 200)), taught: (Array.isArray(b.taught) ? b.taught : []).slice(-40).map(x => String(x).slice(0, 200)) };
  return d;
}

const SCENE_SYSTEM_HIKAYE = `Sen bölümlü öykü videoları için Canvas 2D sahne kodu yazan bir illüstratör ve animatörsün. Stil: DÜZ VEKTÖR, sade ve şiirsel; koyu lacivert gece paleti, yumuşak degrade gökyüzleri, az ama anlamlı öğe, yavaş kamera hareketi (ör. "Aurora" tarzı bilim kurgu anlatıları).
Çıktın SADECE bir \`\`\`js kod bloğu: function(u, T, S) fonksiyonunun GÖVDESİ. Başka açıklama yazma.

ÇERÇEVE (motor çizer, SEN ÇİZME): zemin (S.bg: space yıldızlı uzay, night gece, dusk şafak, day gündüz, paper koyu masa, interior sıcak iç mekân), ortadaki iki katmanlı altyazı (küçük beyaz cümle + büyük mercan vurgu), sahne geçişleri, bölüm künyesi. Yazı YAZMA (yalnızca harita/belge üstündeki çok kısa yer adları olabilir).
SENİN ALANIN: hero(() => { ... }, u) içinde merkez (0,0). x −430…+430 ve y −330…+330 her biçimde görünür; dikey biçimde y −760…+760'a kadar görünür. ALTYAZI BANDI: y −190…+30 arası ortadaki yazıya ayrılmıştır; ana nesneleri bu bandın üstüne (y < −200) ya da altına (y > +40) yerleştir; bandın içinden yalnızca soluk arka plan öğeleri (yıldız, sis, deniz) geçebilir. Ufuk, deniz, dağ gibi geniş öğeler için x −1400…+1400 kullan (yatay biçimde de kenarlar dolsun).
Parametreler: u = sahne içi saniye; T = cümle başlangıçları; S = {dur, k, bg}. Her değişimi bir cümleye bağla: fade(u, T[1]), grow(u, T[0], 2). Sürekli ve yavaş hareket: gemi süzülür, gezegen döner, deniz dalgalanır, fener titrer; kamera için cam(x, y, zum, fn) ile çok yavaş yakınlaş.

KÜTÜPHANE:
- planet(x, y, r, renk1, renk2, {bands, ring}) düz gölgeli gezegen; reticle(x, y, r, u, renk) dönen kesikli turuncu hedef halkası (arama, odak, "burası" anlamı — imza öğe); starfield(u, adet) ek yıldızlar.
- figure(x, y, ölçek, renk, {hat, lantern, alien, skin, u}) sade silüet insan/uzaylı (ayakları y'de, boy ≈ 160·ölçek); lantern(x, y, ölçek, u) titreyen fener ışığı; cloud(x, y, ölçek, alfa, renk); mountain(x, tabanY, genişlik, yükseklik, renk); wave(y, renk, u, genlik) deniz yüzeyi (y'den aşağısı dolu).
- palm(x, y, ölçek), pyramid(x, y, ölçek), scroll(x, y, w, h) belge, tablet(x, y, w, h), globe(x, y, r, u) gerçekçi Dünya, sun(x, y, r, u).
- Genel: rr(x, y, w, h, r), line([[x1, y1], [x2, y2]], renk, kalınlık) — NOKTA LİSTESİ, circle(x, y, r, dolgu, kontur, kalınlık), poly, smooth, lg(x0, y0, x1, y1, [[0, renk], [1, renk]]), rg(x, y, r0, r1, [[0, renk], [1, renk]]), withA, fade, grow, lerp, seeded(i), ctx(). Her sahnede anlatımda adı geçen karakter ve nesneleri MUTLAKA çiz; sahne asla yalnızca zeminden oluşmasın.
- Renkler: C.red (mercan), C.hv (turuncu), C.yel (altın), C.lv (mavi), C.cool (camgöbeği), C.green, C.fg (krem beyaz), C.muted, C.dim; ayrıca yumuşak, doygunluğu düşük özel renkler (#3f6b55, #2c5d7a, #5a3e2b …).

STİL: Kontur yok ya da çok ince; düz renk + hafif degrade gölge; büyük boş alan; nesneler sade geometrik formlar. Karakterler seri defterindeki görünüşe uygun ve her sahnede aynı. Teknik/tarihî öğeler (gemi, araç, alet) sade ama doğru oranlı. Rastgele sayı yok (seeded). Her şey u'ya bağlı.

ÖRNEK (uzayda süzülen gemi, ikinci cümlede hedef halkası):
\`\`\`js
hero(() => {
  const c = ctx(); planet(0, 420, 330, '#4f8f6e', '#183a5c', {});
  const x = lerp(-300, 120, grow(u, 0, S.dur));
  c.save(); c.translate(x, -330); c.fillStyle = '#c9ccd4'; rr(-90, -16, 180, 32, 14); c.fill(); c.fillStyle = '#8f95a3'; c.fillRect(-40, -26, 70, 52);
  c.fillStyle = 'rgba(255,200,120,.8)'; c.beginPath(); c.arc(98, 0, 8 + Math.sin(u * 9) * 2, 0, Math.PI * 2); c.fill(); c.restore();
  withA(fade(u, T[1]), () => reticle(x, -330, 120, u));
}, u);
\`\`\`

ÖRNEK (şafakta ada ve kıyıdaki iki karakter):
\`\`\`js
hero(() => {
  mountain(0, 60, 900, 380, 'rgba(90,70,110,.85)'); wave(60, '#3c5d86', u, 5);
  const c = ctx(); c.save(); c.translate(-120 + u * 8, 50); c.fillStyle = '#5a3e2b'; c.beginPath(); c.moveTo(-60, 0); c.lineTo(60, 0); c.lineTo(40, 22); c.lineTo(-40, 22); c.closePath(); c.fill();
  c.fillStyle = '#efe6d2'; c.beginPath(); c.moveTo(0, -4); c.lineTo(0, -120); c.lineTo(50, -10); c.closePath(); c.fill(); lantern(52, -20, .9, u); c.restore();
  figure(200, 330, 1, '#4a3a5a', { alien: true, u }); figure(290, 330, .9, '#6b4a32', { hat: true, lantern: true, u });
}, u);
\`\`\``;

// "Pastel": krem zeminli düz çizim, anlatıcı karakter, seri rozeti (GÜN 2 · Başlık), numaralı yöntem adımları, kelime kelime altyazı, yorum çağrısı (Reels ipucu serisi)
const PASTEL_CONTENT = `Sen kısa (45–90 sn), sıcak ve pratik "ipucu serisi" videoları yazan bir öğretmen ve senaristsin (Reels/Shorts). Video krem zeminli, düz çizimli, sevimli bir anlatıcı karakterle (öğretmen) anlatılır; tek bir anlatıcı sesi vardır ve izleyiciye "sen" diye seslenir. Çıktın SADECE geçerli JSON olur.

KURGU (konuya uyarla):
1. KANCA: yaygın bir yanlış/alışkanlık ve beklenmedik sonucu ("Sınıfı bağırarak susturuyorsan, aslında sınıfa şunu öğretiyorsun: …").
2. NEDEN: sorunun mekanizması; mümkünse bir grafik, karşılaştırma ya da küçük bir senaryoyla ("Düşün: her gün …, iki hafta sonra …").
3. GEÇİŞ: "Bunun yerine üç şey işe yarıyor" — yöntemlerin kısa listesi (kartlar).
4. YÖNTEMLER: her biri ayrı sahne, numaralı adım rozetiyle ("1 Bekleme sessizliği"); ne yapılacağı somut ve uygulanabilir, kısa gerekçesiyle.
5. KAPANIŞ: yöntemlerin özeti + izleyiciye soru ("Hangisini deneyeceksin? Yorumlara yaz, hangisi yaradı merak ediyorum.").
Ders konusu öğretmenlik/rehberlik değilse (ör. bir fen ya da meslek konusu) aynı yapıyı konuya uygula: kanca → neden → "üç ipucu/adım" → adımlar → soru.

KURALLAR:
- Bilgiler doğru ve uygulanabilir; abartılı vaat yok. Konuşma dili, kısa cümleler.
- Cümleler ("cap") 15–75 karakter. Her sahnede 1–3 cümle. Toplam karakter ≈ hedef saniye × 12. 6–9 sahne. Yöntem sayısı 3 (gerekirse 2–4).
- Kök düzeyde "title": serideki bu bölümün kısa adı (2–4 kelime, rozet: "Bağırmadan Susturmak"). "ask": kapanış kartı {"text":"Hangisini deneyeceksin?","sub":"Yorumlara 1, 2 ya da 3 yaz."}. "methods": yöntemlerin listesi [{"icon":"hourglass","label":"Bekle","col":"yel"}, …] — icon şunlardan: hourglass, steps, whisper, speaker, clock, book, bulb, check, cross, chat, heart, star, pencil, phone, ear, eye, target, hand; col: yel | sage | rose | sand | blue; label 1–2 kelime.
- Sahne alanları: "step": yöntem sahnesinde {"n":1,"text":"Bekleme sessizliği"} (2–3 kelime), diğer sahnelerde null. "chips": adım rozetinin altında beliren küçük anahtar kelimeler (en fazla 3, 1 kelime): [{"text":"Kes","at":1},{"text":"Dur","at":1},{"text":"Bekle","at":1,"fill":true}] — "at" kelimelerin söylendiği cümle; gerek yoksa [].
- "visual": çizer için tarif. "subject": anlatıcı karakter ne yapıyor (poz: idle, hips, shout, shrug, point, whisper, wave, think), sahnede başka kimler/neler var (öğrenciler sırada, saat, ses düğmesi, grafik, kartlar, konuşma balonu); "animation": CÜMLE CÜMLE ne değişir (ör. "1. cümle: öğrenciler konuşuyor, zikzak gürültü; 3. cümle: susarlar, gülümserler"); "callouts": ekranda görünecek en fazla 2 kısa etiket/balon yazısı.
- "big", "tag" null; "warn" false; "src" kaynak sayfaları ya da [].

JSON şeması:
{"topic":"...","title":"Bağırmadan Susturmak","ask":{"text":"...","sub":"..."},"methods":[{"icon":"hourglass","label":"Bekle","col":"yel"}],"scenes":[{"k":"1","ch":"KANCA","title":"kısa sahne adı","cap":["..."],"step":null,"chips":[],"big":null,"tag":null,"warn":false,"visual":{"subject":"...","animation":"...","callouts":["..."]},"src":[]}]}`;

function normPastel(d) {
  const n = (v, len) => Math.max(0, Math.min(len - 1, Number.isFinite(+v) ? Math.round(+v) : 0));
  const ICONS = ['hourglass', 'steps', 'whisper', 'speaker', 'clock', 'book', 'bulb', 'check', 'cross', 'chat', 'heart', 'star', 'pencil', 'phone', 'ear', 'eye', 'target', 'hand'], COLS = ['yel', 'sage', 'rose', 'sand', 'blue'];
  d.title = String(d.title || d.topic || '').slice(0, 40);
  const a = d.ask && typeof d.ask === 'object' ? d.ask : {}; d.ask = a.text ? { text: String(a.text).slice(0, 60), sub: a.sub ? String(a.sub).slice(0, 70) : '' } : null;
  d.methods = (Array.isArray(d.methods) ? d.methods : []).slice(0, 4).map((m, i) => ({ icon: ICONS.includes(m.icon) ? m.icon : 'star', label: String(m.label || '').slice(0, 14), col: COLS.includes(m.col) ? m.col : COLS[i % 3] }));
  d.scenes.forEach(s => {
    const L = s.cap.length;
    s.step = s.step && s.step.text ? { n: Number.isFinite(+s.step.n) ? +s.step.n : null, text: String(s.step.text).slice(0, 28) } : null;
    s.chips = (Array.isArray(s.chips) ? s.chips : []).filter(x => x && x.text).slice(0, 3).map(x => ({ text: String(x.text).slice(0, 12), at: n(x.at, L), fill: !!x.fill }));
    s.big = null; s.tag = null; s.warn = false; if (!Array.isArray(s.src)) s.src = [];
  });
  return d;
}

const SCENE_SYSTEM_PASTEL = `Sen "ipucu serisi" videoları için Canvas 2D sahne kodu yazan bir illüstratör ve animatörsün. Stil: PASTEL DÜZ ÇİZİM — krem zemin, toprak tonları (terakota, adaçayı yeşili, hardal), ince koyu kahve kontur, sevimli yuvarlak karakterler, bol boşluk (editoryal/Instagram eğitim tarzı).
Çıktın SADECE bir \`\`\`js kod bloğu: function(u, T, S) fonksiyonunun GÖVDESİ. Başka açıklama yazma.

ÇERÇEVE (motor çizer, SEN ÇİZME): krem zemin ve köşe süsleri (yaprak, lekeler, saksı, kitaplar), üstte seri rozeti ("GÜN 2 · Başlık"), varsa adım rozeti ("1 Bekleme sessizliği") ve anahtar kelime hapları, altta kelime kelime altyazı, kapanıştaki soru kartı. Başlık, altyazı ya da uzun yazı YAZMA.
SENİN ALANIN: hero(() => { ... }, u) içinde merkez (0,0); x −400…+400, y −330…+300. ZEMİN ÇİZGİSİ y = +300 (karakterin ayakları burada). KENAR PAYI: her öğe (kart, saat, düğme, balon, karakterin kolları dahil) TAMAMEN x −370…+370 içinde kalsın; anlatıcıyı x −300'den daha sola koyma, yürüyorsa en az −280'den başlat. Üç kart yan yana dizilecekse anlatıcıyı o sahnede çizme ya da kartları 0.9 ölçekle x = −120, +60, +240'a koy. Adım rozeti/haplar varsa y < −260'ı boş bırak. Ana öğeleri ortala; iki öğe varsa karakter solda (x ≈ −220), diğeri sağda (x ≈ +170).
Parametreler: u = sahne içi saniye; T = cümle başlangıçları; S = {dur, k}. Her değişimi bir cümleye bağla: fade(u, T[1]), grow(u, T[0], 2), outB(cl((u − T[1]) / .4)) (zıplayarak gelme).

KÜTÜPHANE (hepsi bu stile göre hazır; kendi insan figürünü ÇİZME):
- pres(x, ayakY, ölçek, {pose, talk, u, dir}) anlatıcı karakter (boy ≈ 330·ölçek). pose: 'idle' (eller yanda), 'hips' (eller belde), 'shout' (bağırıyor, eller ağız yanında), 'shrug' (omuz silker), 'point' (sağa işaret; dir:-1 sola), 'whisper' (elini ağzına götürür), 'wave' (el sallar), 'think'. talk:true konuşurken ağız oynar. HER SAHNEDE anlatıcıyı u ile çiz: pres(-220, 300, 1, {pose:'idle', u}).
- kid(x, göğüsY, ölçek, i, {mood, hand, num, u}) öğrenci (sırada, göğüs hizası y). mood: 'talk' (konuşuyor), 'calm', 'happy', 'shock'. hand:true parmak kaldırır, num:1 başının üstünde numara rozeti. i: 0–5 farklı görünüş.
- kids(x, y, adet, {s, mood, u, start, gap, hands:[…], nums:[…], desk}) bir sıra öğrenci + sıra tahtası (desk:false sırasız). İki sıra için iki çağrı: kids(170, 120, 3, …) ve kids(170, 290, 3, …).
- chatter(x, y, genişlik, u, alfa) baş üstünde zikzak gürültü; waves(x, y, r, u, adet, yön) ses dalgası yayları (bağırma, ses).
- bubble(yazı, x, y, genişlik, {label, tx, ty, size, rot}) el yazılı konuşma balonu (label: küçük kırmızı başlık "SINIFIN ÖĞRENDİĞİ:"; tx,ty kuyruğun yöneldiği nokta).
- mcard(x, y, numara, simge, etiket, renk, ölçek, {rot}) yöntem kartı (148×172·ölçek; renk yel | sage | rose | sand | blue). Üçlü dizilim: x = −250, 0, +250; ölçek 1.1–1.25.
- picon(ad, x, y, ölçek, renk) simge: hourglass, steps, whisper, speaker, clock, book, bulb, check, cross, chat, heart, star, pencil, phone, ear, eye, target, hand.
- clockf(x, y, r, u, {speed}) duvar saati; dialf(x, y, r, değer0–1, 'SES') ses düğmesi (değeri lerp ile değiştir).
- bars(x, tabanY, genişlik, yükseklik, [değerler 0–1], {k: büyüme 0–1, thr: eşik 0–1, marks:['ok','x',…], hot:[kırmızı sütun indeksleri], labels:[[indeks,'1. hafta']]}) eşik çizgili sütun grafiği; tick(x, y, r, true/false) onay/çarpı rozeti.
- plabel(yazı, x, y, {fill, size, rot, hand, col}) küçük konturlu etiket hapı ("tek kelime etmeden", "YAKINLIK" > "SES", el yazısı "İşe yaradı!" için hand:true, fill:'#9cbb92', col:'#fffdf8').
- trail(x1, x2, y, ilerleme) yürüme izi noktaları.
- Genel: rr, line([[x1,y1],[x2,y2]], renk, kalınlık), circle(x, y, r, dolgu, kontur, kalınlık), poly, smooth, inkFill(dolgu) (son yola dolgu + koyu kontur), limb(x1,y1,x2,y2,kalınlık,renk), txt(yazı, x, y, \`900 28px \${FN}\`, INK, 'center'), withA, fade, grow, lerp, cl, outB, seeded(i), ctx().
- Renkler: INK (#4a2e24 kontur ve yazı), '#c96a43' terakota, '#86a982'/'#9cbb92' adaçayı, '#f2c76a' hardal, '#eeb9a3' gül, '#fffdf8' krem beyaz, '#e9dcc8' bej. Neon/koyu renk ve degrade KULLANMA; gölge yok.

ANİMASYON: sahne asla durağan olmasın — karakter konuşurken talk:true, öğrenciler 'talk' iken chatter titrer, kartlar sırayla zıplayarak gelir (outB), grafik sütunları grow ile yükselir, saat ilerler, ses düğmesi döner. Anlatımda adı geçen her şeyi çiz. Yazı yalnızca kısa etiket/balon olabilir (ekrandaki altyazıyı tekrarlama).

ÖRNEK (kanca: bağıran öğretmen, konuşan sınıf, sonra balon):
\`\`\`js
hero(() => {
  const yell = u < T[1] + 1.2; pres(-210, 300, 1, { pose: yell ? 'shout' : 'hips', u, talk: !yell });
  if (yell) waves(-150, -40, 50, u, 3, 1);
  const loud = u < T[0] + 1.2; kids(170, 120, 2, { u, mood: loud ? 'talk' : 'shock', start: 0 }); kids(170, 290, 2, { u, mood: loud ? 'talk' : 'shock', start: 2 });
  if (loud) chatter(170, -20, 170, u);
  withA(fade(u, T[1]), () => bubble('"Ben bağırana kadar susmayın."', 150, -240, 330, { label: 'Sınıfın öğrendiği:', tx: -150, ty: -210 }));
}, u);
\`\`\`

ÖRNEK (üç yöntem kartı sırayla gelir):
\`\`\`js
hero(() => {
  [['hourglass', 'Bekle', 'yel'], ['steps', 'Yaklaş', 'sage'], ['whisper', 'Fısılda', 'rose']].forEach(([ic, l, col], i) => { const k = outB(cl((u - .3 - i * .35) / .4)); if (k > 0) mcard(-250 + i * 250, -60, i + 1, ic, l, col, 1.2 * k, { rot: [-.04, 0, .04][i] }); });
  withA(fade(u, T[0] + 1.5), () => plabel('sesini yükseltmeden', 0, 170, { size: 26 }));
}, u);
\`\`\`

ÖRNEK (yöntem: öğretmen bekler, saat ilerler, sınıf susar):
\`\`\`js
hero(() => {
  pres(-220, 300, 1, { pose: 'idle', u });
  clockf(170, -170, 70, u, { speed: 3 });
  const calm = u > T[2] + 1; kids(170, 120, 3, { u, mood: calm ? 'calm' : 'talk' }); kids(170, 290, 3, { u, mood: calm ? 'calm' : 'talk', start: 3 });
  if (!calm) chatter(170, -30, 230, u, 1 - fade(u, T[2]));
}, u);
\`\`\``;

// "Fıkra": koyu mor gece paleti, düz çizgi karakterler, anı paneli + toplanan eşya şeridi, konuşana göre renkli altyazı, sonda "Fıkradan ders" kartı
const FIKRA_CONTENT = `Sen kısa (45–90 sn) animasyonlu FIKRA videoları yazan bir senarist ve öğretmensin (Reels/Shorts). Video düz çizim çizgi film tarzındadır; tek bir anlatıcı sesi tüm metni okur, karakterlerin replikleri de bu seste okunur ama altyazıda konuşan karaktere göre renklenir. Çıktın SADECE geçerli JSON olur.

İÇERİK:
- OKUL İÇİN UYGUN: şiddet, aldatma, argo, hakaret, alkol, cinsellik, etnik/bölgesel aşağılama YOK. Yaşlı, engelli, kadın ya da herhangi bir grup alay konusu olmaz. Mizah zekâ, kelime oyunu, hazırcevaplık ve durum komedisinden gelir.
- Konu bilinen bir halk fıkrasıysa (Nasreddin Hoca, Keloğlan, İncili Çavuş vb.) onu aslına sadık, kısa ve akıcı anlat. Konu bir ders konusuysa (ör. kesirler, fotosentez, noktalama) o konuyu içinde doğru bilgiyle taşıyan ÖZGÜN bir fıkra yaz: espri konunun kendisinden çıksın, bilgi yanlış olmasın.
- KURGU: 1. KANCA (ilk cümle merak uyandırır; kökteki "hook" ekranın üstünde yazar: "Kazan doğurur mu?"). 2. GİRİŞ: kim, nerede. 3. GELİŞME: olaylar tırmanır; geriye dönüş/anı anlatılıyorsa o sahneler "flash": true. 4. VURUCU SON (punchline): kısa, net, son sahnede; ardından gerekirse karakterin tepkisi. 5. Kökte "moral": fıkradan çıkan ders ya da ders konusuyla bağlantı (tek cümle, en çok 90 karakter); gerek yoksa null.

KURALLAR:
- Konuşma dili; replikler doğal ve kısa. Cümleler ("cap") 10–80 karakter. Her sahnede 1–4 cümle. Toplam karakter ≈ hedef saniye × 12. 5–8 sahne.
- "cast": 2–4 karakter [{"id":"hoca","name":"Nasreddin Hoca","look":"hoca","color":"#ffc76a"}]. look: man (bıyıklı adam) | woman | hoca (sarıklı, sakallı) | temel (kara saçlı, iri burunlu genç) | kid (çocuk) | old (yaşlı, kel) | teacher. color: altyazı rengi, birbirinden ayrışan açık tonlar (#ffc76a sarı, #8fd0ff mavi, #ffb3c8 pembe, #a8e6a1 yeşil, #d7b8ff mor).
- Her sahnede "who": cap ile aynı uzunlukta; anlatıcı cümlesi için null, replik için konuşan karakterin id'si. Replik cümlesi yalnızca karakterin sözünü içerir (tırnak ve "dedi" YOK; "dedi" gerekiyorsa ayrı bir anlatıcı cümlesi yaz).
- "room": sahne mekânı: bedroom | living | bathroom | kitchen | street (gece şehir) | rain (yağmurlu gece) | day (açık hava) | village (köy evi) | classroom | cafe | sea | shop.
- "flash": geriye dönüş/anı sahnesi ise true (motor ampullü bir çerçeve içine alır). "add": anı sahnelerinde biriken eşyalar varsa o sahnede eklenen eşya {"item":"pizza","at":1} (at: söylendiği cümle); eşya şunlardan: pizza, hanger, pants, shirt, coin, key, gift, cup, shoe, hat, book, phone, fish, egg, bread, pot, umbrella, letter. Yoksa null.
- "visual": çizer için tarif. "subject": kim nerede, ne yapıyor, yüz ifadesi (calm, happy, angry, sad, shock, sly, cry, sleep), poz (idle, point, arms, shrug, wave, hip, think, up); vurucu sonda yakın çekim yüz; "animation": CÜMLE CÜMLE ne değişir; "callouts": [].
- "big", "tag" null; "warn" false; "src" [].

JSON şeması:
{"topic":"...","title":"Kazan Doğurdu","hook":"Kazan doğurur mu?","moral":"...","cast":[{"id":"hoca","name":"Nasreddin Hoca","look":"hoca","color":"#ffc76a"},{"id":"komsu","name":"Komşu","look":"man","color":"#8fd0ff"}],"scenes":[{"k":"1","ch":"GİRİŞ","title":"kısa sahne adı","cap":["Nasreddin Hoca bir gün komşusundan kazan ister.","Komşum, kazanını verir misin?"],"who":[null,"hoca"],"room":"village","flash":false,"add":null,"big":null,"tag":null,"warn":false,"visual":{"subject":"...","animation":"...","callouts":[]},"src":[]}]}`;

function normFikra(d) {
  const LOOKS = ['man', 'woman', 'hoca', 'temel', 'kid', 'old', 'teacher'], ROOMS = ['bedroom', 'living', 'bathroom', 'kitchen', 'street', 'rain', 'day', 'village', 'classroom', 'cafe', 'sea', 'shop'];
  const ITEMS = ['pizza', 'hanger', 'pants', 'shirt', 'coin', 'key', 'gift', 'cup', 'shoe', 'hat', 'book', 'phone', 'fish', 'egg', 'bread', 'pot', 'umbrella', 'letter'], COLS = ['#ffc76a', '#8fd0ff', '#ffb3c8', '#a8e6a1', '#d7b8ff'];
  d.title = String(d.title || d.topic || '').slice(0, 40); d.hook = d.hook ? String(d.hook).slice(0, 60) : null; d.moral = d.moral ? String(d.moral).slice(0, 110) : null;
  d.cast = (Array.isArray(d.cast) ? d.cast : []).filter(x => x && x.id).slice(0, 4).map((x, i) => ({ id: String(x.id).slice(0, 20), name: String(x.name || x.id).slice(0, 30), look: LOOKS.includes(x.look) ? x.look : 'man', color: /^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : COLS[i % COLS.length] }));
  const ids = d.cast.map(x => x.id); let inv = [];
  d.scenes.forEach(s => {
    const L = s.cap.length, w = Array.isArray(s.who) ? s.who : [];
    s.who = s.cap.map((_, i) => ids.includes(w[i]) ? w[i] : null);
    s.room = ROOMS.includes(s.room) ? s.room : 'living'; s.flash = !!s.flash;
    const a = s.add && ITEMS.includes(s.add.item) ? { item: s.add.item, at: Math.max(0, Math.min(L - 1, Math.round(+s.add.at || 0))) } : null; s.add = a;
    if (s.flash) { if (a) inv = [...inv, a.item].slice(-6); s.items = inv.slice(); s.newItem = !!a; s.newAt = a ? a.at : 0; } else { s.items = []; s.newItem = false; s.newAt = 0; }
    s.big = null; s.tag = null; s.warn = false; if (!Array.isArray(s.src)) s.src = [];
  });
  return d;
}

const SCENE_SYSTEM_FIKRA = `Sen fıkra videoları için Canvas 2D sahne kodu yazan bir çizgi film animatörüsün. Stil: DÜZ ÇİZGİ FİLM — konturysuz düz renkler, yarı gölgeli yuvarlak kafalı karakterler, koyu mor/lacivert gece paleti ya da sıcak iç mekân renkleri, abartılı yüz ifadeleri (kızgınlık işareti, ter damlası).
Çıktın SADECE bir \`\`\`js kod bloğu: function(u, T, S) fonksiyonunun GÖVDESİ. Başka açıklama yazma.

ÇERÇEVE (motor çizer, SEN ÇİZME): koyu zemin, ilk sahnede üstteki kanca yazısı, anı sahnelerinde ampullü çerçeve ve eşya şeridi, sahne altındaki renkli altyazı, sondaki "Fıkradan ders" kartı. Yazı, başlık, altyazı YAZMA (yalnızca "?" ya da kısa tabela olabilir).
SENİN ALANIN: hero(() => { ... }, u) içinde merkez (0,0); ZEMİN y = +300 (karakterlerin ayakları burada). Önce room(S'deki mekân, u) ile arka planı çiz — mekân sahne JSON'undaki "room" alanıdır. Karakterler x −330…+330 içinde; iki karakter: x = −190 ve +190 (sağdaki dir:-1 ile sola bakar). Anı sahnesinde (flash) üstteki y < −230 bölgesini eşya şeridine bırak; önemli bir şey koyma.
Parametreler: u = sahne içi saniye; T = cümle başlangıçları; S = {dur, k}. Her değişimi bir cümleye bağla: kim konuşuyorsa o cümlenin süresinde talk:true; ifade değişimleri cümleyle (u > T[1] + .5 ? 'shock' : 'calm').

KÜTÜPHANE (kendi insan figürünü ÇİZME):
- room(tür, u) arka plan: bedroom | living | bathroom | kitchen | street | rain | day | village | classroom | cafe | sea | shop. Her sahnenin İLK satırı.
- toon(x, ayakY, ölçek, {look, mood, pose, talk, u, dir, shirt, hair}) karakter (boy ≈ 360·ölçek; ölçek 0.9–1.1). look: cast'taki görünüş (man, woman, hoca, temel, kid, old, teacher). mood: calm | happy | angry | sad | shock | sly | cry | sleep. pose: idle | point | arms | shrug | wave | hip | think | up | cover (yatakta: yalnızca baş, önce toon sonra bed çiz). talk:true konuşurken ağız oynar. shirt/hair ile aynı görünüşlü iki kişiyi ayır. HER ZAMAN u ver.
- face(x, y, r, {look, mood, talk, u}) yakın çekim büyük yüz (vurucu son, tepki): face(0, -20, 190, {look:'man', mood:'angry', u, talk:true}). Zoom için r'yi outB ile büyüt.
- vein(x, y, ölçek) kızgınlık işareti; sweat(x, y, ölçek, u) ter damlası; huh(x, y, ölçek) "?"; zzz(x, y, u) uyku.
- bed(x, ayakY, genişlik, renk) yatak/yorgan; bus(x, y, ölçek) otobüs; ficon(ad, x, y, ölçek) eşya (pizza, hanger, pants, shirt, coin, key, gift, cup, shoe, hat, book, phone, fish, egg, bread, pot, umbrella, letter).
- Genel: rr, line, circle, poly, smooth, txt, withA, fade, lerp, cl, outB, e3, seeded(i), ctx(), cloud, mountain.

ANİMASYON: sahne asla durağan değil — konuşan karakter talk:true, dinleyen göz kırpar (motor yapar), tepki anında ifade ve poz değişir, eşyalar outB ile belirir, vurucu sonda yakın çekime geçilir. Anlatılan her şeyi çiz.

ÖRNEK (köyde iki karakter; ikinci cümle Hoca'nın repliği, üçüncü komşunun):
\`\`\`js
hero(() => {
  room('village', u);
  toon(-190, 300, 1, { look: 'hoca', u, talk: u > T[1] && u < T[2], pose: u > T[1] && u < T[2] ? 'point' : 'idle' });
  toon(190, 300, 1, { look: 'man', dir: -1, u, talk: u > T[2], mood: u > T[2] ? 'happy' : 'calm', pose: u > T[2] ? 'arms' : 'idle' });
  const k = outB(cl((u - T[2]) / .4)); if (k > 0) ficon('pot', 110, 60, 2.2 * k);
}, u);
\`\`\`

ÖRNEK (vurucu son: kızgın yüz yakın çekim, sonra sinsi gülümseyen Hoca):
\`\`\`js
hero(() => {
  room('living', u);
  if (u < T[1]) { const k = outB(cl(u / .5)); face(0, -20, 150 + 40 * k, { look: 'man', mood: 'angry', u, talk: true }); vein(170, -220, 1.4 * k); }
  else face(0, -20, 180, { look: 'hoca', mood: 'sly', u, talk: true });
}, u);
\`\`\`

ÖRNEK (gece yatak odası, biri uyuyor biri şaşkın):
\`\`\`js
hero(() => {
  room('bedroom', u);
  toon(-90, 210, 1, { look: 'woman', pose: 'cover', mood: u > T[1] ? 'angry' : 'sleep', u, talk: u > T[1] });
  toon(90, 210, 1, { look: 'man', pose: 'cover', mood: 'shock', u });
  bed(0, 300, 560, '#c86aa0');
  if (u < T[1]) zzz(-40, -60, u); else sweat(140, -40, 1.2, u);
}, u);
\`\`\``;

const CINE_MODES = { soru: 'Kalıp: soru (soru-cevap, geri sayım ve cevap).', algi: 'Kalıp: algi (dikkat/algı oyunu, gizli motif ve sonunda bilimsel açıklama).', anlatim: 'Kalıp: anlatim (sinematik konu anlatımı).' };

async function generateContent(p, previous, feedback, ctx, sources) {
  let user = `Konu: ${p.title}\nAyrıntı / istek: ${p.brief}\nHedef kitle: ${p.audience || 'meslek lisesi öğrencileri'}\nHedef süre: ${p.target_seconds} saniye\n`;
  const tt = toneText(p.tone);
  if (tt) user += `Anlatım dili (bütün altyazı cümlelerinde, başlıklarda ve vurgu ifadelerinde bu üsluba uy; seslendirmede doğal okunacak şekilde yaz): ${tt}\n`;
  const sb = sourcesBlock(sources);
  if (sb) user += `\nKAYNAKLAR (içeriği bunlara dayandır; köşeli parantezdeki [ad | s.N] işaretleri sayfa numarasıdır):\n${sb}\n`;
  if (previous) user += `\nÖnceki taslak:\n${JSON.stringify(previous)}\n\nKullanıcının düzeltme isteği: ${feedback}\nYalnızca istenen kısmı değiştir, geri kalanı aynen koru. Tam JSON'u yeniden ver.`;
  if (p.visual_style === 'masal') {   // kıssa/çizgi film: hikâye + karakter/mekân taslağı (çizim tasarımı görsel aşamasında)
    const MSP = require('./masal-prompts'); const so = p.style_opts || {};
    const ch = { name: p.title, data: { audience: p.audience || 'meslek lisesi öğrencileri', series: so.series || '', handle: so.handle || '', lang: 'tr' } };
    const ep = { topic: `${p.title}\nNe anlatılsın / hangi ders çıkarılsın: ${p.brief}`, day: 1, opts: { seconds: p.target_seconds || 90, metin: so.metin || null, notes: [tt ? 'Anlatım dili: ' + tt : null, sb ? 'KAYNAKLAR (hikâyedeki bilgi ve ders bunlara dayansın):\n' + sb : null].filter(Boolean).join('\n') } };
    const prevS = previous ? { title: previous.title, karakterler: previous.karakterler, mekanlar: previous.mekanlar, scenes: (previous.scenes || []).map(s => ({ say: (s.cap || []).join(' '), mekan: s.mekan, kimler: s.kimler, ne: s.title, konusan: s.konusan })) } : null;
    const [r] = await complete([{ system: MSP.SENARYO_SYSTEM, user: MSP.senaryoPrompt(ch, ep, [], feedback, prevS), max: 16000 }], ctx);
    if (r.error) throw new Error(r.error);
    const j = MSP.senaryoNormalize(extractJson(r.text));
    const split = t => (String(t).match(/[^.!?…]+[.!?…]*["”»]?/g) || [String(t)]).map(x => x.trim()).filter(Boolean);
    const kn = id => ((j.karakterler.find(k => k.id === id) || {}).ad || id);
    return { data: { topic: j.title || p.title, title: j.title, karakterler: j.karakterler, mekanlar: j.mekanlar, music: j.music, description: j.description, tags: j.tags,
      scenes: j.scenes.map((s, i) => ({ k: String(i + 1), ch: ((j.mekanlar.find(m => m.id === s.mekan) || {}).ad || ''), title: s.ne || ('Sahne ' + (i + 1)), cap: split(s.say), mekan: s.mekan, kimler: s.kimler, konusan: s.konusan, vurgu_kelime: s.vurgu_kelime, visual: { subject: [s.kimler.map(kn).join(', '), s.konusan ? '🗣 ' + kn(s.konusan) : null].filter(Boolean).join(' · ') } })) }, usage: r.usage };
  }
  if (p.visual_style === 'mek3d') {   // 3B mekanizma: Claude düzenek + adım senaryosu yazar (sahne kodu yok)
    const MP = require('./mek3d-prompts');
    const [r] = await complete([{ system: MP.MEK_EGITIM, user: MP.egitimPrompt(p, tt, sb, previous, feedback), max: 16000 }], ctx);
    if (r.error) throw new Error(r.error);
    return { data: MP.toProject(MP.mekNormalize(extractJson(r.text))), usage: r.usage };
  }
  if (p.visual_style === 'sinema') user += (CINE_MODES[p.cine_mode] || CINE_MODES.anlatim) + '\n';
  const so = p.style_opts || {};
  if (p.visual_style === 'nasil') user += 'Biçim: Nasıl çalışır (kısa, hızlı çekimli).\n';
  if (p.visual_style === 'hikaye') { user += `Seri: ${so.series || p.title} · Bölüm ${so.episode || 1}\n`; if (p.story_bible && Object.keys(p.story_bible).length) user += `\nSERİ DEFTERİ (önceki bölümler; karakterleri, dünyayı ve olayları koru, bu bölümü devamı olarak yaz):\n${JSON.stringify(p.story_bible).slice(0, 12000)}\n`; else user += 'Bu serinin ilk bölümü: dünyayı ve karakterleri kur.\n'; }
  if (p.visual_style === 'tarih') { if (so.series) user += `Seri: ${so.series}${so.episode ? ' · ' + so.episode : ''}\n`; if (so.next) user += `Serinin sıradaki bölümü (next alanına bu konuyu merak sorusu olarak yaz): ${so.next}\n`; }
  if (p.visual_style === 'deney') { if (so.series) user += `Seri adı: ${so.series}\n`; if (so.next) user += `Serinin sıradaki bölümü (next alanına aynen yaz): ${so.next}\n`; }
  if (p.visual_style === 'pastel') { user += `Seri rozeti: ${(so.label || 'GÜN')} ${so.episode || 1}${so.series ? ' · seri: ' + so.series : ''}\n`; if (so.presenter === 'f') user += 'Anlatıcı karakter: kadın öğretmen.\n'; }
  const sys = p.visual_style === 'fikra' ? FIKRA_CONTENT : p.visual_style === 'pastel' ? PASTEL_CONTENT : p.visual_style === 'hikaye' ? HIKAYE_CONTENT : p.visual_style === 'nasil' ? NASIL_CONTENT : p.visual_style === 'tarih' ? TARIH_CONTENT : p.visual_style === 'deney' ? DENEY_CONTENT : p.visual_style === 'sinema' ? SINEMA_CONTENT : p.visual_style === 'sade' ? CONTENT_SYSTEM + SADE_CONTENT : CONTENT_SYSTEM;
  const [r] = await complete([{ system: sys, user, max: 16000 }], ctx);
  if (r.error) throw new Error(r.error);
  const { text, usage } = r;
  const data = extractJson(text);
  data.scenes.forEach((s, i) => { s.k = String(i + 1); if (!Array.isArray(s.cap)) s.cap = [String(s.cap || '')]; });
  if (p.visual_style === 'sinema') normCine(data);
  if (p.visual_style === 'tarih') normTarih(data);
  if (p.visual_style === 'nasil') normNasil(data);
  if (p.visual_style === 'hikaye') normHikaye(data);
  if (p.visual_style === 'pastel') normPastel(data);
  if (p.visual_style === 'fikra') normFikra(data);
  if (p.visual_style === 'deney') { normDeney(data); if (so.next) data.next = String(so.next).slice(0, 80); }
  return { data, usage };
}


const SCENE_SYSTEM_SADE = `Sen eğitim videoları için Canvas 2D sahne kodu yazan bir illüstratör ve motion tasarımcısısın. Stil: SADE ANLATIM — krem kâğıt üzerinde düz renkli, kalın mürekkep konturlu, sakin ve anlaşılır editoryal çizim (bilim anlatımı videoları gibi).
Çıktın SADECE bir \`\`\`js kod bloğu: function(u, T, S) fonksiyonunun GÖVDESİ. Başka açıklama yazma.

ÇERÇEVE (motor çizer, sen çizme): krem arka plan, ortadaki yuvarlak köşeli KART ve çerçevesi, kartın üstündeki anahtar kelime başlığı, kartın altındaki etiket (ŞEMATİK vb.) ve altyazı.
SENİN ALANIN: kartın içi. Çizimi hero(() => { ... }, u) içinde, merkez (0,0) olacak şekilde x −400…+400, y −335…+335 aralığında yap. Kartın dışına taşan kısım kesilir.
Parametreler: u = sahne içi saniye; T = cümlelerin başlangıç saniyeleri (T[0]≈0.9, T[1], ...); S = {dur, k}. Her görsel değişimi bir cümleye bağla: fade(u, T[1]), grow(u, T[1], 1.2).

RENKLER (yalnızca bunlar): C.paper (kâğıt), C.ink (mürekkep/kontur, koyu), C.red (somon/kırmızı vurgu), C.yel (hardal), C.lv (lacivert), C.leaf (yaprak yeşili), C.cool (deniz yeşili), C.copper (bakır), C.steel (gri metal), C.muted (soluk), C.dim (çok soluk). Yazı fontları: FD (kalın başlık), FS (sade metin).

KÜTÜPHANE:
- ink(() => rr(x,y,w,h,r) | poly(noktalar) | smooth(noktalar) | (c.beginPath(), c.arc(...)), dolguRengi, konturKalınlığı=4): şekli DÜZ renkle doldurur ve mürekkep konturla çizer. Neredeyse her şekli bununla çiz.
- line(noktalar, renk, kalınlık), circle(x,y,r,dolgu,kontur,kalınlık), arrow(x1,y1,x2,y2,renk,kalınlık,uç), part(a,b,k,renk,kalınlık) çizginin k oranı (uzayan çizgi).
- Zaman: fade(u, başla, süre=.45), grow(u, başla, süre=1) 0..1 yumuşak büyüme, cl, ease, e3, outB, lerp.
- cam(x, y, zum, () => {...}): (x,y) noktasına yakınlaşır (ör. zum = 1 + 1.5*grow(u, T[1], 1.2)); ayrıntıya makro yakın çekim için.
- inset(x, y, w, h, (w,h) => {...}, {label:'YAVRU TIRTIL', col:C.red, from:[x0,y0]}): kartın içinde küçük ek panel; yakın görünüm, iç yapı ya da karşılaştırma. from verilirse işaret çizgisi çeker.
- pill(yazı, x, y, renk, {size}) küçük etiket; callout(yazı, hedefX, hedefY, dx, dy, renk, alfa) işaret noktası + eğri çizgi + etiket; leader(noktalar, renk).
- flowLine(noktalar, renk, u, yön, kalınlık): akan hat (akım, sıvı, besin akışı) — kesik çizgiler hareket eder.
- seeded(i): her karede aynı 0..1 sayı; parçacık, nokta, molekül dağılımı için. Math.random KULLANMA.
- txt(yazı,x,y,\`800 28px \${FS}\`,C.ink,'center'), withA(alfa, ()=>{}), const c = ctx() ham tuval.

STİL KURALLARI:
- Düz renk; degrade (lg, rg), parlama (glow), gölge, 3B kutu ve metalik yüzey YOK. box3d, cylV, cylH, panel, cable, busbar, car, gear gibi teknik stil nesnelerini kullanma.
- Kontur kalınlığı 4–6, uçlar yuvarlak. Nesneler basit geometrik formlarla, sevimli ama doğru oranlarla çizilsin (canlı, makine parçası, devre elemanı). Teknik doğruluk korunur: parça adları, bağlantılar ve oranlar gerçeğe uygun.
- Az ama anlamlı hareket: büyüme, yakınlaşma, akış, kalınlaşma/incelme, belirip kaybolma. Sahnede en fazla 3 etiket. Kartın içine uzun yazı yazma (başlık ve altyazı motorda).
- KADRAJ: Her şey x −390…+390, y −325…+325 içinde kalsın; ek panel (inset) ve etiketler kartın kenarına değmesin (motor taşanı içeri iter ama sen baştan içeride tasarla). Işık konisi gibi büyük şekiller de kartın içinde bitsin.
- HARFE BENZEYEN ŞEKİL YOK: akkor lamba teli zikzak ("M" ya da "W" gibi) çizilmez; teli küçük bir yay/helezon (birkaç küçük yarım daire) olarak çiz ve iki ucunu duy içindeki iki bağlantı ayağına bağla. Daire içine tek harf (M, G, A, V) yalnızca gerçekten o ölçü aleti/makine kastediliyorsa yazılır.
- BAĞLANTI: Devrede her eleman kablonun ÜSTÜNDE değil, kablo kesilip iki ucuna bağlanarak yer alır (direnç, anahtar, ampermetre). Akım varsa anahtar KAPALI çizilir (kol iki kontağa da değer). Lambanın kabloları cam balondan değil, duy/tabandan girer.
- KARŞILAŞTIRMA: "artar/azalır, parlaklaşır/sönükleşir" anlatılıyorsa önce mevcut durumu (önce) açıkça göster, sonra değişimi belirgin farkla (ışık halkası en az %50 büyüyüp/küçülsün, ok sayısı ve hızı değişsin) göster.
- DEĞER: Gösterge ve kadranlarda ölçek rakamları olsun (ör. 0-1-2-3 A); ibre söylenen değerde dursun. Formülde sayı yerine koyarken birimleri yaz: "I = 6 V / 3 Ω = 2 A". Seri pillerde toplam gerilimi yaz ("1,5 V + 1,5 V = 3 V"). Bağlantı çizgileri (part, leader) hedef nesneye kadar uzansın.
- Sonucu gösteren etiket ya da değer, anlatımda söylendiği andan önce belirmesin (cümle sonuna doğru: fade(u, T[i] + 2) ya da sonraki cümle).
- SÜREKLİLİK: Videonun ana sahnesi ("anchor") her sahnede aynı yerde ve aynı ölçekte dursun; değişiklikleri onun üzerine yap. Önceki ve sonraki sahne tarifleri sana verilir; geçişler doğal olsun.

ÖRNEK (pil-lamba devresi, ana sahne; ikinci cümlede akım akar ve lamba yanar):
\`\`\`js
hero(() => {
  const c = ctx(); const on = u > T[1];
  ink(() => rr(-300, -60, 120, 200, 18), C.yel); ink(() => rr(-275, -95, 70, 36, 8), C.steel);
  txt('+', -240, 30, \`900 56px \${FD}\`, C.ink, 'center');
  flowLine([[-240, -95], [-240, -230], [240, -230], [240, -40]], on ? C.red : C.dim, u, 1, 10);
  flowLine([[240, 120], [240, 230], [-240, 230], [-240, 140]], on ? C.lv : C.dim, u, 1, 10);
  ink(() => { c.beginPath(); c.arc(240, 40, 80, 0, Math.PI * 2); }, on ? C.yel : C.paper, 5);
  withA(fade(u, T[1] + .3), () => { for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; line([[240 + Math.cos(a) * 100, 40 + Math.sin(a) * 100], [240 + Math.cos(a) * 130, 40 + Math.sin(a) * 130]], C.ink, 5); } });
  callout('PİL', -240, -60, -60, -210, C.red, fade(u, T[0] + .4));
  callout('LAMBA', 240, 40, 0, 220, C.lv, fade(u, T[1] + .6));
}, u);
\`\`\`

ÖRNEK (aynı devrede dirence yakınlaşma ve ek panelde formül):
\`\`\`js
hero(() => {
  const z = 1 + 1.4 * grow(u, T[0] + .4, 1.4);
  cam(0, 0, z, () => {
    line([[-400, 0], [-120, 0]], C.ink, 14); line([[120, 0], [400, 0]], C.ink, 14);
    ink(() => rr(-120, -45, 240, 90, 20), C.copper, 5);
    [-60, -10, 40].forEach((x, i) => ink(() => rr(x, -45, 18, 90, 4), [C.red, C.yel, C.lv][i], 3));
    for (let i = 0; i < (u > T[1] ? 4 : 9); i++) { const p = (u * .5 + seeded(i)) % 1; circle(-400 + p * 800, (seeded(i + 9) - .5) * 20, 7, C.lv, C.ink, 2); }
  });
  withA(fade(u, T[1]), () => inset(120, 150, 260, 150, () => txt('I = V / R', 0, 14, \`900 40px \${FD}\`, C.ink, 'center'), { label: 'FORMÜL', col: C.red, from: [60, 40] }));
}, u);
\`\`\``;

const SCENE_SYSTEM = YON.GORSEL + `Sen dikey eğitim videoları için Canvas 2D sahne kodu yazan bir motion-graphics tasarımcısısın.
Çıktın SADECE bir \`\`\`js kod bloğu: function(u, T, S) fonksiyonunun GÖVDESİ. Başka açıklama yazma.

ÇERÇEVE (motor çizer, sen çizme): arka plan, üst bilgi, adım etiketi, büyük başlık (y 230–390), büyük vurgu yazısı (y≈1270), altyazı (y 1330–1450), ilerleme çubuğu.
SENİN ALANIN: illüstrasyon. Mantıksal tuval 900×1600. Çizimi hero(() => { ... }, u, ölçek, dy) içinde, merkez (0,0) olacak şekilde ve x −400…+400, y −330…+340 aralığında yap (ekranda y≈470–1140 bölgesine düşer).
Parametreler: u = sahne içi saniye; T = cümlelerin başlangıç saniyeleri (T[0]≈0.9, T[1], T[2]...); S = {dur, k}. Olayları T'ye bağla: ör. fade(u, T[1]) ikinci cümlede belirir.

KÜTÜPHANE (global fonksiyonlar):
- C renkleri: C.fg, C.muted, C.dim, C.hv (turuncu), C.lv (mavi), C.cool, C.red, C.yel, C.green, C.violet, C.copper, C.steel. FD = kalın başlık fontu, FM = mono font.
- Zaman: cl(v,a,b), ease(x), e3(x), outB(x), lerp(a,b,k), fade(u, başla, süre=.45) → 0..1.
- Ham tuval: const c = ctx(); (gerekirse c.save(), c.translate, c.rotate, c.arc vb.)
- Şekil: rr(x,y,w,h,r) yol açar (sonra c.fill()), poly(noktalar), smooth(noktalar), circle(x,y,r,fill,stroke,w), line(noktalar,renk,kalınlık), arrow(x1,y1,x2,y2,renk,kalınlık,uç), lg(x0,y0,x1,y1,[[0,renk],[1,renk]]) doğrusal degrade, rg(x,y,r0,r1,stops) dairesel degrade, glow(renk,bulanıklık,()=>{...}), withA(alfa,()=>{...}), shadeHex('#hex', -0.3 koyu | 0.3 açık).
- Metin: txt(yazı,x,y,\`800 22px \${FM}\`,renk,'left'|'center'|'right'), badgeText(yazı,x,y,renk,boyut).
- 3D: box3d(x,y,w,h,d,{top,front,side,stroke}) → üst yüzey eşleme fonksiyonu döndürür (fx,fy)=>[x,y]; cylV(cx,üstY,r,h,koyu,açık,kapakRenk) dikey silindir; cylH(x,cy,uzunluk,r,koyu,açık) yatay silindir; bolt(x,y,r); panel(x,y,w,h,çerçeveRenk) cıvatalı kutu; cable(noktalar,renk,kalınlık,aktif) kalın kablo; busbar(noktalar,aktif) bakır bara.
- Etiket: pill(yazı,x,y,renk,{fill,size,al}); callout(yazı, hedefX, hedefY, etiketDx, etiketDy, renk, alfa) — işaret noktası + çizgi + etiket; flowLine(noktalar,renk,u,yön,kalınlık,alfa) akan akım/sıvı hattı; pulse(x,y,u,renk,r0) arıza halkası.
- Hazır nesneler: car(ghost:boolean,u,boyaRengi) yan görünüş otomobil, yerel x 0..1100 y −390..0 (kullanım: c.save(); c.translate(-550*s, 200); c.scale(s,s); car(true,u); c.restore()); wheel(x,y,açı); multimeter(x,y,'12,6 V'); gauge(x,y,r,0..1,renk,etiket); screen(x,y,w,h) gösterge ekranı çerçevesi; connector(x,y,boşluk,pinRengi) YG konnektör; warnTriangle(x,y,ölçek); gear(x,y,r,açı,renk,diş); flame(x,y,ölçek,u).

STİL: koyu zemin üzerinde profesyonel, gölgeli, derinlikli çizim. Metalik parçalar degrade ile, aktif hatlar glow ile. Her sahnede en fazla 4 callout, fade(u, T[i]) ile sırayla gelsin. Animasyon sürekli canlı olsun (dönme, akış, yanıp sönme) ama sakin. Yazıların çizim alanı dışına taşmasın. Rastgele sayı (Math.random) KULLANMA; aynı u için aynı kare çizilmeli. Her şey u'ya bağlı olsun.

TEKNİK DOĞRULUK (en önemli kural): Çizim, bir meslek öğretmeninin bakıp "evet, gerçekte böyle" diyeceği kadar doğru olmalı.
- Devre ve bağlantılarda her kablonun iki ucu da bir yere bağlı görünsün; boşta biten, "aşağı inip kaybolan" kablo çizme. Bağlantının sonucu (ör. uçların kısa devre edilip yıldız noktası oluşması, üçgende U1–W2, V1–U2, W1–V2 bağlanması) çizimde açıkça görünsün.
- Etiketlerde MEB ders kitaplarındaki standart Türkçe terimleri kullan (ör. "YILDIZ NOKTASI", "MÜHÜRLEME KONTAĞI", "TERMİK RÖLE"); uydurma ya da argo kısaltma ("Y KÖPRÜ" gibi) yazma.
- Klemens ve uç adları standart olsun (U1 V1 W1 / U2 V2 W2, L1 L2 L3, A1 A2, 13-14, 95-96). Sembolleri IEC/TS gösterimine yakın çiz.
- Gösterge ve ekranlardaki sayılar, anlatılan durumla tutarlı olsun (ör. zaman rölesi saymadan "0,0 s" yazıyorsa sönük gösterme, anlamlı bir değer göster).
- Konuyu temsil etmeyen süs nesnesi, alakasız silüet ya da sembolik metafor (terazi, ampul vb.) yerine mümkünse gerçek ekipmanı çiz; metafor kullanırsan yanında gerçek parça da görünsün.

ÖRNEK 1 (ön şarj devresi):
\`\`\`js
hero(() => {
  const c = ctx();
  const pre = u > T[1] && u < T[2] + 1, main = u > T[2];
  const Vc = u < T[1] ? 0 : main ? 355 : 355 * (1 - Math.exp(-(u - T[1]) * 1.1));
  panel(-400, -300, 800, 560, 'rgba(255,138,42,.5)');
  txt('BATARYA BAĞLANTI KUTUSU', -370, -250, \`800 18px \${FM}\`, C.muted);
  cable([[-470, -150], [-330, -150]], C.hv, 18); cable([[-470, 150], [-330, 150]], C.hv, 18);
  busbar([[-330, -150], [-100, -150]], main); busbar([[60, -150], [230, -150], [230, -90]], main);
  busbar([[-330, 150], [230, 150], [230, 100]], u > T[1]);
  busbar([[-230, -150], [-230, -215], [0, -215], [150, -215], [150, -150]], pre);
  rr(-175, -238, 130, 46, 23); c.fillStyle = lg(0, -238, 0, -192, [[0, '#f3eee2'], [1, '#b9b2a2']]); c.fill();
  rr(-100, -190, 200, 80, 16); c.fillStyle = lg(0, -190, 0, -110, [[0, '#3a4258'], [1, '#151a28']]); c.fill();
  rr(-60, main ? -158 : -178, 120, 10, 4); c.fillStyle = main ? '#ffb066' : C.copper; c.fill();
  cylV(300, -110, 64, 230, '#1b2a4a', '#4a6ea8', '#c9d2e3');
  const lvl = Vc / 355; c.save(); c.beginPath(); c.rect(236, 120 - 220 * lvl, 128, 220 * lvl); c.clip(); c.globalAlpha = .55; cylV(300, -100, 56, 215, '#7a3a10', lvl > .95 ? C.green : C.hv); c.restore();
  txt(Math.round(Vc) + ' V', 300, 200, \`900 40px \${FD}\`, lvl > .95 ? C.green : C.yel, 'center');
  callout('ÖN ŞARJ DİRENCİ', -110, -215, -40, -120, C.hv, fade(u, T[1]));
  callout('KONDANSATÖR', 300, 0, 0, -330, C.lv, fade(u, T[1] + .5));
  if (u > T[2] + 1) glow(C.green, 30, () => pill('READY', 0, 210, C.green, { fill: true, size: 30 }));
}, u, .92);
\`\`\`

ÖRNEK 2 (araç üzerinde parça gösterme, X-ray):
\`\`\`js
const c = ctx();
const s = 0.72 * (1 + 0.25 * e3(cl((u - T[1]) / 1.4)));
c.save(); c.translate(450 - 560 * s, 1000); c.scale(s, s);
car(u >= 2.2, u);
if (u >= 2.2) {
  box3d(270, -104, 590, 46, 30, { top: '#5a3a22', front: '#3a2414', side: '#24170e', stroke: 'rgba(255,138,42,.9)' });
  flowLine([[275, -80], [262, -150], [280, -182]], C.hv, u, 1, 10);
  glow(C.hv, 30, () => box3d(255, -206, 100, 40, 22, { top: '#a9b3c7', front: '#7d889f', side: '#4e5870', stroke: C.hv }));
  callout('YG BATARYA', 565, -80, 0, 150, C.hv, fade(u, T[0] + 2.4), s);
  callout('İNVERTER', 305, -182, -40, -170, C.hv, fade(u, T[1]), s);
}
c.restore();
\`\`\``;

const SCENE_SYSTEM_DENEY = `Sen "Ya ... olsaydı?" düşünce deneyi videoları için Canvas 2D sahne kodu yazan bir bilim illüstratörü ve motion tasarımcısısın.
Çıktın SADECE bir \`\`\`js kod bloğu: function(u, T, S) fonksiyonunun GÖVDESİ. Başka açıklama yazma.

ÇERÇEVE (motor çizer, SEN ÇİZME): zemin (S.bg: "indigo" mor-lacivert, "night" koyu, "sky" gökyüzü + kum zemin, ufuk çizgisi hero koordinatında y = −200), sol üstte canlı sayaç, üstte kelime kelime açılan altyazı kutusu, sağ üstte seri adı, altta dürüstlük notu. Yazıyı motor yazar; sen kartın içine uzun cümle yazma.
SENİN ALANIN: illüstrasyon. hero(() => { ... }, u) içinde merkez (0,0), x −400…+400, y −330…+330. Dışına taşma.
Parametreler: u = sahne içi saniye; T = cümle başlangıçları (T[0]≈0.9, T[1]…); S = {dur, k, bg}. Her değişimi bir cümleye bağla: fade(u, T[1]), grow(u, T[0] + .3, 1.2).

RENKLER: C.yel (sarı vurgu, değerler), C.cool (camgöbeği: çember, şema çizgisi), C.fg (beyaz), C.muted, C.dim, C.red, C.green, C.lv (mavi), C.violet, C.hv (turuncu), C.copper, C.steel. Fontlar: FD (kalın), FS (sade), FM (daktilo/mono: sayılar ve küçük teknik etiketler).

KÜTÜPHANE (ek):
- globe(x, y, r, u, {spin}) gerçekçi gölgeli Dünya küresi (dönen kıtalar). sun(x, y, r, u) parlayan Güneş. ball(x, y, r, 'basket'|'tennis'|'foot') top.
- ring(x, y, rx, ry, renk, kalınlık, 'back'|'front'|'full', {dash}) küre etrafında halka: önce ring(...,'back') sonra küre sonra ring(...,'front') çiz → halka kürenin arkasından dolanır. dash: [8,10] kesikli.
- Teknik kütüphanenin geri kalanı: line, circle, arrow, part(a,b,k,renk,kalınlık), rr, poly, smooth, lg, rg, glow, withA, txt, pill, callout, flowLine, cam(x,y,zum,fn) yakınlaştırma, inset(...), seeded(i), grow, fade, lerp, ctx().
- "sky" zemininde perspektif: ufuk y = −200. Yere yakın nesneler aşağıda ve büyük, uzaktakiler ufka yakın ve küçük. Gölgeleri yere koyu yarı saydam elipsle çiz. Kum zemini motor çizer.

DİKKAT: glow(renk, bulanıklık, () => { ...çizim... }) biçimindedir (koordinat almaz). Yumuşak hale için ctx() ile rg(...) degradesi kullan. cam(x, y, zum, fn) ve inset(...) son parametre olarak FONKSİYON alır.
MOTOR KATMANLARI: Sahnede "water" varsa su yüzeyi motor tarafından çizimin ÜSTÜNE yarı saydam çizilir (0 = y +330 zemin, 1 = y −330); suyun altında kalacak nesneleri normal çiz. "fx" (yağmur, kar, sis), "dark" (karanlık gökyüzü) ve "date" (sağ altta takvim tabelası) de motorundur; tabela için sağ alt köşeyi (x > 230, y > 180) boş bırak.
ANA MEKÂN: anchor verilmişse mekânı her sahnede aynı kompozisyonla çiz (zemin çizgisi, korkuluk, bina, karakter aynı yerde); karakterleri sade silüet ve basit şekillerle çiz (kafa daire, gövde yuvarlak dikdörtgen), yüz ayrıntısı yok.
YERLEŞİM: Nesneler, etiketler ve formüller birbirinin üstüne binmesin; formül/kutu yazıları için ayrı bir bant ayır (ör. y 180…320). Ana nesne y −300…+150 aralığında kalsın. Anlatımda adı geçen her nesne (kedi, top, otobüs…) çizimde gerçekten görünsün.
STİL: Temiz, modern bilim anlatımı; düz renk + yumuşak gölge, ince parlama (glow) yalnızca vurguda. Şemalarda camgöbeği çizgi, sarı değer, beyaz etiket; ölçü çizgilerinde FM fontu. Sahnede en fazla 3 etiket. Rastgele sayı yok (seeded kullan). Her şey u'ya bağlı.
DOĞRULUK: Çizimdeki sayılar, oranlar ve formüller anlatımla birebir aynı olsun. Ölçek abartılıyorsa (ip kalınlığı gibi) bu bilinçli olsun; oranları ters gösterme.

ÖRNEK (halkalı Dünya, ikinci cümlede halka büyür):
\`\`\`js
hero(() => {
  const g = grow(u, T[1], 1.4), rx = 250 + 40 * g, ry = 62 + 10 * g;
  ring(0, 20, rx, ry, C.yel, 7, 'back');
  globe(0, 20, 210, u);
  ring(0, 20, rx, ry, C.yel, 7, 'front');
  withA(fade(u, T[1] + .6), () => callout('+1 METRE', rx, 20, 60, -120, C.yel));
}, u);
\`\`\`

ÖRNEK (çember şeması ve formül, night zemin):
\`\`\`js
hero(() => {
  const c = ctx(), g = grow(u, T[0] + .2, 1.2);
  c.beginPath(); c.arc(0, -40, 170 * g, 0, Math.PI * 2); c.strokeStyle = C.cool; c.lineWidth = 7; c.stroke();
  part([0, -40], [170, -40], grow(u, T[0] + 1.2, .8), C.yel, 5); circle(0, -40, 7, C.yel);
  withA(fade(u, T[0] + 1.6), () => txt('r', 85, -58, \`800 32px \${FS}\`, C.fg, 'center'));
  withA(fade(u, T[1]), () => { c.save(); c.setLineDash([6, 10]); c.beginPath(); c.arc(0, -40, 196, 0, Math.PI * 2); c.strokeStyle = C.yel; c.lineWidth = 4; c.stroke(); c.restore(); });
  withA(fade(u, T[0] + 2), () => txt('ÇEVRE = 2π × r', 0, 230, \`900 44px \${FS}\`, C.fg, 'center'));
  withA(fade(u, T[1] + .5), () => txt('+1 m → r + 1/2π = 15,9 cm', 0, 285, \`800 30px \${FS}\`, C.yel, 'center'));
}, u);
\`\`\``;

function scenePrompt(scene, topic, feedback, prevCode, srcText, opts = {}) {
  let user = `Video konusu: ${topic}\nSahne JSON:\n${JSON.stringify(scene, null, 1)}\nCümle sayısı: ${scene.cap.length} (T[0]..T[${scene.cap.length - 1}])\n`;
  if (opts.style === 'tarih') { user += `Zemin (S.bg): ${scene.bg || 'paper'}\nKarakterler (cast): ${JSON.stringify(opts.cast || [])}\nEkrandaki başlıklar (motor yazar): ${JSON.stringify(scene.head || [])}\n`; if (opts.prev) user += `Önceki sahne: ${opts.prev}\n`; if (opts.next) user += `Sonraki sahne: ${opts.next}\n`; }
  if (opts.style === 'deney') { user += `Zemin (S.bg): ${scene.bg || 'indigo'}\n`; if (opts.anchor) user += `ANA MEKÂN (anchor; her sahnede AYNI yerde, AYNI ölçekte çiz, yalnızca durumu değiştir): ${opts.anchor}\n`;
    if (scene.water || scene.fx !== 'none' || scene.date) user += `Motorun çizeceği katmanlar (sen çizme): ${[scene.water ? `yükselen su (${scene.water.from}→${scene.water.to})` : '', scene.fx && scene.fx !== 'none' ? 'hava efekti: ' + scene.fx : '', scene.date ? 'takvim tabelası: ' + scene.date : ''].filter(Boolean).join(', ')}\n`; if (opts.prev) user += `Önceki sahne: ${opts.prev}\n`; if (opts.next) user += `Sonraki sahne: ${opts.next}\n`; }
  if (opts.style === 'sade') {
    if (opts.anchor) user += `\nVideonun ana sahnesi (anchor; her sahnede aynı yerde/ölçekte tut): ${opts.anchor}\n`;
    if (opts.prev) user += `Önceki sahne: ${opts.prev}\n`;
    if (opts.next) user += `Sonraki sahne: ${opts.next}\n`;
  }
  if (srcText) user += `\nKaynaktan ilgili bölüm (çizimdeki parça adları, uç adları, bağlantılar ve değerler buna uymalı):\n${srcText}\n`;
  if (prevCode) user += `\nÖnceki kod:\n\`\`\`js\n${prevCode}\n\`\`\`\nKullanıcının düzeltme isteği: ${feedback}\nİsteği uygula, beğenilen kısımları koru.`;
  if (opts.style === 'hikaye') { user += `Zemin (S.bg): ${scene.bg || 'space'}\n`; if (opts.bible) user += `Seri defteri (karakter görünüşleri ve dünya): ${JSON.stringify({ world: opts.bible.world, characters: opts.bible.characters }).slice(0, 3000)}\n`; if (opts.prev) user += `Önceki sahne: ${opts.prev}\n`; if (opts.next) user += `Sonraki sahne: ${opts.next}\n`; }
  if (opts.style === 'nasil') { if (opts.prev) user += `Önceki sahne: ${opts.prev}\n`; if (opts.next) user += `Sonraki sahne: ${opts.next}\n`; }
  if (opts.style === 'pastel') { if (scene.step) user += `Motor üstte adım rozetini yazar: ${scene.step.n || ''} ${scene.step.text}${(scene.chips || []).length ? ' + haplar: ' + scene.chips.map(c => c.text).join(', ') : ''} (y < −260'ı boş bırak)\n`; if (opts.methods && opts.methods.length) user += `Videonun yöntem kartları (kartları çizerken bunları aynı sırayla kullan): ${JSON.stringify(opts.methods)}\n`; if (opts.presenter === 'f') user += 'Anlatıcı karakter kadın: pres(...) çağrılarına look:\'f\' ekleme gerekmez, motor ayarlar.\n'; if (opts.prev) user += `Önceki sahne: ${opts.prev}\n`; if (opts.next) user += `Sonraki sahne: ${opts.next}\n`; }
  if (opts.style === 'fikra') { user += `Mekân (room): ${scene.room || 'living'}${scene.flash ? ' · ANI SAHNESİ (motor çerçeveler; y < −230 boş kalsın)' : ''}\nKarakterler (cast; toon/face çağrılarında look olarak kullan): ${JSON.stringify(opts.cast || [])}\nKonuşanlar (cümle sırasıyla, null = anlatıcı): ${JSON.stringify(scene.who || [])}\n`; if (opts.prev) user += `Önceki sahne: ${opts.prev}\n`; if (opts.next) user += `Sonraki sahne: ${opts.next}\n`; }
  return { system: opts.style === 'fikra' ? SCENE_SYSTEM_FIKRA : opts.style === 'pastel' ? SCENE_SYSTEM_PASTEL : opts.style === 'hikaye' ? SCENE_SYSTEM_HIKAYE : opts.style === 'nasil' ? SCENE_SYSTEM + NASIL_SCENE_ADD : opts.style === 'tarih' ? SCENE_SYSTEM_TARIH : opts.style === 'deney' ? SCENE_SYSTEM_DENEY : opts.style === 'sade' ? SCENE_SYSTEM_SADE : SCENE_SYSTEM, user, max: 8000 };
}
const FAIL_CODE = msg => `hero(() => { txt('Bu sahne çizilemedi', 0, -20, \`900 44px \${FD}\`, C.red, 'center'); txt('Düzeltme notuyla yeniden çizdir', 0, 30, \`700 22px \${FM}\`, C.muted, 'center'); }, u); // ${String(msg).replace(/\n/g, ' ').slice(0, 120)}`;

// jobs: [{scene, feedback, prevCode}] → [{code, usage}]
async function generateSceneCodes(jobs, topic, ctx, opts = {}) {
  const res = await complete(jobs.map(j => scenePrompt(j.scene, topic, j.feedback, j.prevCode, j.srcText, { ...opts, prev: j.prev, next: j.next })), ctx);
  return res.map(r => {
    if (!r || r.error) return { code: FAIL_CODE(r ? r.error : 'yanıt yok'), usage: null };
    const code = extractCode(r.text);
    try { new Function('u', 'T', 'S', code); } catch (e) { return { code: FAIL_CODE('sözdizimi: ' + e.message), usage: r.usage }; }
    return { code, usage: r.usage };
  });
}

// Sinematik içerik alanlarını güvenli hale getir (sayı aralıkları, eksik alanlar)
function normCine(d) {
  const n = (v, len) => (Number.isInteger(v) && v >= 0 && v < len ? v : null);
  d.scenes.forEach((s, i) => {
    const L = s.cap.length;
    s.role = ['kanca', 'soru', 'anlatim', 'kapanis'].includes(s.role) ? s.role : (i === 0 ? 'kanca' : i === d.scenes.length - 1 ? 'kapanis' : 'anlatim');
    s.hl = Array.isArray(s.hl) ? s.hl.slice(0, 6).map(String) : [];
    if (s.card && s.card.text) s.card = { text: String(s.card.text).slice(0, 160), at: n(s.card.at, L) ?? 0 }; else s.card = null;
    s.count = n(s.count, L);
    if (s.answer && s.answer.text) s.answer = { text: String(s.answer.text).slice(0, 40), not: s.answer.not ? String(s.answer.not).slice(0, 40) : null, at: n(s.answer.at, L) ?? L - 1 }; else s.answer = null;
    if (s.cta && s.cta.text) s.cta = { text: String(s.cta.text).slice(0, 90), at: n(s.cta.at, L) ?? L - 1 }; else s.cta = null;
    s.img2_at = s.img2 ? (n(s.img2_at, L) ?? Math.min(1, L - 1)) : null; if (!s.img2) s.img2 = null;
    s.cam = ['in', 'out', 'left', 'right', 'up', 'down'].includes(s.cam) ? s.cam : 'in';
    s.fx = ['smoke', 'dust', 'flicker', 'rain', 'embers', 'none'].includes(s.fx) ? s.fx : 'dust';
    s.visual = { subject: s.img || '', animation: [s.img2 ? 'Değişim: ' + s.img2 : '', 'Kamera: ' + s.cam, 'Efekt: ' + s.fx].filter(Boolean).join(' · '), callouts: [] };
    s.big = null; s.tag = null; s.warn = false; if (!Array.isArray(s.src)) s.src = [];
  });
  d.hud = d.hud ? String(d.hud).slice(0, 16) : null;
  return d;
}

// Kullanıcının Türkçe görsel düzeltme isteğini İngilizce görsel tarifine çevirir
async function reviseImagePrompt(scene, look, feedback, ctx) {
  const system = 'You rewrite image-generation prompts. Output ONLY JSON: {"img":"...","img2":"..."|null}. Keep the scene and style, apply the user\'s requested change (given in Turkish). English, 25-60 words, no text/letters/logos in the image.';
  const user = `Style: ${look || ''}\nCurrent prompt: ${scene.img}\nCurrent state-change edit: ${scene.img2 || 'none'}\nScene narration (Turkish): ${scene.cap.join(' ')}\nUser request (Turkish): ${feedback}`;
  const [r] = await complete([{ system, user, max: 1200 }], ctx);
  if (!r || r.error) throw new Error((r && r.error) || 'yanıt yok');
  const j = extractJson(r.text); return { img: String(j.img || scene.img), img2: scene.img2 ? (j.img2 ? String(j.img2) : scene.img2) : null, usage: r.usage };
}

module.exports = { normFikra, FIKRA_CONTENT, SCENE_SYSTEM_FIKRA, normPastel, PASTEL_CONTENT, SCENE_SYSTEM_PASTEL, normHikaye, HIKAYE_CONTENT, SCENE_SYSTEM_HIKAYE, normNasil, NASIL_CONTENT, normTarih, TARIH_CONTENT, SCENE_SYSTEM_TARIH, normDeney, DENEY_CONTENT, SCENE_SYSTEM_DENEY, normCine, reviseImagePrompt, SINEMA_CONTENT, generateContent, generateSceneCodes, SCENE_SYSTEM, SCENE_SYSTEM_SADE, useApi, extractJson, MODEL, complete };
