// Kullanıcının yüklediği kaynaklar (MEB modülü, ders kitabı, katalog...) için istem yardımcıları.
// Kaynak: { name, pages: [sayfa metni, ...] } — sayfa numarası 1'den başlar.
const MAX_TOTAL = 150000;   // içerik istemine girecek en fazla karakter
const MAX_SCENE = 6000;     // sahne başına ilgili sayfa metni

const clean = s => String(s || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

function sourcesBlock(sources) {
  if (!sources || !sources.length) return '';
  const total = sources.reduce((n, s) => n + s.pages.reduce((m, p) => m + p.length, 0), 0) || 1;
  const cut = total > MAX_TOTAL;
  let out = '';
  for (const s of sources) {
    const size = s.pages.reduce((m, p) => m + p.length, 0);
    let budget = cut ? Math.floor(MAX_TOTAL * size / total) : Infinity;
    out += `\n### KAYNAK: ${s.name}\n`;
    for (let i = 0; i < s.pages.length && budget > 0; i++) {
      const t = clean(s.pages[i]); if (!t) continue;
      const part = t.slice(0, budget); budget -= part.length;
      out += `[${s.name} | s.${i + 1}]\n${part}\n`;
    }
    if (budget <= 0) out += `[… ${s.name} kaynağının devamı uzunluk sınırı nedeniyle kısaltıldı]\n`;
  }
  return out;
}

// Sahnenin src alanındaki sayfaların metni (yoksa boş)
function pagesFor(sources, src) {
  if (!sources || !sources.length || !Array.isArray(src) || !src.length) return '';
  let out = '';
  for (const r of src) {
    const s = sources.find(x => x.name === r.doc) || sources.find(x => x.name && r.doc && x.name.toLowerCase().includes(String(r.doc).toLowerCase()));
    const p = parseInt(r.p, 10);
    if (!s || !p || !s.pages[p - 1]) continue;
    out += `[${s.name} | s.${p}]\n${clean(s.pages[p - 1])}\n`;
    if (out.length > MAX_SCENE) break;
  }
  return out.slice(0, MAX_SCENE);
}

// Tarayıcıdan gelen kaynak listesini doğrular ve sınırlar (en fazla 10 dosya, toplam 600 bin karakter saklanır)
function cleanSources(list) {
  const out = []; let total = 0;
  for (const s of (Array.isArray(list) ? list : []).slice(0, 10)) {
    const pages = (Array.isArray(s && s.pages) ? s.pages : []).slice(0, 800).map(p => clean(p).slice(0, 20000));
    let chars = pages.reduce((n, p) => n + p.length, 0); if (!chars) continue;
    while (total + chars > 600000 && pages.length > 1) { chars -= pages.pop().length; }
    if (total + chars > 600000) break;
    total += chars; out.push({ name: String((s && s.name) || 'kaynak').slice(0, 120), pages, chars });
  }
  return out;
}
// Senaryo istemlerine eklenen kaynak bölümü: bilgiler önce belgelerden alınır
function sourcesPrompt(sources, what = 'senaryo') {
  if (!sources || !sources.length) return '';
  return `\n\nKAYNAK BELGELER (kullanıcının yüklediği PDF / Word / PowerPoint / Excel dosyaları; "s.N" sayfa ya da slayt numarasıdır):
- ${what[0].toUpperCase() + what.slice(1)}daki bilgileri, terimleri, sayıları, değerleri ve sıralamayı ÖNCELİKLE bu belgelerden al; belgeyle çelişen bilgi yazma.
- Belgede olmayan bir bilgiyi eklemen gerekirse genel ve doğru olduğundan emin olduğun bilgiyi yaz; belgeyle çelişebilecek ya da güncel olması gereken noktaları "check" listesine ekle.
- Kullandığın belgeleri "sources" listesine {"title":"Belge adı, s.N","url":""} olarak yaz.
- Belgeyi kelimesi kelimesine okuma; konuşma diline çevir, anlaşılır örneklerle anlat.
` + sourcesBlock(sources);
}

module.exports = { sourcesBlock, pagesFor, cleanSources, sourcesPrompt };
