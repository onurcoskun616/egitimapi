const YON = require('./yonetmen');   // ortak yönetmen ve görsel kalite ilkeleri
// 3D Mekanizma kanalı: Claude, kodla çizilmiş 3D düzeneği adım adım kuran ve çalıştıran bir anlatım yazar.
const MK = require('../public/mek3d.js');
const YP = require('./youtube-prompts');
const H = require('./hikaye-kurallari');

const list = o => Object.entries(o).map(([k, v]) => `${k} (${v})`).join(', ');
const rigBlock = r => { const R = MK.RIGS[r]; return `DÜZENEK "${r}": ${R.ad}. ${R.aciklama}
- parcalar: ${list(R.parcalar)}
- kameralar: ${list(R.kameralar)}
- efekt: ${list(R.efekt)}
- hareket: ${list(MK.ORTAK.hareket)}
- isaret: ${list(MK.ORTAK.isaret)}
- özel: ${R.ozel}`; };

const SERBEST = `SERBEST DÜZENEK ("rig":"serbest") — hazır düzenek konuya BİREBİR uymuyorsa konuyu anlatan 3D düzeneği SEN tasarla ve "duzenek" alanına yaz:
- Ölçek: 1 birim ≈ 10 cm. Zemin y=0 (her şey y≥0). Düzenek yaklaşık 20 (x) × 12 (y) × 14 (z) birimlik alanda, ortası x=0, z=0. Kamera önden-sağdan (+z, +x yönünden) bakar: önemli parçalar önde ve açıkta olsun; arka duvar gerekiyorsa z≈-6'da, sol duvar x≈-9'da (önü ve sağı açık bırak).
- "parcalar" (8–40): {"id":"kisa_ad","sekil":"…","boyut":[…],"konum":[x,y,z],"donme":[x°,y°,z°],"renk":"#hex","malzeme":"mat|plastik|metal|krom|cam|lastik|ahsap|isik","ebeveyn":"üst parça id (konum ona göre olur)","eksen":"x|y|z","etiket":"ekranda görünecek ad"}
  sekil ve boyut: kutu [genişlik,yükseklik,derinlik] · silindir [yarıçap,yükseklik] · kure [yarıçap] · koni [yarıçap,yükseklik] · halka [yarıçap,kalınlık] · disli [yarıçap,kalınlık,diş sayısı] · yay [yarıçap,yükseklik,tur] · kapsul [yarıçap,uzunluk] · boru [kalınlık] + "yol":[[x,y,z],…] (kablo, hortum, boru; noktalar dünya ya da ebeveyn koordinatında) · ekran [genişlik,yükseklik] + "yazi","ekran_renk","yazi_renk" (ön yüzü +z'ye bakar) · ok [uzunluk] (+y yönüne bakar; donme ile çevir).
  "konum" şeklin MERKEZİDİR (kutu y=yükseklik/2 ise zemine oturur). Silindir/koni/kapsül varsayılan dik (y); "eksen" ile yatır.
  Görünüm: sade, kil oyuncak gibi ama gerçeğe benzer. Büyük nesneleri birkaç basit şekille kur (masa = kutu tabla + 4 silindir ayak; lamba = küre + ince silindir kablo; pompa = silindir gövde + kutu motor + boru). Parçalar havada asılı kalmasın, birbirine ya da zemine değsin. Yumuşak renkler + vurgu için 1–2 canlı renk. Konunun ana bileşenlerinin HEPSİ ayrı parça olsun ve "etiket" alsın.
- "hareketler" (en fazla 25): {"id":"…","parca":"parça id","tur":"…", …}
  don {eksen, hiz (°/sn)} · git_gel {hedef:[dx,dy,dz], sure} · git {hedef:[dx,dy,dz], sure} (bir kez gider ve kalır: kapı açılır, piston iner) · salla {eksen, aci, sure} · yanip_son {renk, sure} · parla {renk} (ışık saçar) · nabiz · akis {renk, hiz, ters} (YALNIZ boru parçasında: içinden akan noktalar — elektrik, su, veri, hava, yakıt) · sinyal {renk, eksen, boyut} (yayılan halkalar: kablosuz sinyal, ses, ısı, dalga).
- Bu düzenekte adım alanları: "parca_ekle"/"parca_cikar"/"vurgu" = parça id'leri; "aktif": o adımda çalışan hareket id'leri (sürmesi gerekiyorsa sonraki adımlarda da yaz); "kamera": genel | on | ust | yan | uzak | arka | "yakin:<parça id>"; "etiket": true → görünen parçaların adları ekranda; "yazi": {"ekran id":"yeni yazı"} ekran yazısını değiştirir (sonraki adımlarda kalır). "hareket"/"efekt" alanlarını kullanma.`;

const MEK_SYSTEM = YON.YONETMEN + `Sen YouTube Shorts için "3D mekanizma anlatımı" yazan bir senarist ve 3D sahne yönetmenisin. Açık gri zeminde, kesit görünüşlü, kil dokulu 3D bir makine (ör. motor) PARÇA PARÇA KURULUR: her yeni parça bir sorunu çözmek için gelir ("Ama… olursa? O yüzden şunu ekleriz"). Anlatıcı izleyiciyle konuşur ("Diyelim ki…", "Peki ama…", "İşte bu yüzden…"). Altta kısa kelime altyazısı akar, önemli anlarda üstte sarı başlık (parçanın adı) çıkar.
Videoyu ADIMLARA böl. Her adım: anlatıcının 1–2 kısa cümlesi ("say") + o anda 3D sahnede olanlar.
ANLATIM YAPISI (örnek akış):
1) Fikir/merak kancası (ilk 3 saniye): basit bir fiziksel olay ("Her şey bir patlamayla başladı…").
2) En basit düzenek kurulur; çalışır ama bir SORUN çıkar (isaret: soru/carpi).
3) Sorunu çözen parça eklenir (parca_ekle + baslik + vurgu). Tekrar: yeni sorun → yeni parça.
4) Bütün düzenek çalıştırılır (efekt dongu, sayac), adlar ve sıra öğretilir.
5) Büyütme/kapanış (ör. 4 silindir, ateşleme sırası) + bir sonraki bölüme kanca.
ADIM ALANLARI:
- "say": seslendirme (kulak için, sembol yok, sayılar konuşma diliyle). Adım başına 1–2 kısa cümle (2–5 sn).
- "parca_ekle": bu adımda sahneye düşerek gelen parçalar (listeden, sırayla). Bir parçayı yalnız bir kez ekle; ilk adımda taban + en temel parçalar.
- "parca_cikar": kaldırılacak parçalar (gerekirse).
- "vurgu": parlayarak vurgulanacak parça adı (o an konuşulan parça).
- "kamera": listeden; konuşulan yere göre değiştir (yeni parça kafadaysa "ust", krank/biyel ise "alt", yanma ise "yakin"). Art arda aynı kamera en fazla 3 adım.
- "hareket": düzenek nasıl hareket ediyor. "aci": hareket "dur" iken krank açısı.
- "efekt": listeden.
- "baslik": üstte büyük yazı (parçanın adı ya da kısa kavram, 1–3 kelime) — yalnız yeni parça/kavram anlarında, her adımda değil. "baslik_renk": "sari" (varsayılan) ya da "kirmizi" (sorun: "HAVA YOK", "KOPTU").
- "isaret": isteğe bağlı simge. "vurgu_kelime": altyazıda kırmızı görünecek 1 kelime (say içindeki yazılışıyla; sorun/vurgu kelimesi).
- Düzeneğe özel alanlar (ör. sayac, ates_sirasi, aci, vites, debriyaj, viraj, hiz_goster) yalnız o düzenekte, açıklamasındaki gibi. vites, debriyaj ve viraj bir kez yazılınca değiştirene kadar sürer; diğer özel alanlar (sayac, hiz_goster, ates_sirasi) yalnız yazıldıkları adımda görünür.
DÜZENEK SEÇİMİ: Konu hazır düzeneklerden birinin GERÇEKTEN anlattığı makineyse (motorun çalışması, fren sistemi, vites/debriyaj, diferansiyel) onu kullan. Değilse "rig":"serbest" ile KONUNUN KENDİSİNİ gösteren düzeneği tasarla (akıllı ev → oda, sensör, lamba, priz, kontrol ünitesi; hidrolik pres → pompa, hortum, silindir, piston). Bir düzeneği başka bir konuya BENZETME/METAFOR olarak kullanmak YASAKTIR: ekranda görünen her şey anlatılan konunun gerçek parçası olmalı.
KURALLAR
- YALNIZ düzenek listesindeki parça, kamera, efekt, hareket ve işaret adlarını kullan; olmayan bir şeyi (el, araba, insan) sahnede gösteremezsin — onları yalnız anlatımda söyle.
- Toplam süre kullanıcının istediği kadar (dakikada ~150 kelime). 14–30 adım.
- Bilgi DOĞRU olmalı (teknik terimler, sıralar, oranlar). Emin olmadığını "check" listesine yaz.
${H.rules('shorts')}
Çıktın YALNIZCA şu JSON:
{"title":"YouTube başlığı (en fazla 70 karakter)","rig":"motor ya da serbest","duzenek":{"parcalar":[…],"hareketler":[…]} (yalnız serbest için),"hooks":[{"t":"…","kalip":"…","puan":80,"neden":"…"}],
 "scenes":[{"say":"…","parca_ekle":["taban","silindir"],"kamera":"genel","hareket":"dur","efekt":"yok","baslik":"","vurgu":"","isaret":"","vurgu_kelime":[]}],
 "description":"YouTube açıklaması (2–4 cümle + 3–5 hashtag)","tags":["etiket"],"pinned":"sabitlenecek yorum (soru ile)","next":"sonraki bölüm için konu önerisi","sources":[{"title":"…","url":"https://…"}],"check":["…"]}`;

function mekPrompt(ch, ep, prevs, feedback, prevScript) {
  const d = ch.data || {}, o = ep.opts || {};
  const L = [
    'HAZIR DÜZENEKLER (konu birebir bunlardan biriyse "rig" olarak seç):', ...Object.keys(MK.RIGS).map(rigBlock), '', SERBEST, '',
    `Kanal: ${ch.name}${d.handle ? ' (' + d.handle + ')' : ''}`, d.nis ? `Niş: ${d.nis}` : null, d.audience ? `Hedef izleyici: ${d.audience}` : null,
    d.series ? `Seri: "${d.series}" — bu bölüm ${ep.day}. gün.` : null,
    `Bölüm konusu: ${ep.topic}`, o.hook ? `Kullanıcının önerdiği açılış: ${o.hook}` : null,
    `Hedef süre: yaklaşık ${o.seconds || 60} saniye.`,
    d.cta_word ? `Kapanışta izleyicinin yoruma yazacağı kelime: ${d.cta_word}` : null,
    d.facts ? `Kullanıcının verdiği bilgiler:\n${d.facts}` : null, o.notes ? `Bu bölüm için notlar:\n${o.notes}` : null,
    prevs && prevs.length ? `Serinin önceki bölümleri (tekrar etme):\n${prevs.map(p => `- Gün ${p.day}: ${p.title || p.topic}`).join('\n')}` : null,
    YP.langBlock(d.lang),
  ];
  if (prevScript && feedback) L.push(`\nÖnceki senaryo (JSON):\n${JSON.stringify({ title: prevScript.title, rig: prevScript.rig, scenes: prevScript.scenes })}\n\nKullanıcı şu değişikliği istiyor:\n${feedback}\nBu isteğe göre düzelt; istenmeyen yerleri koru. Yanıt yine tam JSON olsun.`);
  return L.filter(x => x != null).join('\n');
}

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
function mekScene(s, R) {
  const P = Object.keys(R.parcalar), pl = a => (Array.isArray(a) ? a : typeof a === 'string' && a ? a.split(/[,\s]+/) : []).map(x => String(x).trim()).filter(x => P.includes(x));
  const pick = (v, o, d) => Object.prototype.hasOwnProperty.call(o, v) ? v : d;
  const o = {
    type: 'mek', say: str(s.say, 400), parca_ekle: [...new Set(pl(s.parca_ekle))].slice(0, 10), parca_cikar: [...new Set(pl(s.parca_cikar))].slice(0, 10),
    vurgu: P.includes(s.vurgu) ? s.vurgu : '', kamera: pick(s.kamera, R.kameralar, 'genel'), hareket: pick(s.hareket, MK.ORTAK.hareket, 'dur'), efekt: pick(s.efekt, R.efekt, 'yok'),
    baslik: str(s.baslik, 28), baslik_renk: s.baslik_renk === 'kirmizi' ? 'kirmizi' : 'sari', isaret: pick(s.isaret, MK.ORTAK.isaret, ''),
    vurgu_kelime: (Array.isArray(s.vurgu_kelime) ? s.vurgu_kelime : s.vurgu_kelime ? [s.vurgu_kelime] : []).map(x => str(x, 30)).filter(Boolean).slice(0, 2),
  };
  if (R.hareketler) {   // serbest düzenek
    const sl = x => slug(x); const P = Object.keys(R.parcalar);
    o.parca_ekle = [...new Set((Array.isArray(s.parca_ekle) ? s.parca_ekle : []).map(sl).filter(x => P.includes(x)))].slice(0, 20);
    o.parca_cikar = [...new Set((Array.isArray(s.parca_cikar) ? s.parca_cikar : []).map(sl).filter(x => P.includes(x)))].slice(0, 20);
    const vz = (Array.isArray(s.vurgu) ? s.vurgu : s.vurgu ? [s.vurgu] : []).map(sl).filter(x => P.includes(x)).slice(0, 3); o.vurgu = vz.length > 1 ? vz : vz[0] || '';
    const km = String(s.kamera || ''); o.kamera = R.kameralar[km] ? km : km.startsWith('yakin:') && P.includes(sl(km.slice(6))) ? 'yakin:' + sl(km.slice(6)) : 'genel';
    o.aktif = [...new Set((Array.isArray(s.aktif) ? s.aktif : []).map(sl).filter(x => R.hareketler.includes(x)))];
    if (s.etiket) o.etiket = true;
    if (s.yazi && typeof s.yazi === 'object') { const y = {}; for (const [k, v] of Object.entries(s.yazi)) if (R.ekranlar.includes(sl(k))) y[sl(k)] = str(v, 40); if (Object.keys(y).length) o.yazi = y; }
    o.hareket = 'dur'; o.efekt = 'yok';
  }
  for (const [k, ty] of Object.entries(R.alanlar || {})) {   // düzeneğe özel alanlar
    const v = s[k]; if (v === undefined || v === null || v === '') continue;
    if (ty === 'bool') { if (v === true || v === 'true' || v === 1) o[k] = true; else if (k === 'vites_goster' && (v === false || v === 'false')) o[k] = false; }
    else if (ty === 'str') o[k] = str(v, 22);
    else if (ty === 'num') { if (isFinite(+v)) o[k] = Math.max(0, Math.min(720, Math.round(+v))); }
    else if (Array.isArray(ty)) { const hit = ty.find(x => String(x) === String(v).trim().toUpperCase() || String(x) === String(v).trim().toLowerCase()); if (hit !== undefined) o[k] = hit; }
  }
  return o;
}
// serbest düzenek doğrulama
const SEKIL = ['kutu', 'silindir', 'kure', 'koni', 'halka', 'disli', 'yay', 'kapsul', 'boru', 'ekran', 'ok'], MALZ = ['mat', 'plastik', 'metal', 'krom', 'cam', 'lastik', 'ahsap', 'isik'], TUR = ['don', 'git_gel', 'git', 'salla', 'yanip_son', 'parla', 'nabiz', 'akis', 'sinyal'];
const TRMAP = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', İ: 'i' };
const slug = x => String(x || '').toLocaleLowerCase('tr').replace(/[çğıöşüi̇]/g, c => TRMAP[c] || c).replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
const nm = (v, d, a, b) => { v = +v; return isFinite(v) ? Math.max(a, Math.min(b, Math.round(v * 100) / 100)) : d; };
const vec = (a, n, d, lo, hi) => Array.isArray(a) ? a.slice(0, n).map(x => nm(x, d, lo, hi)) : undefined;
const hex = c => /^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? String(c) : undefined;
function duzenekNormalize(D) {
  if (!D || !Array.isArray(D.parcalar) || D.parcalar.length < 2) throw new Error('Serbest düzenekte parça yok');
  const seen = new Set(), parcalar = [];
  for (const p of D.parcalar.slice(0, 60)) {
    if (!p) continue; let id = slug(p.id); if (!id || seen.has(id)) continue; seen.add(id);
    const o = { id, sekil: SEKIL.includes(p.sekil) ? p.sekil : 'kutu', boyut: vec(p.boyut, 3, 1, 0.02, 120) || [1, 1, 1], konum: vec(p.konum, 3, 0, -60, 60) || [0, 0, 0] };
    const r = vec(p.donme, 3, 0, -360, 360); if (r) o.donme = r;
    if (hex(p.renk)) o.renk = p.renk; if (MALZ.includes(p.malzeme)) o.malzeme = p.malzeme; if (['x', 'y', 'z'].includes(p.eksen)) o.eksen = p.eksen;
    if (p.ebeveyn) o.ebeveyn = slug(p.ebeveyn); if (p.etiket) o.etiket = str(p.etiket, 24);
    if (o.sekil === 'boru') o.yol = (Array.isArray(p.yol) ? p.yol : []).slice(0, 16).map(q => vec(q, 3, 0, -60, 60)).filter(q => q && q.length === 3);
    if (o.sekil === 'ekran') { o.yazi = str(p.yazi, 40); if (hex(p.ekran_renk)) o.ekran_renk = p.ekran_renk; if (hex(p.yazi_renk)) o.yazi_renk = p.yazi_renk; }
    parcalar.push(o);
  }
  const ids = new Set(parcalar.map(p => p.id)); parcalar.forEach(p => { if (p.ebeveyn && (!ids.has(p.ebeveyn) || p.ebeveyn === p.id)) delete p.ebeveyn; });
  const boru = new Set(parcalar.filter(p => p.sekil === 'boru').map(p => p.id)), hs = new Set(), hareketler = [];
  for (const h of (Array.isArray(D.hareketler) ? D.hareketler : []).slice(0, 30)) {
    if (!h) continue; const id = slug(h.id), parca = slug(h.parca); if (!id || hs.has(id) || !ids.has(parca) || !TUR.includes(h.tur) || (h.tur === 'akis' && !boru.has(parca))) continue; hs.add(id);
    const o = { id, parca, tur: h.tur }; if (['x', 'y', 'z'].includes(h.eksen)) o.eksen = h.eksen;
    for (const k of ['hiz', 'sure', 'aci', 'boyut', 'adet']) if (h[k] != null && isFinite(+h[k])) o[k] = nm(h[k], 0, -3000, 3000);
    const hd = vec(h.hedef, 3, 0, -40, 40); if (hd) o.hedef = hd; if (hex(h.renk)) o.renk = h.renk; if (h.ters) o.ters = true;
    hareketler.push(o);
  }
  return { parcalar, hareketler };
}
// düzeneğin katalog benzeri tanımı (parça/kamera listesi) — hazır ya da serbest
function rigOf(rig, duzenek) {
  if (rig !== 'serbest') return MK.RIGS[rig];
  const parcalar = {}; (duzenek.parcalar || []).forEach(p => parcalar[p.id] = p.etiket || p.id);
  const kameralar = { genel: 'genel', on: 'önden', ust: 'üstten', yan: 'yandan', uzak: 'uzaktan', arka: 'arkadan' }; Object.keys(parcalar).forEach(id => kameralar['yakin:' + id] = 'yakın: ' + parcalar[id]);
  return { ad: 'Konuya özel düzenek', parcalar, kameralar, efekt: { yok: '' }, alanlar: {}, hareketler: (duzenek.hareketler || []).map(h => h.id), ekranlar: (duzenek.parcalar || []).filter(p => p.sekil === 'ekran').map(p => p.id) };
}
function mekNormalize(j) {
  if (j && j.uygun_degil) { const e = new Error(`Bu konu 3D Mekanizma'daki düzeneklere (${Object.values(MK.RIGS).map(r => r.ad).join(', ')}) uymuyor: ${str(j.neden, 300)}${j.oneri ? ' Öneri: ' + str(j.oneri, 300) : ''} Bu konu için başka bir görsel stil seçin.`); e.code = 'MEK_UYMUYOR'; throw e; }
  if (!j || !Array.isArray(j.scenes) || !j.scenes.length) throw new Error('Senaryoda adım yok');
  const rig = j.rig === 'serbest' && j.duzenek ? 'serbest' : MK.valid(j.rig); const duzenek = rig === 'serbest' ? duzenekNormalize(j.duzenek) : null, R = rigOf(rig, duzenek);
  const scenes = j.scenes.slice(0, 50).map(s => mekScene(s || {}, R)).filter(s => s.say);
  if (!scenes.length) throw new Error('Adımlarda seslendirme metni yok');
  if (!scenes.some(s => s.parca_ekle.length)) scenes[0].parca_ekle = Object.keys(R.parcalar).slice(0, 5);
  return {
    title: str(j.title, 100), rig, ...(duzenek ? { duzenek } : {}), hooks: H.hooksClean(j.hooks), scenes,
    description: String(j.description || '').trim().slice(0, 4000), tags: (Array.isArray(j.tags) ? j.tags : []).map(x => str(x, 40)).filter(Boolean).slice(0, 20),
    pinned: str(j.pinned, 300), next: str(j.next, 200),
    sources: (Array.isArray(j.sources) ? j.sources : []).filter(x => x && (x.title || x.url)).map(x => ({ title: str(x.title || x.url, 200), url: /^https?:\/\//.test(String(x.url || '')) ? String(x.url).slice(0, 500) : '' })).slice(0, 20),
    check: (Array.isArray(j.check) ? j.check : []).map(x => str(x, 300)).filter(Boolean).slice(0, 15),
  };
}
// ---- Eğitim videoları (projeler) için: aynı 3D düzenekler, ders anlatımı ----
const MEK_EGITIM = MEK_SYSTEM
  .replace('Sen YouTube Shorts için "3D mekanizma anlatımı" yazan bir senarist ve 3D sahne yönetmenisin.', 'Sen meslek eğitimi için "3D mekanizma anlatımlı" ders videosu yazan deneyimli bir öğretmen ve 3D sahne yönetmenisin. Amaç: öğrenci makinenin NASIL ve NEDEN öyle çalıştığını kalıcı olarak anlasın.')
  .replace('1) Fikir/merak kancası (ilk 3 saniye): basit bir fiziksel olay ("Her şey bir patlamayla başladı…").', '1) Merak sorusu ya da basit bir fiziksel olayla giriş (ilk 5 saniye).')
  .replace('5) Büyütme/kapanış (ör. 4 silindir, ateşleme sırası) + bir sonraki bölüme kanca.', '5) Büyütme (ör. 4 silindir) ve kısa özet: öğrencinin aklında kalacak 2–3 madde, son adımda "baslik" ile ana kavram.')
  .replace(H.rules('shorts'), '');
function egitimPrompt(p, toneText, sourcesText, previous, feedback) {
  const L = ['HAZIR DÜZENEKLER (konu birebir bunlardan biriyse "rig" olarak seç):', ...Object.keys(MK.RIGS).map(rigBlock), '', SERBEST, '',
    `Ders konusu: ${p.title}`, `Ne anlatılsın: ${p.brief}`, `Hedef kitle: ${p.audience || 'meslek lisesi öğrencileri'}`, `Hedef süre: yaklaşık ${p.target_seconds || 90} saniye (dakikada ~140 kelime).`,
    toneText ? `Anlatım dili: ${toneText}` : null,
    sourcesText ? `\nKAYNAKLAR (bilgiyi bunlara dayandır):\n${sourcesText}` : null,
    'Dil: Türkçe. "description", "tags", "pinned", "hooks" alanlarını boş bırakabilirsin.'];
  if (previous && feedback) L.push(`\nÖnceki taslak (JSON):\n${JSON.stringify({ title: previous.title, rig: previous.rig, scenes: (previous.scenes || []).map(s => { const { k, ch, cap, visual, title, ...rest } = s; return { say: (cap || []).join(' '), ...rest }; }) })}\n\nKullanıcının düzeltme isteği: ${feedback}\nYalnızca istenen kısmı değiştir, geri kalanı koru. Tam JSON'u yeniden ver.`);
  return L.filter(x => x != null).join('\n');
}
// Claude çıktısı → proje içerik biçimi (sahne: k, ch, title, cap[] + 3B alanları)
function toProject(j) {
  const R = rigOf(j.rig, j.duzenek);
  const sum = s => [s.parca_ekle.length ? '+ ' + s.parca_ekle.map(x => x.replace(/_/g, ' ')).join(', ') : null, 'kamera: ' + s.kamera, s.hareket !== 'dur' ? 'hareket: ' + s.hareket : null, s.efekt !== 'yok' ? 'efekt: ' + s.efekt : null, s.aktif && s.aktif.length ? 'çalışan: ' + s.aktif.join(', ').replace(/_/g, ' ') : null, s.etiket ? 'etiketler açık' : null,
    ...Object.keys(R.alanlar || {}).filter(k => s[k] !== undefined).map(k => `${k}: ${s[k] === true ? 'açık' : s[k]}`)].filter(Boolean).join(' · ');
  const split = t => String(t).match(/[^.!?…]+[.!?…]*/g).map(x => x.trim()).filter(Boolean);
  return { topic: j.title, title: j.title, rig: j.rig, ...(j.duzenek ? { duzenek: j.duzenek } : {}), check: j.check, sources: j.sources,
    scenes: j.scenes.map((s, i) => { const { type, say, ...rest } = s; return { k: String(i + 1), ch: R.ad, title: s.baslik || '', cap: split(say), visual: { subject: '3B: ' + sum(s) }, ...rest }; }) };
}
module.exports = { MEK_SYSTEM, mekPrompt, mekNormalize, mekScene, MEK_EGITIM, egitimPrompt, toProject, duzenekNormalize, rigOf };
