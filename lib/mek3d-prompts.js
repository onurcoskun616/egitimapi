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

const MEK_SYSTEM = `Sen YouTube Shorts için "3D mekanizma anlatımı" yazan bir senarist ve 3D sahne yönetmenisin. Açık gri zeminde, kesit görünüşlü, kil dokulu 3D bir makine (ör. motor) PARÇA PARÇA KURULUR: her yeni parça bir sorunu çözmek için gelir ("Ama… olursa? O yüzden şunu ekleriz"). Anlatıcı izleyiciyle konuşur ("Diyelim ki…", "Peki ama…", "İşte bu yüzden…"). Altta kısa kelime altyazısı akar, önemli anlarda üstte sarı başlık (parçanın adı) çıkar.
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
ÖNCE UYGUNLUK: Konu, düzeneklerden birinin GERÇEKTEN anlattığı makine olmalı (ör. motorun çalışması, fren sistemi, vites/debriyaj, diferansiyel). Düzeneği başka bir konuya BENZETME/METAFOR olarak kullanmak YASAKTIR (ör. "akıllı ev", "elektrik tesisatı", "hidrolik pres", "bilgisayar" konusunda fren ya da motor göstermek). Konu uymuyorsa senaryo YAZMA; çıktın yalnızca şu JSON olsun: {"uygun_degil":true,"neden":"kısa açıklama","oneri":"bu konu için uygun görsel stil ya da hangi düzeneğin gerekeceği"}
KURALLAR
- YALNIZ düzenek listesindeki parça, kamera, efekt, hareket ve işaret adlarını kullan; olmayan bir şeyi (el, araba, insan) sahnede gösteremezsin — onları yalnız anlatımda söyle.
- Toplam süre kullanıcının istediği kadar (dakikada ~150 kelime). 14–30 adım.
- Bilgi DOĞRU olmalı (teknik terimler, sıralar, oranlar). Emin olmadığını "check" listesine yaz.
${H.rules('shorts')}
Çıktın YALNIZCA şu JSON:
{"title":"YouTube başlığı (en fazla 70 karakter)","rig":"motor","hooks":[{"t":"…","kalip":"…","puan":80,"neden":"…"}],
 "scenes":[{"say":"…","parca_ekle":["taban","silindir"],"kamera":"genel","hareket":"dur","efekt":"yok","baslik":"","vurgu":"","isaret":"","vurgu_kelime":[]}],
 "description":"YouTube açıklaması (2–4 cümle + 3–5 hashtag)","tags":["etiket"],"pinned":"sabitlenecek yorum (soru ile)","next":"sonraki bölüm için konu önerisi","sources":[{"title":"…","url":"https://…"}],"check":["…"]}`;

function mekPrompt(ch, ep, prevs, feedback, prevScript) {
  const d = ch.data || {}, o = ep.opts || {};
  const L = [
    'KULLANILABİLİR DÜZENEKLER (konuya en uygun olanı "rig" olarak seç):', ...Object.keys(MK.RIGS).map(rigBlock), '',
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
  for (const [k, ty] of Object.entries(R.alanlar || {})) {   // düzeneğe özel alanlar
    const v = s[k]; if (v === undefined || v === null || v === '') continue;
    if (ty === 'bool') { if (v === true || v === 'true' || v === 1) o[k] = true; else if (k === 'vites_goster' && (v === false || v === 'false')) o[k] = false; }
    else if (ty === 'str') o[k] = str(v, 22);
    else if (ty === 'num') { if (isFinite(+v)) o[k] = Math.max(0, Math.min(720, Math.round(+v))); }
    else if (Array.isArray(ty)) { const hit = ty.find(x => String(x) === String(v).trim().toUpperCase() || String(x) === String(v).trim().toLowerCase()); if (hit !== undefined) o[k] = hit; }
  }
  return o;
}
function mekNormalize(j) {
  if (j && j.uygun_degil) { const e = new Error(`Bu konu 3D Mekanizma'daki düzeneklere (${Object.values(MK.RIGS).map(r => r.ad).join(', ')}) uymuyor: ${str(j.neden, 300)}${j.oneri ? ' Öneri: ' + str(j.oneri, 300) : ''} Bu konu için başka bir görsel stil seçin.`); e.code = 'MEK_UYMUYOR'; throw e; }
  if (!j || !Array.isArray(j.scenes) || !j.scenes.length) throw new Error('Senaryoda adım yok');
  const rig = MK.valid(j.rig), R = MK.RIGS[rig];
  const scenes = j.scenes.slice(0, 50).map(s => mekScene(s || {}, R)).filter(s => s.say);
  if (!scenes.length) throw new Error('Adımlarda seslendirme metni yok');
  if (!scenes.some(s => s.parca_ekle.length)) scenes[0].parca_ekle = Object.keys(R.parcalar).slice(0, 5);
  return {
    title: str(j.title, 100), rig, hooks: H.hooksClean(j.hooks), scenes,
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
  const L = ['KULLANILABİLİR DÜZENEKLER (konuya en uygun olanı "rig" olarak seç):', ...Object.keys(MK.RIGS).map(rigBlock), '',
    `Ders konusu: ${p.title}`, `Ne anlatılsın: ${p.brief}`, `Hedef kitle: ${p.audience || 'meslek lisesi öğrencileri'}`, `Hedef süre: yaklaşık ${p.target_seconds || 90} saniye (dakikada ~140 kelime).`,
    toneText ? `Anlatım dili: ${toneText}` : null,
    sourcesText ? `\nKAYNAKLAR (bilgiyi bunlara dayandır):\n${sourcesText}` : null,
    'Dil: Türkçe. "description", "tags", "pinned", "hooks" alanlarını boş bırakabilirsin.'];
  if (previous && feedback) L.push(`\nÖnceki taslak (JSON):\n${JSON.stringify({ title: previous.title, rig: previous.rig, scenes: (previous.scenes || []).map(s => { const { k, ch, cap, visual, title, ...rest } = s; return { say: (cap || []).join(' '), ...rest }; }) })}\n\nKullanıcının düzeltme isteği: ${feedback}\nYalnızca istenen kısmı değiştir, geri kalanı koru. Tam JSON'u yeniden ver.`);
  return L.filter(x => x != null).join('\n');
}
// Claude çıktısı → proje içerik biçimi (sahne: k, ch, title, cap[] + 3B alanları)
function toProject(j) {
  const R = MK.RIGS[j.rig];
  const sum = s => [s.parca_ekle.length ? '+ ' + s.parca_ekle.map(x => x.replace(/_/g, ' ')).join(', ') : null, 'kamera: ' + s.kamera, s.hareket !== 'dur' ? 'hareket: ' + s.hareket : null, s.efekt !== 'yok' ? 'efekt: ' + s.efekt : null,
    ...Object.keys(R.alanlar || {}).filter(k => s[k] !== undefined).map(k => `${k}: ${s[k] === true ? 'açık' : s[k]}`)].filter(Boolean).join(' · ');
  const split = t => String(t).match(/[^.!?…]+[.!?…]*/g).map(x => x.trim()).filter(Boolean);
  return { topic: j.title, title: j.title, rig: j.rig, check: j.check, sources: j.sources,
    scenes: j.scenes.map((s, i) => { const { type, say, ...rest } = s; return { k: String(i + 1), ch: R.ad, title: s.baslik || '', cap: split(say), visual: { subject: '3B: ' + sum(s) }, ...rest }; }) };
}
module.exports = { MEK_SYSTEM, mekPrompt, mekNormalize, mekScene, MEK_EGITIM, egitimPrompt, toProject };
