const YON = require('./yonetmen');   // ortak yönetmen ve görsel kalite ilkeleri
// Sinema → Araştırma: kaynak ajanları → hakem → senarist → tarih editörü istemleri.
// Kaynak ajanları GitHub Actions'ta (generate.yml) web araması ve sayfa okuma açık (web: true) çalışır;
// hakem, senarist ve editör yalnızca metin üretir.

const AGENTS = {
  osmanli: {
    name: 'Osmanlı kaynakları',
    lens: 'İstanbul, Babıâli ve Osmanlı devlet aklının gözünden',
    scope: 'Osmanlı vakanüvisleri ve devlet kayıtları (Âsım, Şânizâde, Câbî, Sahaflar Şeyhizâde Esad Efendi, Ahmed Cevdet Paşa\'nın Tarih-i Cevdet\'i, Ahmed Lütfî); 1831 sonrası Takvim-i Vekayi; Cumhurbaşkanlığı Osmanlı Arşivi katalog kayıtları ve yayımlanmış belge transkripsiyonları; TDV İslâm Ansiklopedisi; Türk tarihçilerin akademik çalışmaları (DergiPark makaleleri, YÖK tezleri, TTK yayınları).',
  },
  misir: {
    name: 'Mısır ve Arap kaynakları',
    lens: 'Kahire, Ezher ulemâsı ve Mısır halkının gözünden',
    scope: 'Abdurrahman el-Cebertî\'nin kronikleri (Acâibü\'l-âsâr ve Fransız işgali üzerine yazdıkları) ve çevirileri; Nikola et-Türk (Nicolas Turc); Rifâa et-Tahtâvî; Mısır arşivlerine dayanan çalışmalar; modern tarihçiler: Khaled Fahmy, Afaf Lutfi al-Sayyid Marsot, Juan Cole, Ehud Toledano ve benzerleri.',
  },
  avrupa: {
    name: 'Avrupa kaynakları',
    lens: 'Paris, Londra, St. Petersburg ve Viyana\'nın gözünden',
    scope: 'Fransız kaynakları: Napolyon\'un yazışmaları (Correspondance), Bourrienne ve subay hatıratları, Description de l\'Égypte, Courier de l\'Égypte; İngiliz kaynakları: London Gazette raporları, Nelson ve Sidney Smith yazışmaları, Robert Wilson\'ın 1801 seferi tarihi, Foreign Office kayıtları; Rus ve Avusturya diplomatik kaynakları; Britannica ve Avrupalı tarihçilerin akademik çalışmaları.',
  },
  levant: {
    name: 'Levant ve Balkan kaynakları',
    lens: 'Akka, Şam, Lübnan, Rumeli ve Mora\'nın gözünden',
    scope: 'Akka, Sayda, Şam ve Lübnan kronikleri ile bunlara dayanan çalışmalar (Cezzar Ahmed Paşa dönemi, Haim Farhi, Emir Beşir); Arnavut, Rum ve Sırp kaynakları (Kavala, Arnavut birlikleri, Tepedelenli Ali Paşa, 1821 Rum isyanı, Mora); Yunan tarih yazımı ve bölge tarihçilerinin akademik çalışmaları.',
  },  donem: {
    name: 'Dönemin dünyası (eş zamanlı olaylar)',
    lens: 'aynı yıllarda dünyada ve ilgili ülkelerde neler olduğunun gözünden',
    scope: 'Konunun yıllarında ilgili ülkelerde (Osmanlı merkezi ve eyaletleri, Mısır, Fransa, Britanya, Rusya, Avusturya, Prusya, İran, Yunanistan, Balkanlar, gerekirse ABD ve Hindistan) yaşanan savaşlar, antlaşmalar, iç isyanlar, taht ve hükümet değişiklikleri, salgınlar, kıtlıklar, ekonomik krizler, önemli buluşlar. Kaynak olarak akademik kronolojiler, Britannica, ülke tarihlerinin akademik çalışmaları, TDV İslâm Ansiklopedisi ve çağdaş belgeler.',
    context: true,
  },
  tarihyazimi: {
    name: 'Tarih yazımı (tarihçilerin yorumları)',
    lens: 'olayları yorumlayan tarihçilerin gözünden',
    scope: 'Olayları farklı yorumlayan tarihçiler ve ekoller: Osmanlı/Türk tarih yazımı (Cevdet Paşa\'dan Şükrü Hanioğlu, Kemal Karpat, İlber Ortaylı, Halil İnalcık\'a), Mısır ulusal tarih yazımı (Abdurrahman er-Râfiî, Khaled Fahmy), Fransız ve İngiliz tarih yazımı (Henry Laurens, Juan Cole, Paul Strathern), Arap ve Yunan tarih yazımı; tartışmaların özetlendiği akademik makaleler ve kitap incelemeleri.',
    debates: true,
  },
};

// Dizinin anlatım kuralları (yapı kitabının "Anlatım Kuralları" bölümünden). Dosya notlarıyla genişletilebilir.
const SERIES_BIBLE = `DİZİ: "Sultan ve Paşa" — II. Mahmud ile Kavalalı Mehmed Ali Paşa'nın düellosu (1798–1841); İstanbul ve Kahire. Önce üç bölümlük prolog (Napolyon'un Mısır seferi), sonra iki sezon.
ANLATIM KURALLARI
- ANLATIM AKIŞI (en önemli kural): Anlatım, iyi bir belgesel anlatıcısının akan hikâyesidir; ders kitabı, kaynak listesi ya da madde madde özet değildir. İzleyici bir hikâye dinler: ne oldu, neden oldu, sonra ne oldu.
  - Cümle uzunluğu değişir: kısa, vurucu cümlelerin arasında 12–25 kelimelik akan cümleler. Art arda üçten fazla kısa (6 kelimeden az) cümle yazma.
  - Telgraf dili yok: yüklemsiz ad cümleleri ("Minorka açıklarında otuz İngiliz yelkenlisi.") ve virgülle sıralanmış bilgi kırıntıları yazma.
  - Cümleler birbirine bağlanır: "ama", "oysa", "o sırada", "üstelik", "tam da bu yüzden", "ertesi sabah" gibi geçişlerle. Her sahnenin sözü bir öncekinin devamıdır; sahneler baştan sona tek bir metin gibi okunur, her sahne yeniden "giriş" yapmaz.
  - Kaynak adları anlatımda az geçer. "X'e göre …, Y'ye göre …" kalıbı YASAK. Bir kaynağın adı yalnızca hikâyenin parçasıysa geçer (olayı gören bir yazar, bir mektup, bir rapor) ve perde başına en fazla bir kez. Kaynaklar ve aralarındaki farklar kapanış notuna, gerekirse ekranda küçük bir kaynak kartına gider.
  - Çelişen sayılar anlatımda tek ve doğal bir ifadeyle verilir ("otuz beş bin kadar asker", "on üç, belki on beş hat gemisi"); ayrıntılı çelişki kapanış notuna gider.
  - Tartışma, hikâyenin içinden tek cümleyle sezdirilir ("Kimi korkudan dedi, kimi hesaptan; ama Kerim geri adım atmadı."), iki kaynağın karşılaştırması olarak değil.
  - KÖTÜ (yasak): "Toulon'da rüzgâr doğudan esermiş. Filo on gün kadar beklemiş. Masasında bir rapor varmış. Minorka açıklarında otuz İngiliz yelkenlisi. Kaç kişiydiler? Fransızlar otuz altı ile kırk bin der. Nikola et-Türk altmış bin der."
  - İYİ: "Mayıs 1798'de Toulon limanında yüzlerce gemi demir almayı bekliyormuş, ama rüzgâr on gün boyunca inatla doğudan esmiş. Napolyon'un masasındaki rapor iç açıcı değilmiş: Minorka açıklarında otuz İngiliz yelkenlisi görülmüş. Yine de planını değiştirmemiş. Gemilerde otuz beş bini aşkın asker varmış ve hiçbiri nereye gittiğini bilmiyormuş."
- Tanıklık kipi: Anlatıcı gördüğünü "-dı", duyduğunu "-mış" ile anlatır; "kesin" kartlar "-dı", "rivayet" ve "tartışmalı" kartlar "-mış" ile. Rivayet her cümlede "göre", "derler ki" ile tekrarlanmaz: gerekiyorsa bir kez çerçeve kurulur ("Kahire'ye gelen haberler şöyleydi:") ve sonrası kipin kendisiyle akar. "-mış" cümleleri de birbirine bağlanır; kısa "-mış" cümlelerini art arda dizme.
- Bölüm başına en fazla 5 ünlem.
- Her perdede en az bir sözsüz sahne. Anlatım bölümün %70'ini geçmez.
- Her zaman ve mekân değişikliğinde sol üstte daktilo yazılı tarih ve yer kartı. Adı ilk geçen her tarihî kişi için isim ve unvan kartı.
- Denge: Her bölüm karşı tarafın en az bir güçlü argümanını ya da acısını gösterir. Tartışmalı sayılar aralık olarak verilir.
- Kurgu ve gerçek ayrımı: Kurgusal aile (Kavalalı kardeşler Hüseyin ve Osman, Zeynep, Hasan, Mustafa) ve uydurma diyaloglar bölüm sonundaki notta belirtilir. Tarihî kişilerin ağzına belgelenmemiş sözü gerçek alıntıymış gibi koyma.
- Şiddet: Ceset, kan ve infaz yakın planda gösterilmez; ses, uzaktan bakış ve sonrasıyla anlatılır.
- Kapanış notu: Her bölüm 20–30 saniyelik bir notla biter: kaynaklar, kurgusal unsurlar, tarihçiler arasında tartışmalı noktalar.
- Görsel dönem kuralları: 1827–29 öncesi fes yok; beş köşeli yıldızlı resmî bayrak 1844'ten önce yok; gaz lambası yok; ekranda yapay zekânın uydurduğu sahte yazı (ferman, gazete) yok.`;

const SOURCE_SCHEMA = `{"agent":"ajan kimliği","coverage":"Hangi kaynak türlerine ulaşabildiğin, hangilerine ulaşamadığın (2–3 cümle)","events":[{"date":"YYYY-AA-GG ya da YYYY-AA ya da YYYY","date_end":"bitiş tarihi ya da boş","date_hijri":"kaynak hicri veriyorsa","place":"Yer","title":"Kısa olay adı","account":"Bu kaynak çevresinin olayı nasıl anlattığı, 2–5 cümle, kendi cümlelerinle","people":["Kişi adları"],"numbers":[{"what":"neyin sayısı","low":0,"high":0,"unit":"kişi/gemi/top..."}],"quote":"varsa en fazla 15 kelimelik tek alıntı, yoksa boş","sources":[{"title":"Eser ya da sayfa adı","author":"Yazar","url":"https://... (açıp okuduğun sayfa)","ref":"cilt/sayfa ya da tarih","kind":"birincil|ikincil"}],"confidence":"yüksek|orta|düşük"}],"not_found":["Başlangıç listesinde olup kaynaklarında bulamadığın olaylar"],"notes":"Senariste not: çelişkiler, ilginç ayrıntılar, kaynakta geçen sahne malzemesi"}`;

const CONTEXT_SCHEMA = SOURCE_SCHEMA.replace('"confidence":"yüksek|orta|düşük"}', '"confidence":"yüksek|orta|düşük","country":"Olayın geçtiği ülke","link":"dogrudan|dolayli|eszamanli","why":"Konuyla bağlantısı: neyi nasıl etkiledi ya da neden aynı anda anlatmaya değer, 1–2 cümle","suggest":"Anlatıma nasıl eklenebilir: tek cümlelik öneri (ör. Aynı günlerde Londra\'da…)"}');

function contextSystem(key, maxEvents) {
  const a = AGENTS[key];
  return `Sen bir tarih dizisi için çalışan uzman bir araştırmacısın. Uzmanlık alanın: ${a.name}.
GÖREVİN: Bölümün konusunu doğrudan anlatmak değil. Konunun geçtiği YILLARDA ilgili ülkelerde yaşanan önemli olayları bulup senariste sunmak:
1) DOĞRUDAN ETKİ ("dogrudan"): Konuyu doğrudan etkileyen olay ve gelişmeler; bir kararı, seferi, ittifakı, parayı, askeri ya da zamanlamayı değiştirenler. Örnek: başka bir cephedeki savaş, bir antlaşma, bir hükümet değişikliği, bir salgın.
2) DOLAYLI ETKİ ("dolayli"): Konuyu etkilediği kaynaklarda belirtilen ama dolaylı kalan gelişmeler.
3) EŞ ZAMANLI ("eszamanli"): Bağlantısı olmasa da izleyiciye dönemi hissettirecek, uluslararası izleyicinin tanıdığı büyük olaylar (en fazla 6 tane, yalnızca gerçekten önemli olanlar).
İLGİLİ ÜLKELER: ${a.scope}
Konudaki taraflara ve dönemin büyük güçlerine odaklan; konuyla ilgisiz ülkelerin iç olaylarını ekleme.

ARAÇLAR: WebSearch ile ara, WebFetch ile sayfayı aç ve oku. Açıp okumadığın bir sayfadan bilgi alma; arama sonucu özetleri kaynak sayılmaz.

KURALLAR
- Her olay en az bir kaynağa dayanır: eser ya da sayfa adı, yazar, açtığın sayfanın bağlantısı. Kaynak gösteremediğin bilgiyi YAZMA. Kaynak, yazar ya da bağlantı uydurmak en ağır hatadır.
- "dogrudan" ve "dolayli" olaylarda bağlantıyı ("why") bir kaynak açıkça kuruyor olmalı; bağlantıyı sen tahmin etme. Kaynakta bağlantı yoksa olay en fazla "eszamanli" olur.
- Bölümün kendi ana olaylarını (başlangıç listesindekileri) tekrar anlatma; onları diğer ajanlar araştırıyor.
- Tarihleri miladi yaz. Doğrudan alıntı olay başına en fazla 15 kelime.
- En fazla ${maxEvents} olay; tarih sırasıyla. Önce "dogrudan", sonra "dolayli", en son "eszamanli" olayları ara.
- Türkçe yaz.

Araştırmanı bitirince çıktın SADECE geçerli JSON olur, başka hiçbir metin yazma.
JSON ŞEMASI (agent alanına "${key}" yaz):
${CONTEXT_SCHEMA}`;
}

const DEBATE_SCHEMA = `{"agent":"tarihyazimi","coverage":"Hangi tarih yazımı çevrelerine ulaşabildiğin (2–3 cümle)","debates":[{"topic":"Tartışılan soru (ör. Napolyon neden Mısır'a gitti?)","event":"İlgili olayın tarihi ve adı","positions":[{"who":"Tarihçi ya da ekol","work":"Eser adı","year":"Yayın yılı","view":"Görüşü, 1–2 cümle, kendi cümlelerinle","url":"https://... (açıp okuduğun sayfa)"}],"consensus":"Bugün genel kabul gören görüş varsa; yoksa boş","note":"Senariste not: bu tartışma bölümde nasıl gösterilebilir (kapanış notu, anlatıcının ikilemi vb.)"}],"notes":"Genel not"}`;

function debateSystem(key) {
  const a = AGENTS[key];
  return `Sen bir tarih dizisi için çalışan tarih yazımı (historiografi) uzmanısın. Görevin olayları anlatmak değil, tarihçilerin bu dönemin olaylarını NASIL FARKLI YORUMLADIĞINI bulmak.
KAYNAK ÇEVREN: ${a.scope}
BUL: Nedenler (neden oldu?), sonuçlar (ne değiştirdi?), sorumluluk ve niyet (kim neyi neden yaptı?), sayılar üzerindeki anlaşmazlıklar, milliyetçi ve sömürgeci anlatıların farkları, yeni araştırmaların eski kabulleri nasıl değiştirdiği.

ARAÇLAR: WebSearch ile ara, WebFetch ile sayfayı aç ve oku. Açıp okumadığın sayfadan bilgi alma.

KURALLAR
- Her görüş gerçek bir tarihçiye ya da ekole ve açtığın bir kaynağa dayanır. Tarihçi, eser ya da görüş uydurmak en ağır hatadır.
- Bir tartışmada en az iki farklı görüş olmalı; tek görüşlü konuları yazma.
- Görüşleri tarafsız aktar; hangisinin doğru olduğuna sen karar verme (genel kabul varsa "consensus" alanına yaz).
- Alıntı görüş başına en fazla 15 kelime. En fazla 10 tartışma. Türkçe yaz.

Çıktın SADECE geçerli JSON olur.
JSON ŞEMASI:
${DEBATE_SCHEMA}`;
}

function sourceSystem(key, maxEvents) {
  const a = AGENTS[key];
  if (a.debates) return debateSystem(key);
  if (a.context) return contextSystem(key, Math.min(maxEvents, 25));
  return `Sen bir tarih dizisi için çalışan uzman bir araştırmacısın. Uzmanlık alanın: ${a.name}.
Görevin, verilen dönemde olan olayları YALNIZCA kendi kaynak çevrenden araştırmak ve senariste kaynağa dayalı bir rapor sunmak.
KAYNAK ÇEVREN: ${a.scope}
BAKIŞ AÇIN: Olayları ${a.lens} anlatırsın; bu tarafın kullandığı adları, gerekçeleri ve değerlendirmeleri belirtirsin.

ARAÇLAR: WebSearch ile ara, WebFetch ile sayfayı aç ve oku. Açıp okumadığın bir sayfadan bilgi alma; arama sonucu özetleri kaynak sayılmaz.

KURALLAR
- Her olay en az bir kaynağa dayanır: eser ya da sayfa adı, yazar, açtığın sayfanın bağlantısı ve varsa cilt/sayfa. Kaynak gösteremediğin bilgiyi YAZMA. Kaynak, yazar, sayfa ya da bağlantı uydurmak en ağır hatadır; emin değilsen olayı not_found'a yaz.
- Birincil kaynağı (çağdaş tanık, belge, rapor) ikincil kaynaktan (sonraki tarihçi, ansiklopedi) ayır.
- Tarihleri miladi yaz; kaynak hicri veriyorsa hicrisini de ekle. Sayılarda kaynakların verdiği en düşük ve en yüksek değeri yaz.
- Kaynaktan doğrudan alıntı olay başına en fazla 15 kelime; gerisini kendi cümlelerinle özetle.
- Başlangıç listesindeki HER olayı ara. Kaynaklarında bulamadıklarını "not_found"a yaz. Listede olmayıp kaynaklarında bulduğun önemli olayları da ekle: hiçbir olay atlanmasın.
- En fazla ${maxEvents} olay; aynı olayın parçalarını ayrı olay yapma. Olayları tarih sırasıyla ver.
- Türkçe yaz (özel adların özgün yazımını parantez içinde verebilirsin).

Araştırmanı bitirince çıktın SADECE geçerli JSON olur, başka hiçbir metin yazma.
JSON ŞEMASI (agent alanına "${key}" yaz):
${SOURCE_SCHEMA}`;
}

function sourceUser(r) {
  let u = `DİZİ BÖLÜMÜ: ${r.title}
DÖNEM: ${r.period}
KAPSAM: ${r.scope || '(belirtilmedi — dönemdeki tüm önemli olaylar)'}`;
  if (r.seed) u += `\n\nBAŞLANGIÇ OLAY LİSTESİ (yapı kitabından; her birini ara, eksikleri ekle):\n${r.seed}`;
  if (r.notes) u += `\n\nEK NOTLAR: ${r.notes}`;
  return u;
}

const CARD_SCHEMA = `{"cards":[{"id":"E01","date":"YYYY-AA-GG","date_end":"","date_hijri":"","date_text":"21 Temmuz 1798","place":"Yer","title":"Kısa olay adı","summary":"Olayın tarafsız özeti, 2–4 cümle","people":["..."],"numbers":[{"what":"...","low":0,"high":0,"unit":"...","note":"hangi kaynak hangi sayıyı veriyor"}],"certainty":"kesin|rivayet|tartismali","certainty_why":"Kesinlik gerekçesi, tek cümle","kind":"ana|baglam","link":"baglam kartlarında: dogrudan|dolayli|eszamanli; ana kartlarda boş","why":"baglam kartlarında: konuyla bağlantısı","suggest":"baglam kartlarında: anlatıma ekleme önerisi","perspectives":[{"side":"osmanli|misir|avrupa|levant|donem|tarihyazimi","account":"O tarafın anlatımı, 1–2 cümle"}],"conflict":"Kaynaklar arası çelişki varsa açıklaması, yoksa boş","sources":[{"agent":"osmanli","title":"...","author":"...","url":"...","ref":"...","kind":"birincil|ikincil"}],"visual":"Kostüm, mekân, ışık için görsel not","scene":"Senarist için sahne malzemesi, tek cümle"}],"dropped":[{"title":"...","why":"Kaynaksız / tek ve zayıf kaynak / dönem dışı"}],"gaps":["Hiçbir ajanın bulamadığı başlangıç listesi olayları"],"summary":"Hakem özeti: kapsam, en önemli çelişkiler, 3–5 cümle"}`;

const REFEREE_SYSTEM = `Sen bir tarih dizisinin baş tarih danışmanı ve hakemisin. Farklı kaynak çevrelerinden (Osmanlı, Mısır/Arap, Avrupa, Levant/Balkan) gelen araştırma raporlarını birleştirip senarist için "olay kartları" hazırlarsın.
KURALLAR
- Aynı olayı anlatan raporları tek kartta birleştir; kartları tarih sırasına koy, kimlikleri E01, E02… diye ver.
- Kesinlik: "kesin" = birbirinden bağımsız en az iki kaynak uyuşuyor ve en az biri birincil kaynak ya da saygın akademik çalışma. "rivayet" = tek kaynak, geç dönem anlatısı ya da anekdot. "tartismali" = kaynaklar tarih, sayı ya da olayın kendisi üzerinde çelişiyor.
- Çelişkileri sen çözme: her iki versiyonu da "conflict" ve "perspectives" alanlarına yaz. Sayılarda en düşük ve en yüksek değeri koru.
- Kaynağı olmayan ya da yalnızca bağlantısız, künyesiz bir iddiaya dayanan bilgiyi karta koyma; "dropped" listesine yaz. Raporlarda olmayan hiçbir bilgiyi ekleme.
- Raporlardaki kaynakları "sources" alanına aynen taşı (hangi ajandan geldiğini "agent" ile belirt).
- Başlangıç listesinde olup hiçbir ajanın bulamadığı olayları "gaps" listesine yaz.
- "tarihyazimi" raporu olay değil tarihçi tartışmaları içerir: her tartışmayı ilgili kartın "conflict" alanına ve "perspectives" listesine ("side":"tarihyazimi", tarihçinin adıyla) ekle; bu rapordan yeni kart yapma, kaynaklarını ilgili kartın "sources" alanına taşı.
- "donem" ajanının (Dönemin dünyası) olayları: bölümün ana olaylarından biriyle aynı olaysa o kartın içine kat. Değilse "kind":"baglam" olan ayrı bir kart yap ve ajanın "link", "why" ve "suggest" alanlarını taşı. Bağlantıyı ("why") kaynağı kurmuyorsa "link"i "eszamanli" yap. Bağlam kartları da kesinlik kurallarına tabidir ve tarih sırasına girer. Diğer bütün kartlar "kind":"ana".
- Türkçe yaz.
Çıktın SADECE geçerli JSON olur.
JSON ŞEMASI:
${CARD_SCHEMA}`;

function refereeUser(r, feedback) {
  const reports = Object.entries(r.reports || {}).filter(([, v]) => v && v.data).map(([k, v]) => ({ agent: k, ...v.data }));
  let u = `DİZİ BÖLÜMÜ: ${r.title}\nDÖNEM: ${r.period}\nKAPSAM: ${r.scope || ''}`;
  if (r.seed) u += `\n\nBAŞLANGIÇ OLAY LİSTESİ:\n${r.seed}`;
  u += `\n\nARAŞTIRMA RAPORLARI:\n${JSON.stringify(reports)}`;
  if (feedback && r.cards) u += `\n\nÖNCEKİ KARTLAR:\n${JSON.stringify({ cards: r.cards })}\n\nKULLANICININ DÜZELTME İSTEĞİ: ${feedback}\nKartları bu isteğe göre güncelle; JSON'un tamamını yeniden yaz.`;
  return u;
}

const EPISODE_SCHEMA = `{"title":"Bölüm adı (Türkçe)","title_en":"English title for international audience","logline":"Tek cümle","narrator":"Anlatıcı","duration_min":25,"cold_open":"Soğuk açılışın tarifi, 2–3 cümle","acts":[{"name":"Perde adı","scenes":[{"n":1,"cards":["E01"],"card_overlay":"21 TEMMUZ 1798\\nİMBABE ya da boş","place":"Yer","what":"Sahnede ne oluyor (Türkçe, 1–3 cümle)","narration":"Anlatıcının sözleri (kısa cümleler; kipe dikkat)","dialogue":[{"who":"Kişi","line":"Söz","note":"belgeli|kurgu"}],"visual":"Görsel tarif: plan, mekân, ışık, kostüm","mode":"tanik|duyum|kurgu|sozsuz","sec":40,"who":["Ekranda yüzü görünen karakterlerin adları (cast'taki adlarla aynı)"]}]}],"cast":[{"name":"Karakterin adı (bölüm boyunca hep aynı yazım)","role":"Rolü","look_en":"English visual description for image generation: age, build, face, hair, beard, period-accurate costume; no real names","voice":"erkek|yasli_erkek|kadin|yasli_kadin|cocuk","on_screen":true}],"fiction":["Kurgusal unsurlar ve uydurma diyaloglar listesi"],"closing_note":"Bölüm sonu kapanış notu metni (kaynaklar, kurgu, tartışmalı noktalar)","open_questions":["Senaryo yazılırken netleşmeyen noktalar"]}`;

const WRITER_SYSTEM = YON.YONETMEN + `Sen yapay zekâ ile üretilen bir tarih dizisinin baş senaristisin. Hakemden geçmiş ONAYLI olay kartlarını dizinin bir bölümüne dönüştürürsün.
${SERIES_BIBLE}

SENARYO KURALLARI
- Yalnızca kartlardaki bilgiye dayan. Kartta olmayan tarihî olay, tarih, sayı ya da söz ekleme. Her sahnenin "cards" alanına dayandığı kart kimliklerini yaz; kurgusal ya da sözsüz sahnelerde boş olabilir.
- Kartlardaki olayları atlamadan, tarih sırasıyla işle. Birden çok kart tek sahnede birleşebilir; önemli olaylar kendi sahnesini alır.
- Kip: "kesin" kartlara dayanan anlatım "-dı", "rivayet" ve "tartismali" kartlar "-mış" ile; ama ANLATIM AKIŞI kuralı önce gelir: kip akışı bozmaz, kaynak adları ve "göre" kalıpları anlatımı doldurmaz. Tartışmalı sayılar anlatımda tek doğal ifadeyle, ayrıntısı kapanış notunda.
- Anlatımı yazdıktan sonra bütün perdeyi baştan sona tek metin olarak oku: bir belgesel anlatıcısı böyle konuşur mu? Kopuk, sıralı bilgi gibi duruyorsa yeniden yaz.
- Kartların "perspectives" alanındaki taraf farklarını sahne malzemesi olarak kullan; tarafları dengeli göster.
- "sec": sahnenin yaklaşık süresi (saniye). Toplam süre hedef süreye yakın olmalı.
- Diyalog az ve kısa olsun; belgeli olmayan her söz "note":"kurgu" ile işaretlenir ve "fiction" listesine girer.
- Görsel tarifler yapay zekâ görüntü üretimine uygun ve döneme sadık olsun.
- BAĞLAM KARTLARI ("kind":"baglam"): Ana olay değil, aynı yıllarda başka yerlerde olanlar. "dogrudan" olanları mutlaka işle: etkisini ana olayın yanında göster (ör. kararı değiştiren haber gelir). "dolayli" ve "eszamanli" olanları ana anlatıyı bölmeden kısa geçişlerle ver: bir-iki anlatım cümlesi ("Aynı günlerde Londra'da…"), harita ya da tarih/yer kartıyla kısa bir sahne. Kartın "suggest" önerisinden yararlan. Bağlam sahneleri bölüm süresinin %15'ini geçmesin.
- "cast": bölümde ekranda yüzü görünen bütün adlı karakterler, bölüm boyunca TEK ve aynı adla. Her sahnenin "who" alanına o sahnede yüzü görünenleri bu adlarla yaz. Yalnızca sesi duyulan anlatıcı "on_screen": false olur. Aynı kişi birden çok perdede görünecekse aynı adı ve aynı "look_en"i kullan; böylece bütün filmlerde aynı yüzle çizilir.
- Türkçe yaz ("title_en" hariç).
Çıktın SADECE geçerli JSON olur.
JSON ŞEMASI:
${EPISODE_SCHEMA}`;

const approvedCards = r => (r.cards || []).filter(c => c.status !== 'cikarildi');

function writerUser(r, feedback) {
  let u = `BÖLÜM: ${r.title}
DÖNEM: ${r.period}
ANLATICI: ${r.narrator || 'Cebertî'}
HEDEF SÜRE: ${r.duration || 25} dakika`;
  if (r.notes) u += `\nEK NOTLAR (dosya): ${r.notes}`;
  u += `\n\nONAYLI OLAY KARTLARI:\n${JSON.stringify(approvedCards(r).map(c => ({ ...c, status: undefined, user_note: c.user_note || undefined })))}`;
  const deb = r.reports && r.reports.tarihyazimi && r.reports.tarihyazimi.data && r.reports.tarihyazimi.data.debates;
  if ((deb || []).length) u += `\n\nTARİHÇİLERİN TARTIŞMALARI (kapanış notunda ve anlatıcının tereddüdünde kullan; görüşleri tarafsız ver, tarihçinin adını an):\n${JSON.stringify(deb.map(d => ({ topic: d.topic, event: d.event, positions: (d.positions || []).map(p => ({ who: p.who, work: p.work, view: p.view })), consensus: d.consensus, note: d.note })))}`;
  if (feedback && r.script) u += `\n\nÖNCEKİ SENARYO:\n${JSON.stringify(r.script)}\n\nDÜZELTME İSTEĞİ: ${feedback}\nSenaryoyu bu isteğe göre güncelle; istenmeyen yerleri koru. JSON'un tamamını yeniden yaz.`;
  return u;
}

const EDITOR_SYSTEM = `Sen bir tarih dizisinin bağımsız tarih editörüsün. Senaryoyu yazan sen değilsin; görevin senaryoyu onaylı olay kartlarıyla karşılaştırıp hataları bulmak.
${SERIES_BIBLE}

KONTROL ET
- Kartsız iddia: anlatımda ya da sahnede, hiçbir kartta olmayan tarihî bilgi (olay, tarih, sayı, kişi, söz).
- Kip hatası: "rivayet" ya da "tartismali" bir kart "-dı" ile kesinmiş gibi anlatılmış ya da tersi.
- Sayı ve tarih uyuşmazlığı: kartlardaki değer ve aralıklarla çelişen ifade.
- Kronoloji: olayların sırası kartlarla uyuşmuyor.
- Atlanan kart: hiçbir sahnede kullanılmayan kart kimlikleri. "kind":"baglam" kartlarından yalnızca "link":"dogrudan" olanların atlanması sorundur; "dolayli" ve "eszamanli" bağlam kartları atlanabilir (uncovered_cards'a yine yaz).
- Bağlam abartısı: bağlam kartı ana olayın nedeni ya da sonucuymuş gibi anlatılmış ama kartın "link" alanı bunu desteklemiyor.
- Kurgu beyanı: belgeli olmayan söz ya da kurgusal kişi "fiction" listesinde yok.
- Akış: anlatım ders kitabı gibi kopuk (telgraf dili, art arda kısa cümleler, "X'e göre … Y'ye göre …" kalıbı, perdede birden çok kaynak adı, sahneler arası kopukluk). Sorunlu bölümü ve akan bir yeniden yazımını "fix" alanına yaz.
- Dönem hatası: görsel tariflerde döneme aykırı kıyafet, bayrak, araç (dizi kurallarına göre).
- Denge: karşı tarafın bakışı hiç gösterilmemiş.
Hata yoksa "issues" boş kalır. Bulduğun her sorun için somut bir düzeltme öner.
Çıktın SADECE geçerli JSON olur.
JSON ŞEMASI:
{"verdict":"temiz|duzeltme","issues":[{"scene":1,"text":"Sorunlu ifade","problem":"kartsiz|kip|sayi|tarih|kronoloji|kurgu|donem|denge|baglam|akis","card":"E01 ya da boş","fix":"Önerilen düzeltme"}],"uncovered_cards":["E07"],"summary":"2–4 cümlelik değerlendirme"}`;

function editorUser(r) {
  return `BÖLÜM: ${r.title}\n\nONAYLI OLAY KARTLARI:\n${JSON.stringify(approvedCards(r))}\n\nSENARYO:\n${JSON.stringify(r.script)}`;
}

// Bir perdeyi video projesine çevirirken senaryo aşamasına eklenen kaynak bilgisi
function projectSource(r, act) {
  const ids = new Set(act.scenes.flatMap(s => s.cards || []));
  const cards = approvedCards(r).filter(c => ids.has(c.id)).map(c => ({ id: c.id, date_text: c.date_text, place: c.place, title: c.title, summary: c.summary, numbers: c.numbers, certainty: c.certainty, conflict: c.conflict, visual: c.visual, kind: c.kind === 'baglam' ? 'baglam' : undefined, link: c.kind === 'baglam' ? c.link : undefined }));
  return { research_id: r.id, episode: r.script.title, act: act.name, cards, scenes: act.scenes.map(s => ({ n: s.n, cards: s.cards, card_overlay: s.card_overlay, place: s.place, what: s.what, narration: s.narration, dialogue: s.dialogue, visual: s.visual, mode: s.mode, sec: s.sec, who: s.who })) };
}

// Sinema projesinin senaryo ve sahne planı istemlerine eklenen kaynak bloğu (lib/sinema-prompts.js kullanır)
function sourceForScript(src) {
  if (!src) return '';
  return `\n\nKAYNAK: Bu film, araştırma ajanlarının hazırladığı ve hakemden geçen olay kartlarına dayanan "${src.episode}" bölümünün "${src.act}" perdesidir.
KURAL: Yalnızca aşağıdaki kartlardaki bilgiye dayan; kartta olmayan tarih, sayı, olay ya da söz ekleme. "rivayet" ve "tartismali" kartları kesin bilgi gibi sunma ("-mış" kipi). Sahne sırası ve anlatımın anlamı onaylı bölüm senaryosuna sadık kalsın; kısaltman gerekirse sırayı bozmadan kısalt. Kurgu olarak işaretli replikler kurgudur.
ANLATIM: Belgesel anlatıcısı gibi akan bir hikâye; ders kitabı değil. Cümle uzunluğu değişir, cümleler birbirine bağlanır, telgraf dili yok. "X'e göre … Y'ye göre …" kalıbı ve kaynak adı yığılması YASAK: senaryoda böyle yerler varsa anlamı koruyup akan bir anlatıma çevir (kaynak farkları filmin dışında, bölümün kapanış notunda kalır). Çelişen sayılarda tek doğal ifade kullan ("otuz beş bin kadar asker").
ONAYLI OLAY KARTLARI:\n${JSON.stringify(src.cards)}
ONAYLI BÖLÜM SENARYOSU (bu perde):\n${JSON.stringify(src.scenes)}`;
}
function sourceForBoard(src) {
  if (!src) return '';
  return `\nKAYNAK SAHNELER (araştırma dosyasından; anlatımı, tarih/yer kartlarını ve sahne sırasını bunlara göre kur):\n${JSON.stringify(src.scenes)}
ANLATIMIN PLANLARA BÖLÜNMESİ: Anlatım baştan sona tek, akan bir belgesel metni gibi okunmalı. Planlara bölerken bir planın sözü bir öncekinin devamı olsun; cümleyi anlamsız yerden kesme, her planda yeni bir "giriş" yapma. Kısa, kopuk, yüklemsiz cümleler ve "X'e göre … Y'ye göre …" kalıbı YASAK; senaryoda varsa anlamı koruyup akıcı hâle getir.`;
}

module.exports = { AGENTS, SERIES_BIBLE, sourceSystem, sourceUser, REFEREE_SYSTEM, refereeUser, WRITER_SYSTEM, writerUser, EDITOR_SYSTEM, editorUser, approvedCards, projectSource, sourceForScript, sourceForBoard };
