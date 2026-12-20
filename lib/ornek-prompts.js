// ÖRNEKTEN TARZ: kullanıcının beğendiği bir videodan (kareler + konuşma dökümü) görsel tarz jetonları ve anlatım üslubu çıkarılır.
// Kopya değil: renk/yazı/düzen/tempo gibi genel özellikler alınır; logo, karakter, marka adı, metin alınmaz.
const FONTS = ['Poppins', 'Anton', 'Archivo Black', 'Bangers', 'Bebas Neue', 'Caveat', 'Oswald', 'Patrick Hand', 'Playfair Display', 'Space Mono', 'Special Elite', 'IBM Plex Mono', 'VT323', 'Limelight', 'Press Start 2P'];
const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

const ORNEK_SYSTEM = `Sen bir video tasarım ve anlatım analistisin. Kullanıcının beğendiği bir videodan alınmış kareler (zaman sırasıyla, ızgara hâlinde) ve varsa konuşma dökümü verilir. Görsel dosyasına Read ile bak.
Amaç: kullanıcının KENDİ videoları için bu videonun GENEL tarzını kodla yeniden üretilebilir jetonlara çevirmek. Kopyalama: logo, marka adı, karakter, belirli görsel ya da metin alınmaz; yalnız renk paleti, yazı karakteri hissi, zemin deseni, altyazı biçimi, sahne geçişi, tempo ve anlatım üslubu çıkarılır.
Jeton alanları (hepsi isteğe bağlı, uymayanı boş bırak):
- bg (zemin), fg (yazı), A (vurgu), onA (vurgu üstündeki yazı), panel, mute, sub: #rrggbb
- font, capFont: şu listeden en yakını: ${FONTS.join(', ')}
- fw: 400–900, fs: 0.8–1.2 (yazı büyüklüğü çarpanı), upper: büyük harf mi, rx: köşe yuvarlaklığı 0–1.5 (0 keskin)
- zemin: {"tip":"duz|izgara|nokta|gradyan|isik|cizgiler","renk2":"#rrggbb","op":0.02–0.3,"aralik":30–200}
- doku: "kagit|suluboya|pastel|gren|tebesir" ya da boş; dokuOp: 0.1–0.8
- post: "gren|vinyet|sicak|soguk|film" ya da boş (son video filtresi)
- glow: 0–8 (neon parlama), capMode: "neon" (gri kelimeler + vurgu kutusu) ya da boş (klasik kalın kontur), capFill, capStroke, capEmph: #rrggbb
- avMid: true ise konuşan avatar ekranın alt ortasında büyük
- gecis: "yumusak|kaydir|zoom|flas|glitch|karisik"
Çıktın YALNIZCA şu JSON:
{"ozet":"bu videonun tarzının 2–3 cümlelik Türkçe tarifi","tarz":{…jetonlar…},"gecis":"…","ilerleme":true|false,
 "uslup":"anlatım üslubu talimatı (Türkçe, 4–8 madde, senaristin uygulayacağı biçimde: açılış kancası tipi, cümle uzunluğu, hitap, tempo, mizah, yapı, kapanış)",
 "tempo":"yavaş|orta|hızlı","sahne_sn":ortalama sahne süresi (sayı)}`;

function ornekUser(info, dokum) {
  return `Video: ${info.sec ? info.sec.toFixed(0) + ' sn' : 'süre bilinmiyor'}, ${info.w}×${info.h}. Kareler ızgarada soldan sağa, yukarıdan aşağı zaman sırasıyla.${dokum ? `\nKonuşma dökümü (ilk kısım):\n${dokum}` : '\nKonuşma dökümü yok.'}`;
}
const HEX = v => /^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v) : undefined;
function ornekNormalize(j) {
  const t = j.tarz || {}, z = t.zemin || {};
  const tarz = {};
  for (const k of ['bg', 'fg', 'A', 'onA', 'panel', 'mute', 'sub', 'capFill', 'capStroke', 'capEmph']) if (HEX(t[k])) tarz[k] = t[k];
  if (FONTS.includes(t.font)) tarz.font = t.font; if (FONTS.includes(t.capFont)) tarz.capFont = t.capFont;
  if (+t.fw) tarz.fw = Math.round(+t.fw / 100) * 100; if (+t.fs) tarz.fs = Math.max(0.8, Math.min(1.2, +t.fs)); if (t.upper === false) tarz.upper = false; if (t.rx != null && isFinite(+t.rx)) tarz.rx = Math.max(0, Math.min(1.5, +t.rx));
  if (['duz', 'izgara', 'nokta', 'gradyan', 'isik', 'cizgiler'].includes(z.tip)) tarz.zemin = { tip: z.tip, ...(HEX(z.renk2) ? { renk2: z.renk2 } : {}), op: Math.max(0.02, Math.min(0.3, +z.op || 0.08)), aralik: Math.max(30, Math.min(200, +z.aralik || 90)) };
  if (['kagit', 'suluboya', 'pastel', 'gren', 'tebesir'].includes(t.doku)) { tarz.doku = t.doku; tarz.dokuOp = Math.max(0.1, Math.min(0.8, +t.dokuOp || 0.35)); }
  if (['gren', 'vinyet', 'sicak', 'soguk', 'film'].includes(t.post)) tarz.post = t.post;
  if (+t.glow > 0) tarz.glow = Math.min(8, +t.glow); if (t.capMode === 'neon') tarz.capMode = 'neon'; if (t.avMid) tarz.avMid = true;
  const gecis = ['yumusak', 'kaydir', 'zoom', 'flas', 'glitch', 'karisik'].includes(j.gecis || t.gecis) ? (j.gecis || t.gecis) : null;
  return { ozet: str(j.ozet, 500), tarz, gecis, ilerleme: !!j.ilerleme, uslup: String(j.uslup || '').trim().slice(0, 1500), tempo: ['yavaş', 'orta', 'hızlı'].includes(j.tempo) ? j.tempo : null, sahne_sn: +j.sahne_sn || null };
}
module.exports = { ORNEK_SYSTEM, ornekUser, ornekNormalize, FONTS };
