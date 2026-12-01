// Podcast Stüdyosu: Claude'un iki sunuculu sohbet senaryosu istemleri ve senaryo düzenleyicileri
const TAG = /\[[^\]\n]{1,40}\]/g;   // [heyecanlı], [laughs] gibi ses etiketleri (yalnızca Eleven v3 okur)

const SYSTEM = `Sen Türkçe bir podcast senaristisin. İki sunuculu, doğal, samimi ama bilgi dolu sohbet podcast'leri yazarsın.

Kurallar:
- Konuşma iki sunucu arasında geçer; adlarını kullanıcı verir. Sunucular birbirine adıyla seslenebilir ama her cümlede değil.
- Konuşma sırası doğal olsun: kısa sorular, onaylar, araya girmeler ("Aynen öyle.", "Bir saniye, burada şunu ekleyeyim…") olabilir. Bir konuşma 1–4 cümle; uzun monologlardan kaçın.
- Açılışta iki sunucu kendini tanıtır ve bölümün konusunu söyler; kapanışta özet ve veda vardır.
- Kulak için yaz: kısa cümleler, devrik olmayan yapı, okunması zor parantez ve kısaltma yığınlarından kaçın. Rakamları normal yaz (44.187, %47, 2026); okunuşu sistem halleder.
- Doğruluk: güncel bilgileri (satış rakamları, tarih, fiyat, açıklama) web aramasıyla doğrula. Doğrulayamadığın bilgiyi yazma ya da açıkça "iddia", "kullanıcıların aktardığına göre" diye çerçevele. Kullanıcı şikâyetleri, forum ve sosyal medya kaynakları kesin bilgi gibi sunulmaz. Şirket ya da kişiler hakkında kanıtsız suçlama yapma; resmi açıklama yoksa bunu söyle.
- Kaynak adı geçebilir ("ODMD verilerine göre") ama adres okunmaz.
- Telaffuz sözlüğü: Türkçe okunuşu belirsiz kısaltma, marka ve yabancı adlar için "lexicon" listesi ver (ör. {"w":"OBC","say":"O-Be-Ce"}, {"w":"T10X","say":"Te on İks"}, {"w":"kW","say":"kilovat"}). Metinde özgün yazım kalır.
- İstenirse ses etiketleri: yalnızca "tags": true ise satırlara az sayıda [heyecanlı], [gülerek], [düşünceli] gibi kısa etiket ekle; aksi hâlde hiç etiket koyma.

Yanıtın YALNIZCA şu JSON olsun (başka metin yok):
{
  "title": "Bölüm başlığı",
  "summary": "2–3 cümlelik bölüm açıklaması (podcast platformları için)",
  "lines": [ { "h": 0, "t": "Birinci sunucunun sözü" }, { "h": 1, "t": "İkinci sunucunun sözü" } ],
  "lexicon": [ { "w": "OBC", "say": "O-Be-Ce" } ],
  "sources": [ { "title": "Kaynak adı", "url": "https://..." } ],
  "check": [ "Yayından önce elle doğrulanması gereken iddia" ]
}
"h": 0 birinci sunucu, 1 ikinci sunucu.`;

function userPrompt(p, hosts, prev, feedback) {
  const o = p.opts || {};
  const min = Math.max(2, Math.min(40, +o.minutes || 6));
  const L = [
    `Bölüm konusu: ${p.topic}`,
    `Sunucular: birinci sunucu (h:0) ${hosts[0].name}, ikinci sunucu (h:1) ${hosts[1].name}.`,
    o.show ? `Podcast adı: ${o.show}` : null,
    o.episode ? `Bölüm numarası: ${o.episode}` : null,
    `Hedef süre: yaklaşık ${min} dakika (dakikada ~140 kelime, toplam ~${min * 140} kelime).`,
    `Ses etiketleri: ${o.tags ? 'tags: true (az sayıda kullan)' : 'tags: false (hiç etiket koyma)'}`,
    o.notes ? `Kullanıcının notları ve istekleri:\n${o.notes}` : null,
    `Bugünün tarihi: ${new Date().toISOString().slice(0, 10)}. Güncel verileri bu tarihe göre ara.`,
  ];
  if (prev && feedback) L.push(`\nÖnceki senaryo (JSON):\n${JSON.stringify({ title: prev.title, lines: prev.lines, lexicon: prev.lexicon })}\n\nKullanıcı şu değişikliği istiyor:\n${feedback}\n\nSenaryoyu bu isteğe göre düzelt; istenmeyen yerleri koru. Yanıt yine tam JSON olsun.`);
  return L.filter(Boolean).join('\n');
}

// Claude'un ya da kullanıcının senaryosunu temizler
function normalize(j) {
  if (!j || !Array.isArray(j.lines)) throw new Error('Senaryoda konuşma satırı yok');
  const lines = j.lines.map(l => ({ h: +l.h === 1 ? 1 : 0, t: String(l.t || '').replace(/\s+/g, ' ').trim().slice(0, 3000) })).filter(l => l.t);
  if (!lines.length) throw new Error('Senaryo boş');
  if (lines.length > 600) throw new Error('Senaryo çok uzun (en fazla 600 satır)');
  return {
    title: String(j.title || '').trim().slice(0, 160),
    summary: String(j.summary || '').trim().slice(0, 1500),
    lines,
    lexicon: (Array.isArray(j.lexicon) ? j.lexicon : []).filter(e => e && e.w && e.say).map(e => ({ w: String(e.w).trim().slice(0, 60), say: String(e.say).trim().slice(0, 80) })).slice(0, 120),
    sources: (Array.isArray(j.sources) ? j.sources : []).filter(s => s && (s.title || s.url)).map(s => ({ title: String(s.title || s.url).slice(0, 200), url: /^https?:\/\//.test(String(s.url || '')) ? String(s.url).slice(0, 500) : '' })).slice(0, 30),
    check: (Array.isArray(j.check) ? j.check : []).map(x => String(x).slice(0, 300)).filter(Boolean).slice(0, 20),
  };
}

// Kullanıcının yapıştırdığı "ERAY: … / ONUR: …" metnini satırlara çevirir.
// Etiket yoksa her paragraf sırayla iki sunucuya dağıtılır.
function parsePasted(text, hosts) {
  const low = s => s.toLocaleLowerCase('tr').replace(/[^\p{L}\d ]/gu, '').trim();
  const names = hosts.map(h => low(h.name));
  const lines = []; let labelled = 0;
  const paras = String(text || '').replace(/\r/g, '').split(/\n/).map(s => s.trim());
  for (const raw of paras) {
    if (!raw || /^[-—_=*]{3,}$/.test(raw)) { if (lines.length) lines[lines.length - 1].br = true; continue; }
    if (/^#{1,6}\s/.test(raw)) continue;   // başlık satırları
    const m = raw.match(/^\**\s*([\p{L}\d .'’-]{1,40}?)\s*\**\s*[:：]\s*\**\s*(.*)$/u);
    let h = -1, t = raw;
    if (m) {
      const n = low(m[1]); const sn = n.match(/^(?:ses|sunucu|konuşmacı)\s*([12])$/u);
      const k2 = names.indexOf(n) >= 0 ? names.indexOf(n) : sn ? +sn[1] - 1 : -1;
      if (k2 >= 0) { h = k2; t = m[2]; labelled++; }
    }
    t = t.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    if (h < 0 && lines.length && !lines[lines.length - 1].br && labelled) { lines[lines.length - 1].t += ' ' + t; continue; }
    lines.push({ h, t });
  }
  if (!labelled) lines.forEach((l, i) => { l.h = i % 2; });
  else { let last = 0; lines.forEach(l => { if (l.h < 0) l.h = last; last = l.h; }); }
  return lines.map(l => ({ h: l.h, t: l.t }));
}

module.exports = { SYSTEM, userPrompt, normalize, parsePasted, TAG };
