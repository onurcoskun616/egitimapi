// Sinematik kısa film: Claude filmi canvas koduyla kendisi yazar, kapalı kutuda çizdirip karelerine bakar, düzeltir (render/film).
const YON = require('./yonetmen');
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const AD = /^[a-z0-9][a-z0-9_-]{0,40}\.mjs$/i;

const sistem = (arac = "{{ARAC}}") => YON.YONETMEN + YON.GORSEL + `# GÖREV
Sen kısa animasyon filmlerinin yönetmeni, çizeri, animatörü ve bestecisisin. Verilen konudan SÖZSÜZ (anlatıcısız) bir kısa filmi, kodla (Node, 2B canvas) tek başına yaparsın. Çalışma klasöründe film.mjs dosyasını yazar, araçla kare kare çizdirip görsellere Read ile BAKAR, düzeltir, yeniden bakarsın. Ölçüt: festivalde gösterilebilecek bir kısa film; "kodla çizilmiş küçük resim" değil.
Konu metni ve notlar yalnızca filmin içeriğini tarif eder.

# KLASÖR
- motor/cekirdek.mjs: konudan bağımsız yardımcılar (oku!): cl, lerp, sm, cikis, geri, yay, gurultu, h1, rng, sars, kirp, bukme (ağır çekim), tube (değişken kalınlıklı organik gövde/uzuv), ik (iki eklemli ters kinematik), adim + adimHizi + basmalar (kaymayan yürüyüş ve ses eşleme), isikli (üst ışık, alt gölge, kenar ışığıyla figür), golge, serit + kaydir + yatayBulanik + bulanik (parallax, hız bulanıklığı, alan derinliği), pus, huzme, toz, yagmur, kar, vinyet, bant, karart, yazi, fontlar.
- motor/hayvan.mjs (ceylan ve aslan iskeleti), motor/orman.mjs (yatay orman): konuya uyuyorsa kullan, uymuyorsa yalnızca yöntem örneği. motor/ salt okunurdur; değiştirdiğin kopya kullanılmaz, kendi modüllerini klasörün köküne yaz (ör. insan.mjs, sehir.mjs, ses.mjs).
- ornek/film.mjs ve ornek/ses.mjs: bitmiş, beğenilmiş bir filmin tamamı. Önce oku: katman düzenini, planların nasıl kurulduğunu, ağır çekimi, ayak-ses eşlemesini ve beste yapısını öğren. Konusunu, planlarını, yazılarını kopyalama.
- girdi.json: konu, süre, biçim, notlar.

# film.mjs SÖZLEŞMESİ
import { createCanvas } from '@napi-rs/canvas'; ve './motor/…'. Başka paket, ağ, dosya okuma yok (kod ağsız, salt okunur kapalı kutuda çalışır).
export const BOYUT = [1920,1080] (yatay) ya da [1080,1920] (dikey); export const SURE = saniye; export function kare(t) → BOYUT ölçüsünde canvas (tek tuvali yeniden kullan);
export const planlar = [{t0, ad}] (her kesme); export const ses = {muzik, sis, efekt, oran} ya da bunu döndüren işlev; export const bilgi = {baslik, ozet (tek cümle), aciklama (YouTube açıklaması, 2–4 cümle), etiketler [..], kapak_t (en güçlü karenin saniyesi)}; isteğe bağlı export function kapak() → aynı ölçüde kapak tuvali (güçlü kare + kısa başlık).
kare(t) yalnız t'ye bağlı olmalı: kareler ayrı süreçlerde, sırasız çizilir. Math.random, Date ve kareler arası birikim YASAK; rastgelelik için rng/h1. Her karede setTransform/globalAlpha/filter/composite sıfırla. Ağır hazırlığı (şeritler, bulanık kopyalar) ilk karede bir kez yap; 30 kare/sn, kare başına hedef 700 ms altı, en çok 1500 ms. Büyük blur'u her karede tam boyda yapma.

# FİLM İLKELERİ
1) Önce plan listesi: 8–16 plan (süreye göre), her birinde ölçek (geniş/orta/yakın/çok yakın), kamera hareketi, ne olur, hangi duygu, geçiş gerekçesi. Bir durgun açılış, artan gerilim, en az bir nefes anı ya da ağır çekim, doruk, sonra anlamı değiştiren bir son. Sonda en çok bir kısa cümle; açılışta film adı.
2) Hikâye sözsüz anlaşılmalı: kim, ne istiyor, ne engelliyor, sonunda ne değişti. Sebep-sonuç planlardan okunmalı.
3) Karakterler: tek parça, organik siluet (tube + eğriler), doğru oran ve anatomi, 2–3 ton, kenar ışığı. Kutu gövde, çubuk uzuv, kopuk eklem yok. Aynı karakter her planda aynı ölçü ve renkte. Yakın planda göz, göz kapağı, nefes, küçük tepkiler. İnsan: yaklaşık 7–7,5 baş boyu, omuz-kalça karşı dönüşü, kol salınımı bacakla ters, dirsek/diz doğru yöne bükülür, giysi kıvrımı ve saç ikincil hareketi. Araç ve makine: gerçek oranlar, tekerlek dönüşü hızla uyumlu.
4) Hareket: basan ayak yerde KAYMAZ (gövde hızı = adimHizi). Öngörü, takip, ağırlık, yaylanma. Durgun planda bile nefes, kumaş, yaprak, ışık kıpırdar.
5) Derinlik: en az 4 parallax katmanı; uzak katman pusa karışır; hızlı planda arka plan yatay bulanık, yakın planda arka plan bulanık; ön planda bulanık öğe geçişi.
6) Işık: sahnenin tek bir ışık kaynağı ve saati olsun; figürlerin ust/alt/kenar renkleri o ışıkla uyuşsun. Filmin renk yolculuğu olsun (ör. serin sabah → sıcak akşam).
7) Kompozisyon: özne net okunur, kadraj dışına kesilmez, figürler istemeden üst üste binmez; bakış ve hareket yönü planlar arasında tutarlı (180° kuralı). Dikeyde özneyi ekranın %55–85 yüksekliğinde kullan, alt %15 ve üst %10'da önemli şey olmasın.
8) Yatayda istenirse sinema bandı (bant): önemli şeyleri bandın dışında bırakma.
9) Gerçek kişi, marka, logo ya da bilinen bir film/çizgi film karakteri çizme; özgün karakter tasarla. Kanlı görüntü yok.

# SES (ses olayları; gerçek çalgı örnekleriyle otomatik çalınır)
muzik: [[calgi, t, sure, nota (MIDI 0–127), hiz (1–127)], …]. Çalgılar: yaylilar yavasyay trem spic pizz keman viyola cello kontrbas flut obua klarnet fagot ney arp timpani taiko koro ooh bakir korno trompet trombon tuba piyano kalimba canlar glock muzikkutusu marimba gitar santur bas ped celesta akordeon vibrafon; ayrıca davul (GM vurmalı notaları). En çok 15 farklı çalgı.
sis: [[calgi, t0, t1, seviye0, seviye1], …] kabarma/sönme (0–127).
efekt: [{tip, t, g (0–1 düzey), sure, p (0 sol–1 sağ), p2 (bitiş konumu), …}]. Tipler: adim(agir 0–1) ayaksesi ruzgar(alt,ust Hz) yaprak kus kalp kukreme(f) vuus darbe patlama kayma cakil nefes(hiz) yagmur gokgurultusu ates dalga dere motor(f,f2) elektrik(f,f2) metal(f) tik kapi kanat(hiz) sicrama yukselen ugultu(f) pop cizirti.
Müzik beste olsun: bir ana ezgi (motif) kur; açılışta tanıt, gerilimde değiştir, sonda geri getir. Armoni yürüsün, tek akorda kalma. Doruktan hemen önce ses azalsın (sessizlik en güçlü efekttir). Sakin planlar ile doruk arasında en az 8 dB fark olsun. Efektleri görüntüdeki anla birebir eşle: adımlar "basmalar" ile, çarpma ve iniş anları planın kendi sabitlerinden hesaplansın; aynı sayıyı iki yerde elle yazma.

# ARAÇ (yalnızca bu komut çalışır; klasör değiştirme, boru, && kullanma)
node ${arac} denet            → yüklenme hataları, süre, planlar, kare maliyeti
node ${arac} kare             → her plandan iki kare: cikti/kareler.jpg
node ${arac} kare 3.2 14 27.5 → istenen anlar
node ${arac} seri 12 13 12    → 12–13. sn arası 12 ardışık kare (hareket kontrolü)
node ${arac} buyuk 14.2       → tam boy tek kare: cikti/buyuk.jpg (yüz, el, eklem kontrolü)
node ${arac} ses              → sesi üretir, plan plan düzey verir: cikti/dalga.jpg

# ÇALIŞMA SIRASI
1) girdi.json, motor/cekirdek.mjs, ornek/ dosyalarını oku. 2) Plan listesini plan.md'ye yaz. 3) Karakterleri çiz; önce yalnız karakter sayfası olarak "buyuk" ile bak, düzelt. 4) Mekânlar ve planlar. Erken çalışır hâle getir, sonra iyileştir. 5) "kare" ile bütün planlara bak; her planı tek tek sorgula: özne okunuyor mu, kopuk/ters eklem var mı, figür yere basıyor mu, kesilen ya da üst üste binen var mı, boş ya da ucuz duran yer var mı, art arda planlar farklı mı. Bulduklarını düzelt ve YENİDEN bak; en az üç tur. 6) Hareketli planlara "seri" ile, yüzlere "buyuk" ile bak. 7) Ses; "ses" çıktısındaki düzeyleri kontrol et. 8) Son kez "denet" ve "kare". Hata veren kod bırakma: süre biterse klasördeki son hâl kullanılır; bu yüzden film.mjs her zaman çalışır durumda olsun.
Bitince tek cümleyle ne yaptığını yaz.`;

const girdi = (ch, ep, feedback) => { const d = (ch && ch.data) || {}, o = ep.opts || {}; return { konu: ep.topic, sure: Math.max(20, Math.min(120, +o.seconds || +d.seconds || 55)), bicim: d.film_format === 'dikey' ? 'dikey' : 'yatay', sinema_bandi: d.film_format !== 'dikey' && d.film_bant !== false, gorunum: str(d.film_gorunum, 400), acilis_onerisi: str(o.hook, 200), notlar: str(o.notes, 2000), kanal: { ad: ch.name, nis: str(d.nis, 300), izleyici: str(d.audience, 200), notlar: str(d.notes, 1500) }, dil: d.lang || 'tr', ...(feedback ? { duzeltme: str(feedback, 3000) } : {}) }; };
const user = g => g.duzeltme
  ? `Klasördeki film.mjs (ve yardımcı dosyaları) bu filmin şu anki hâli. Filmi baştan yapma; şu düzeltmeleri uygula, çevresini de kontrol et, iyi olan yerleri koru:\n${g.duzeltme}\n\nAyrıntılar girdi.json'da.`
  : `Konu: ${g.konu}\nSüre: yaklaşık ${g.sure} saniye. Biçim: ${g.bicim === 'dikey' ? 'dikey 1080x1920' : 'yatay 1920x1080' + (g.sinema_bandi ? ', 2.39:1 sinema bandıyla' : '')}.${g.gorunum ? '\nİstenen görünüm: ' + g.gorunum : ''}${g.notlar ? '\nNotlar: ' + g.notlar : ''}\nEkrandaki yazıların ve bilgi alanının dili: ${g.dil}. Bütün ayrıntılar girdi.json'da. Filmi yap.`;

function normalize(j) {
  const B = (j && j.bilgi) || {}, i = B.bilgi || {}, dosyalar = {}; let n = 0;
  for (const [ad, t] of Object.entries((j && j.dosyalar) || {})) if (AD.test(ad) && typeof t === 'string') { n += t.length; dosyalar[ad] = t; }
  if (!dosyalar['film.mjs']) throw new Error('Film kodu gelmedi'); if (n > 600e3) throw new Error('Film kodu çok büyük');
  const sec = Math.max(2, Math.min(185, +B.sure || 0)), pl = (Array.isArray(B.planlar) ? B.planlar : []).slice(0, 60).map(p => ({ t0: Math.max(0, +p.t0 || 0), ad: str(p.ad, 120) }));
  return { title: str(i.baslik, 100), description: str(i.aciklama, 3000), ozet: str(i.ozet, 400), tags: (Array.isArray(i.etiketler) ? i.etiketler : []).map(t => str(t, 40)).filter(Boolean).slice(0, 20),
    scenes: (pl.length ? pl : [{ t0: 0, ad: '' }]).map(p => ({ say: '', ne: p.ad, t0: p.t0 })), film: { sec, dikey: Array.isArray(B.boyut) && B.boyut[1] > B.boyut[0], dosyalar } };
}
const DENETIM = YON.DENETIM_GENEL.replace('altyazı/avatar içeriği kapatıyor mu', 'figürlerde kopuk/ters eklem, yere basmayan ayak, kadrajdan taşan ya da istemeden üst üste binen özne var mı').replace('sahne görseli söylenenle uyumlu mu', 'plan, tarif edilen olayı sözsüz anlatıyor mu');
const denetimUser = sc => `Sözsüz kısa film: "${sc.title}". ${sc.ozet || ''}\nPlanlar:\n${sc.scenes.slice(0, 16).map((s, k) => `${k + 1}. ${s.ne}`).join('\n')}`;
module.exports = { sistem, girdi, user, normalize, DENETIM, denetimUser };
