// Podcast: ElevenLabs karakter zamanlarından konuşma ve kelime zamanları (videonun sesi takip etmesi için).
// Ses okunuşa çevrilmiş metni okur (17 → "on yedi"); altyazıda özgün kelime görünür. tr-sayi.speakable'ın
// kelime haritası her özgün kelimenin okunan metindeki aralığını verir; zamanlar o aralıktaki harflerden alınır.
const TR = require('./tr-sayi');
const TAGW = w => /^\[|\]$/.test(w);
const norm = c => c.toLocaleLowerCase('tr');

// display: satırın özgün metni (etiketsiz/etiketli), lex: sözlük, spokenFn: aynı satırın ElevenLabs'e giden metnini üreten işlev
// chars/st/en: hizalama dizileri. Dönen: her satır için { t0, t1, w: [[kelime, t0, t1], …], ok } (hizalamanın kendi zamanında)
function alignLines(lines, chars, st, en) {
  let ptr = 0; const out = [];
  for (const L of lines) {
    const sp = L.spoken, map = L.map; const tS = new Array(sp.length).fill(NaN), tE = new Array(sp.length).fill(NaN);
    let hit = 0, need = 0;
    for (let k = 0; k < sp.length; k++) {
      const ch = sp[k]; if (/\s/.test(ch)) continue; need++;
      for (let j = ptr; j < Math.min(chars.length, ptr + 40); j++) if (norm(chars[j]) === norm(ch)) { tS[k] = st[j]; tE[k] = en[j]; ptr = j + 1; hit++; break; }
    }
    const words = map.filter(m => m.len > 0 && !TAGW(m.word)).map(m => {
      let a = NaN, b = NaN;
      for (let k = m.start; k < m.start + m.len; k++) { if (isNaN(a) && !isNaN(tS[k])) a = tS[k]; if (!isNaN(tE[k])) b = tE[k]; }
      return [m.word, a, b];
    });
    out.push({ words, ok: need ? hit / need : 0 });
  }
  return out;
}
// Eksik kelime zamanlarını komşulardan doldurur; tamamen eksikse satır süresine harf sayısıyla dağıtır
function fillWords(words, t0, t1) {
  const n = words.length; if (!n) return [];
  const known = words.map(w => !isNaN(w[1]) && !isNaN(w[2]));
  if (!known.some(Boolean)) {
    const tot = words.reduce((a, w) => a + w[0].length + 1, 0); let t = t0;
    return words.map(w => { const d = (t1 - t0) * (w[0].length + 1) / tot; const r = [w[0], t, t + d]; t += d; return r; });
  }
  const res = words.map(w => [w[0], w[1], w[2]]);
  for (let i = 0; i < n; i++) if (!known[i]) {
    let a = i - 1; while (a >= 0 && !known[a]) a--;
    let b = i + 1; while (b < n && !known[b]) b++;
    const ta = a >= 0 ? res[a][2] : (b < n ? Math.max(t0, res[b][1] - 0.3 * (b - i)) : t0);
    const tb = b < n ? res[b][1] : (a >= 0 ? res[a][2] + 0.3 * (i - a) : t1);
    const span = b - a - 1, k = i - a - 1, d = (tb - ta) / Math.max(1, span);
    res[i][1] = ta + d * k; res[i][2] = ta + d * (k + 1);
  }
  for (let i = 0; i < n; i++) if (res[i][2] < res[i][1]) res[i][2] = res[i][1];
  return res;
}
// Satır bilgisi: özgün metinden (etiketler çıkarılmış) okunuş + kelime haritası; ElevenLabs'e giden metin bununla aynı olmalı
function prep(text, lex, keepTags, lang) {
  const src = keepTags ? text : text.replace(/\[[^\]\n]{1,40}\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (lang && lang !== 'tr') {   // Türkçe dışı: metin olduğu gibi okunur (sayı okunuşunu ElevenLabs yapar); kelime yerleri boşluktan
    const map = []; let pos = 0; for (const w of src.split(/\s+/).filter(Boolean)) { const i = src.indexOf(w, pos); map.push({ start: i, len: w.length, word: w }); pos = i + w.length; }
    return { spoken: src, map };
  }
  const r = TR.speakable(src, lex);
  return { spoken: r.text, map: r.map };
}
// Bir ses parçasının (tek satır ya da diyalog parçası) satır zamanları; offset: parçanın son sesteki başlangıcı
function place(results, durFallback, offset) {
  return results.map(r => {
    const ts = r.words.filter(w => !isNaN(w[1])).map(w => w[1]), te = r.words.filter(w => !isNaN(w[2])).map(w => w[2]);
    const t0 = ts.length ? Math.min(...ts) : (r.t0 != null ? r.t0 : 0), t1 = te.length ? Math.max(...te) : (r.t1 != null ? r.t1 : durFallback);
    const w = fillWords(r.words, t0, Math.max(t1, t0 + 0.2)).map(x => [x[0], +(x[1] + offset).toFixed(3), +(x[2] + offset).toFixed(3)]);
    return { t0: +(t0 + offset).toFixed(3), t1: +(Math.max(t1, t0 + 0.2) + offset).toFixed(3), w };
  });
}
module.exports = { alignLines, fillWords, prep, place };
