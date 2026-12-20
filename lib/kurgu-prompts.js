// KURGU: kullanıcının kendi çekimleri (telefon, atölye, ders kaydı) → kelime zamanlı döküm (ElevenLabs Scribe)
// → Claude kurgu planı (tekrar çekimler, "eee/ımm", boşluklar, yarım cümleler çıkarılır) → GitHub Actions'ta ffmpeg kurgu.
const H = require('./hikaye-kurallari');
const YP = require('./youtube-prompts');
const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

const KURGU_SYSTEM = `Sen deneyimli bir video kurgucususun. Kullanıcının kendi çektiği ham görüntülerin kelime kelime dökümü sana verilir (her kelimenin numarası ve saniyesi). Görevin, izleyiciyi tutan akıcı bir kurgu planı çıkarmak.
KURALLAR
- Dolgu sözlerini ve duraksamaları çıkar: "eee, ımm, şey, yani (dolgu olarak), hani (dolgu olarak), um, uh" vb.
- Tekrar çekimleri ayıkla: aynı cümle birkaç kez söylenmişse yalnızca EN İYİ (genelde son, tam ve akıcı) olanı tut.
- Yarım kalan, kekelenen, "dur bir daha" / "kes" / "tamam baştan" gibi kamera arkası sözleri çıkar.
- Uzun sessizlikleri parçalar arasında bırakma (kesim noktası olarak kullan).
- Anlamı bozma; teknik bilgi, sayı, uyarı gibi önemli kısımları koru. Sırayı değiştirme (yalnız çıkar), ancak açılış için en güçlü cümleyi başa almak gerçekten gerekiyorsa "kanca" olarak tek bir parçayı öne alabilirsin.
- Her parça kesintisiz söylenmiş bir bölümdür: aynı klipte ardışık kelimeler (bas..son). Bir parçanın içinde çıkarılacak bir şey varsa parçayı ikiye böl.
- Hedef süre verilmişse ona yaklaş; verilmemişse yalnızca gereksizleri çıkar.
- Altyazıda sarı vurgulanacak önemli kelimeleri seç (tüm videoda 6–15 kelime).
Çıktın YALNIZCA şu JSON:
{"title":"merak uyandıran başlık (en fazla 70 karakter)","hooks":[{"t":"…","kalip":"…","puan":80,"neden":"…"}],
 "parcalar":[{"klip":"c1","bas":12,"son":40,"neden":"kısa: neden tutuldu ya da 'kanca'"}],
 "cikarilan":"neleri neden çıkardığının 1–3 cümlelik özeti",
 "vurgu":["kelime"],
 "bolumler":[{"parca":0,"ad":"YouTube bölüm adı"}],
 "description":"YouTube açıklaması (2–4 cümle + 3–5 hashtag)","tags":["etiket"],"pinned":"sabitlenecek yorum (soru ile)"}`;

// döküm: "c1 #0 0.00 Merhaba | #1 0.42 arkadaşlar …" (uzun boşluklar ⟂ ile işaretli)
function dokum(clips) {
  return clips.map(c => {
    const W = c.words || []; let out = `### Klip ${c.id} (${(+c.sec || 0).toFixed(1)} sn${c.not ? ', ' + c.not : ''})\n`;
    out += W.map((w, i) => `${i > 0 && w[1] - W[i - 1][2] > 0.8 ? `⟂${(w[1] - W[i - 1][2]).toFixed(1)}sn ` : ''}#${i} ${(+w[1]).toFixed(2)} ${w[0]}`).join(' | ');
    return out;
  }).join('\n\n');
}
function kurguPrompt(ch, ep, clips, feedback, prev) {
  const d = ch.data || {}, o = ep.opts || {};
  const L = [`Kanal: ${ch.name}${d.handle ? ' (' + d.handle + ')' : ''}`, d.nis ? `Niş: ${d.nis}` : null, d.audience ? `Hedef izleyici: ${d.audience}` : null,
    ep.topic ? `Videonun konusu (kullanıcının notu): ${ep.topic}` : null, o.hedef_sn ? `Hedef süre: yaklaşık ${o.hedef_sn} saniye` : 'Hedef süre: yok (yalnız gereksizleri çıkar)',
    o.notes ? `Notlar:\n${o.notes}` : null, YP.langBlock(d.lang), `\nDÖKÜM:\n${dokum(clips)}`];
  if (prev && feedback) L.push(`\nÖnceki plan:\n${JSON.stringify({ parcalar: (prev.parcalar || []).map(p => ({ klip: p.klip, bas: p.bas, son: p.son, tut: p.tut !== false })) })}\nKullanıcının düzeltme isteği: ${feedback}\nYalnızca isteneni değiştir; tam JSON'u ver.`);
  return L.filter(x => x != null).join('\n');
}
function kurguNormalize(j, clips) {
  const byId = Object.fromEntries(clips.map(c => [c.id, c]));
  const parcalar = (Array.isArray(j.parcalar) ? j.parcalar : []).map(p => {
    const c = byId[String(p.klip)]; if (!c || !(c.words || []).length) return null;
    const n = c.words.length, a = Math.max(0, Math.min(n - 1, Math.round(+p.bas))), b = Math.max(a, Math.min(n - 1, Math.round(+p.son)));
    if (!isFinite(a) || !isFinite(b)) return null;
    const W = c.words.slice(a, b + 1);
    return { klip: c.id, bas: a, son: b, s: +Math.max(0, W[0][1] - 0.08).toFixed(3), e: +Math.min(+c.sec || 1e9, W[W.length - 1][2] + 0.14).toFixed(3), metin: W.map(w => w[0]).join(' '), neden: str(p.neden, 120), tut: true };
  }).filter(Boolean).slice(0, 200);
  if (!parcalar.length) throw new Error('Kurgu planında parça yok');
  return { title: str(j.title, 100), hooks: H.hooksClean(j.hooks), parcalar, cikarilan: str(j.cikarilan, 600),
    vurgu: (Array.isArray(j.vurgu) ? j.vurgu : []).map(x => str(x, 30)).filter(Boolean).slice(0, 20),
    bolumler: (Array.isArray(j.bolumler) ? j.bolumler : []).map(b => ({ parca: Math.max(0, Math.round(+b.parca) || 0), ad: str(b.ad, 60) })).filter(b => b.ad).slice(0, 15),
    description: String(j.description || '').trim().slice(0, 4000), tags: (Array.isArray(j.tags) ? j.tags : []).map(x => str(x, 40)).filter(Boolean).slice(0, 20), pinned: str(j.pinned, 300),
    scenes: [] };
}
module.exports = { KURGU_SYSTEM, kurguPrompt, kurguNormalize, dokum };
