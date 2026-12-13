// Hikâye yapısı kuralları (Shorts, Podcast, Kukla hikâye ortak):
// 1) ilk 3 saniye: güçlü açılış (hook) + alternatifler, 2) "ve sonra" yerine "ama / bu yüzden",
// 3) sade dil ve yapay zekâ izi temizliği, 4) açılış puanı (Güçlü / Orta / Zayıf) ve hikâye denetimi.

// Açılış kalıpları (viral hook kütüphanelerindeki kalıpların Türkçe, eğitim içeriğine uyarlanmış özeti)
const KALIPLAR = {
  merak: ['Merak boşluğu', 'Cevabı hemen vermeyen, "sonra ne oldu?" dedirten cümle — "Bu parçayı söken usta iki gün sonra dükkânı kapattı."'],
  ters_kose: ['Ters köşe / yanlış bilinen', 'Yaygın bir inancı yıkar — "Lastiğe fazla hava basmak yakıt tasarrufu sağlamaz."'],
  rakam: ['Şok edici rakam', 'Somut, şaşırtıcı tek bir sayı — "Türkiye\'de her 4 arabadan biri yanlış yağla dolaşıyor."'],
  soru: ['İzleyiciye doğrudan soru', '"Sen" diye sorulan, cevabı bilinmeyen soru — "Arabanın aküsü kışın neden aniden ölür, hiç düşündün mü?"'],
  tehlike: ['Uyarı / tehlike / kayıp', 'Kaçırırsa kaybedeceğini söyler — "Bu ışık yanıyorsa 50 kilometre daha gitme."'],
  hikaye: ['Olayın ortasından başlama', 'Giriş yapmadan sahnenin içine atar — "Gece ikide otoyolda direksiyon bir anda kilitlendi."'],
  itiraf: ['İtiraf / kişisel hata', 'Anlatıcının yanılgısı ya da başarısızlığı — "Üç ay video attım, kimse izlemedi."'],
  sir: ['Sır / bilinmeyen', 'Herkesin bilmediği bir şey vaat eder — "Servislerin sana söylemediği bir ayar var."'],
  karsilastirma: ['Karşılaştırma / meydan okuma', 'İki şeyi karşı karşıya koyar — "Elektrikli araba mı, dizel mi? Cevap kilometrene bağlı değil."'],
  liste: ['Sayılı vaat', 'Net bir sayıyla ne kazanacağını söyler — "Motor bozulmadan önce verdiği 3 işaret."'],
  sonuc: ['Sonuçtan başlama', 'Çarpıcı sonucu önce söyler, nasıl olduğunu sonra anlatır — "Bu kız 17 yaşında kendi motorunu yaptı. Şöyle başladı:"'],
};
const KALIP_TXT = Object.entries(KALIPLAR).map(([k, [ad, d]]) => `  · ${k} — ${ad}: ${d}`).join('\n');

// Açılışta kullanılmaması gereken zayıf girişler ve yapay zekâ metni izleri
const ZAYIF_ACILIS = ['merhaba', 'selam', 'herkese', 'hoş geldiniz', 'hoşgeldiniz', 'bugün', 'bu videoda', 'bu bölümde', 'bu yazıda', 'ben ', 'evet arkadaşlar', 'arkadaşlar', 'sevgili izleyiciler', 'değerli', 'günümüzde', 'hepimiz biliyoruz'];
const YZ_IZI = ['günümüzde', 'sonuç olarak', 'sonuç itibarıyla', 'unutmayın ki', 'unutmamak gerekir', 'önemle belirtmek gerekir', 'belirtmek gerekir ki', 'hayatımızın vazgeçilmez', 'vazgeçilmez bir parçası', 'gelin birlikte', 'haydi gelin', 'keşfedelim', 'derinlemesine', 'devrim niteliğinde', 'kritik öneme sahip', 'büyük önem taşır', 'büyük önem taşımaktadır', 'önemli bir rol oynar', 'önemli bir rol oynamaktadır', 'dünyasına yolculuk', 'yolculuğa çıkalım', 'birçok farklı', 'çeşitli faktörler', 'göz önünde bulundurulmalıdır', 'en önemlisi de', 'şunu söylemek gerekir', 'kısacası', 'özetlemek gerekirse', 'son derece', 'oldukça önemli', 'ayrıca belirtmek', 'bu bağlamda', 'söz konusu', 'mevcut durumda', 'adeta bir'];
const VE_SONRA = /\b(ve sonra|ardından|daha sonra|sonrasında|bunun üzerine de|ve ondan sonra)\b/giu;

// Claude'a giden kural bloğu. ne: 'shorts' | 'podcast' | 'hikaye'
function rules(ne) {
  const uzun = ne === 'podcast';
  return `
HİKÂYE YAPISI KURALLARI (izleyici ilk 3 saniyede kalır ya da geçer):
1) İLK 3 SANİYE — AÇILIŞ (HOOK): ${ne === 'shorts' ? 'İlk sahnenin seslendirmesi' : 'Metnin İLK satırı'} güçlü bir açılış cümlesidir: en fazla 14 kelime, ilk kelimeden merak açar. "Merhaba", "Bugün…", "Bu videoda/bölümde…", "Hoş geldiniz", kendini tanıtma ya da konunun adını söyleme ile BAŞLAMA${uzun ? ' (tanışma ve konu tanıtımı açılış cümlesinden SONRA gelir: önce soğuk açılış, sonra kısa selam)' : ''}. Şu kalıplardan konuya en uygununu kullan:
${KALIP_TXT}
  Açılışın verdiği sözü metin içinde mutlaka karşıla (cevapsız kanca, tık tuzağı yok). Yanıltıcı, abartılı ya da doğru olmayan açılış YAZMA; doğruluk her zaman önce gelir.
  JSON'a "hooks" listesi ekle: 4 açılış seçeneği, her biri {"t":"cümle","kalip":"${Object.keys(KALIPLAR).join('|')}","puan":0-100,"neden":"kısa gerekçe"}. İLK seçenek metinde kullandığın açılıştır (aynı cümle); diğer üçü farklı kalıplardan güçlü alternatiflerdir.
2) "VE SONRA" DEĞİL, "AMA / BU YÜZDEN": Olayları ve bilgileri "ve sonra, ardından, daha sonra" diye sıralama. Her adım bir öncekine "ama" (engel, çatışma, sürpriz) ya da "bu yüzden" (sonuç, karar) ile bağlansın; böylece her satır yeni bir soru açar, sonraki satır cevaplar. Bu kelimeleri her cümlede tekrar etme — bağlantı anlamda olsun ("Ama…", "İşte bu yüzden…", "Sorun şu:", "Peki ne oldu?").${uzun ? ' Uzun metinde her 60–90 saniyede bir küçük bir merak tazele ("Ama asıl ilginç kısım şu…").' : ' Videonun ortasında bir kez daha küçük bir merak tazele.'}
3) SADE DİL, YAPAY ZEKÂ İZİ YOK: Ortaokul öğrencisinin ilk dinleyişte anlayacağı dil: kısa cümle, cümlede tek fikir, günlük kelime, somut örnek (atölyeden, sokaktan, evden). Teknik terim gerekiyorsa bir kez basitçe açıkla. Şu kalıp ve dolgu sözleri KULLANMA: ${YZ_IZI.slice(0, 26).map(x => '"' + x + '"').join(', ')}. Ünlem ve abartı sıfatlarını (inanılmaz, muhteşem, efsane) azalt.
4) SON KONTROL: Yanıtı vermeden önce metni bir kez baştan oku: açılış 3 saniyeye sığıyor mu, "ve sonra" zinciri kaldı mı, yukarıdaki kalıplardan biri geçiyor mu? Varsa düzelt, sonra JSON'u ver.`;
}
// Kullanıcı metni kendisi verdiyse (konuşan karakter, hazır metin) metin değişmez; yalnızca öneri istenir
const ONERI = `\nNOT: Kullanıcının kelimesi kelimesine verdiği metni değiştirme; "hooks" listesini yine de yaz (ilk seçenek mevcut açılış, diğerleri öneri).`;

function hooksClean(list) {
  return (Array.isArray(list) ? list : []).filter(h => h && h.t).slice(0, 5).map(h => ({ t: String(h.t).replace(/\s+/g, ' ').trim().slice(0, 220), kalip: KALIPLAR[h.kalip] ? h.kalip : '', puan: Math.max(0, Math.min(100, Math.round(+h.puan || 0))), neden: String(h.neden || '').slice(0, 200) }));
}
const low = s => String(s || '').toLocaleLowerCase('tr').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

// Kural tabanlı açılış puanı (Claude'suz, anında): ilk cümlenin gücü
function hookScore(text) {
  const t = low(text).replace(/^["'“”‘’«»\s]+/, ''); const first = (t.match(/^[^.!?…]*[.!?…]?/) || [t])[0];
  const words = first.split(/\s+/).filter(Boolean); const neden = []; let p = 45;
  if (!words.length) return { puan: 0, seviye: 'Zayıf', neden: ['Açılış cümlesi yok'] };
  if (words.length <= 12) { p += 10; } else if (words.length > 20) { p -= 15; neden.push(`İlk cümle uzun (${words.length} kelime); 3 saniyeye sığmaz, 14 kelimenin altına indirin`); }
  const weak = ZAYIF_ACILIS.find(w => first.startsWith(w));
  if (weak) { p -= 35; neden.push(`"${weak.trim()}" ile başlıyor; izleyici ilk saniyede geçer`); }
  const W = words.map(w => w.replace(/[^\p{L}\d%]/gu, '')), has = list => W.some(w => list.includes(w)), ends = re => W.some(w => re.test(w));
  if (/\d/.test(first) || has(['iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on', 'yüz', 'bin', 'milyon', 'milyar', 'yarısı', 'katı', 'yüzde'])) { p += 12; neden.push('Somut sayı var'); }
  if (has(['sakın', 'asla']) || ends(/(yorsa|yorsan|ırsan|irsen|ursan|ürsen)$/u) || ends(/^\p{L}{4,}(sa|se)$/u) || /(me|ma)[.!]?$/u.test(first.trim()) || ends(/^\p{L}{3,}(maz|mez)$/u)) { p += 10; neden.push('Net uyarı / iddia var'); }
  if (/\?/.test(first) || has(['neden', 'niye', 'nasıl', 'hiç', 'kim', 'hangi'])) { p += has(['neden', 'niye', 'nasıl', 'hiç']) ? 10 : 5; neden.push('Soru / merak açıyor'); }
  if (has(['sen', 'senin', 'sana', 'seni', 'siz', 'sizin', 'size']) || /(n|nız|niz|nuz|nüz) (mı|mi|mu|mü)\??/u.test(first) || ends(/(sın|sin|sun|sün|san|sen)$/u)) { p += 8; neden.push('İzleyiciye doğrudan sesleniyor'); }
  if (has(['ama', 'aslında', 'sanılanın', 'sandığın', 'sandığınız', 'değil', 'yanlış', 'kimse', 'bile'])) { p += 12; neden.push('Ters köşe / çatışma var'); }
  if (ends(/^(hata|sır|tehlike|yasak|gizli|uyarı|dikkat|kaybet|bozul|patla|öldü|çöktü|kapandı|kilitlendi|yandı|kaza)/u)) { p += 10; neden.push('Risk / sır / olay duygusu var'); }
  const yz = YZ_IZI.filter(x => first.includes(x)); if (yz.length) { p -= 15 * yz.length; neden.push('Kalıp söz: ' + yz.join(', ')); }
  if (!weak && words.length <= 14 && neden.length === 0) neden.push('Kısa ama merak unsuru zayıf; soru, sayı ya da ters köşe ekleyin');
  p = Math.max(0, Math.min(100, p));
  return { puan: p, seviye: p >= 70 ? 'Güçlü' : p >= 45 ? 'Orta' : 'Zayıf', neden: neden.slice(0, 4) };
}
// Hikâye denetimi: "ve sonra" zincirleri ve yapay zekâ kalıpları (satır numarasıyla)
function storyAudit(texts) {
  const veSonra = [], yz = [];
  texts.forEach((x, i) => { const t = low(x); const m = t.match(VE_SONRA); if (m) veSonra.push({ i, n: m.length, w: m[0] }); for (const k of YZ_IZI) if (t.includes(k)) yz.push({ i, w: k }); });
  return { ve_sonra: veSonra.slice(0, 30), yz: yz.slice(0, 30), ve_sonra_n: veSonra.reduce((a, x) => a + x.n, 0) };
}
const GUCLENDIR = 'Yalnızca açılışı güçlendir: ilk cümleyi hikâye kurallarındaki kalıplardan biriyle en fazla 14 kelimelik, ilk saniyeden merak açan bir cümleye çevir (selam ve tanıtım ondan sonra gelsin). Ayrıca metindeki "ve sonra / ardından" zincirlerini "ama / bu yüzden" bağlantısına çevir ve yapay zekâ kalıp sözlerini sadeleştir. Bilgileri ve geri kalan akışı koru.';


/* ---------- İngilizce: aynı ölçütler (zayıf giriş, merak, sayı, ters köşe, doğrudan hitap, risk) ---------- */
const EN_WEAK = ['hey guys', 'hi guys', 'hey everyone', 'hi everyone', 'hello', 'welcome', 'in this video', 'in today', 'today we', 'today i', 'today', 'so today', "what's up", 'whats up', 'my name is', "let's talk", 'lets talk'];
const EN_AI = ["let's dive", 'lets dive', 'dive into', 'delve', 'in conclusion', 'game-changer', 'game changer', "it's important to note", 'it is important to note', "in today's fast-paced", 'fast-paced world', 'unlock the', 'buckle up', 'without further ado', "whether you're", 'navigate the', 'realm of', 'tapestry', 'embark on', 'ever-evolving', 'in summary', 'at the end of the day', 'revolutionize', 'seamless'];
const EN_THEN = /\b(and then|after that|and after that|afterwards)\b/gi;
function hookScoreEn(text) {
  const t = String(text || '').toLowerCase().replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim(), first = (t.match(/^[^.!?]*[.!?]?/) || [t])[0];
  const W = first.split(/\s+/).filter(Boolean).map(w => w.replace(/[^\p{L}\d%$']/gu, '')), has = l => W.some(w => l.includes(w)); const neden = []; let p = 45;
  if (!W.length) return { puan: 0, seviye: 'Zayıf', neden: ['Açılış cümlesi yok'] };
  if (W.length <= 12) p += 10; else if (W.length > 20) { p -= 15; neden.push(`İlk cümle uzun (${W.length} kelime); 3 saniyeye sığmaz`); }
  const weak = EN_WEAK.find(w => first.startsWith(w)); if (weak) { p -= 35; neden.push(`"${weak}" ile başlıyor; izleyici ilk saniyede geçer`); }
  if (/\d/.test(first) || has(['two', 'three', 'four', 'five', 'ten', 'hundred', 'thousand', 'million', 'billion', 'half', 'double', 'percent'])) { p += 12; neden.push('Somut sayı var'); }
  if (/\?/.test(first) || has(['why', 'how', 'what', 'ever'])) { p += has(['why', 'how', 'ever']) ? 10 : 5; neden.push('Soru / merak açıyor'); }
  if (has(['you', 'your', "you're", 'yours'])) { p += 8; neden.push('İzleyiciye doğrudan sesleniyor'); }
  if (has(['but', 'actually', 'never', 'nobody', 'wrong', 'myth', 'stop', "don't", 'dont', 'not', 'even', 'lie'])) { p += 12; neden.push('Ters köşe / çatışma var'); }
  if (W.some(w => /^(mistake|kill|ruin|destroy|secret|danger|warning|broke|crash|fail|explod|dead|burn|cost)/.test(w))) { p += 10; neden.push('Risk / sır / olay duygusu var'); }
  const yz = EN_AI.filter(x => first.includes(x)); if (yz.length) { p -= 15 * yz.length; neden.push('Kalıp söz: ' + yz.join(', ')); }
  if (!weak && W.length <= 14 && !neden.length) neden.push('Kısa ama merak unsuru zayıf; soru, sayı ya da ters köşe ekleyin');
  p = Math.max(0, Math.min(100, p)); return { puan: p, seviye: p >= 70 ? 'Güçlü' : p >= 45 ? 'Orta' : 'Zayıf', neden: neden.slice(0, 4) };
}
function storyAuditEn(texts) {
  const veSonra = [], yz = [];
  texts.forEach((x, i) => { const t = String(x || '').toLowerCase(); const m = t.match(EN_THEN); if (m) veSonra.push({ i, n: m.length, w: m[0] }); for (const k of EN_AI) if (t.includes(k)) yz.push({ i, w: k }); });
  return { ve_sonra: veSonra.slice(0, 30), yz: yz.slice(0, 30), ve_sonra_n: veSonra.reduce((a, x) => a + x.n, 0) };
}
// Dile göre: tr ve en kural tabanlı; diğer dillerde Claude'un kendi puanı kullanılır
function scoreFor(text, lang, claudeScore) {
  if (!lang || lang === 'tr') return hookScore(text);
  if (lang === 'en') return hookScoreEn(text);
  const p = Math.max(0, Math.min(100, Math.round(+claudeScore || 0)));
  return { puan: p, seviye: p >= 70 ? 'Güçlü' : p >= 45 ? 'Orta' : 'Zayıf', neden: ['Bu dilde kural tabanlı puan yok; Claude\'un puanı'] };
}
const auditFor = (texts, lang) => !lang || lang === 'tr' ? storyAudit(texts) : lang === 'en' ? storyAuditEn(texts) : { ve_sonra: [], yz: [], ve_sonra_n: 0 };

module.exports = { KALIPLAR, rules, ONERI, hooksClean, hookScore, storyAudit, scoreFor, auditFor, GUCLENDIR };
