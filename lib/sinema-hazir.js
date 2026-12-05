// Hazır senaryo: kullanıcının yapıştırdığı plan listesini sahne kayıtlarına çevirir (Claude yazmaz).
// Her dolu satır bir plandır; alanlar "|" ile ayrılır, sıra serbesttir:
//   5 sn | Toulon, şafak; filo | Anlatım: 1798. Avrupa'nın en tehlikeli generali... | Ses: waves, seagulls
//   4 sn | KART | Yazı: SULTAN VE PAŞA // Prolog: Doğu Ordusu | Ses: single war drum hit
//   2 sn | DURAĞAN | Selim'in yüzü | Anlatım: Bir sur.
// "Müzik: ..." satırı müzik tarifidir; "#" ile başlayan satırlar not olarak atlanır.
// Ekran yazısında "//" yeni satır demektir.

const DUR = /^(\d+(?:[.,]\d+)?)\s*(sn|s|sa?n?iye|saniye)?\.?$/i;
const PREFIX = [
  [/^(anlat[ıi]m|anlat[ıi]c[ıi]|s[öo]z|seslendirme|narration)\s*:/i, 'narration'],
  [/^(ses(\s*efekti)?|efekt|sfx)\s*:/i, 'sfx_en'],
  [/^(yaz[ıi]|ekran(\s*yaz[ıi]s[ıi])?|ba[şs]l[ıi]k|overlay)\s*:/i, 'overlay'],
  [/^(damga|zaman|tarih|yer)\s*:/i, 'stamp'],
  [/^(g[öo]r[üu]nt[üu]|ne\s*g[öo]r[üu]n[üu]r|ne\s*oluyor|sahne)\s*:/i, 'what'],
];

function parseReady(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map(x => x.trim()).filter(Boolean);
  let music = '';
  const scenes = [];
  for (const raw of lines) {
    if (raw.startsWith('#')) continue;
    const m = raw.match(/^m[üu]zik\s*:\s*(.+)$/i);
    if (m) { music = m[1].trim().slice(0, 600); continue; }
    // Satır başındaki "Plan 3:" / "3." / "3)" gibi numaraları at
    const line = raw.replace(/^(plan\s*)?\d+[a-z]?\s*[:.)-]\s+/i, '');
    const s = { what: '', sec: 5, card: false, still: false, narration: '', sfx_en: '', overlay: '', stamp: '' };
    const what = [];
    for (const part of line.split('|').map(x => x.trim()).filter(Boolean)) {
      const d = part.match(DUR);
      if (d) { s.sec = +d[1].replace(',', '.'); continue; }
      if (/^(siyah\s*)?kart$/i.test(part)) { s.card = true; continue; }
      if (/^(dura[ğg]an(\s*kare)?|still)$/i.test(part)) { s.still = true; continue; }
      const p = PREFIX.find(([re]) => re.test(part));
      if (p) {
        const v = part.replace(p[0], '').trim();
        if (p[1] === 'what') what.push(v); else s[p[1]] = v;
        continue;
      }
      what.push(part);
    }
    s.what = what.join(' · ').slice(0, 300);
    s.narration = s.narration.replace(/^["“”']+|["“”']+$/g, '').slice(0, 1200);
    s.sfx_en = s.sfx_en.slice(0, 300);
    s.overlay = s.overlay.split(/\s*\/\/\s*/).join('\n').slice(0, 300);
    s.stamp = s.stamp.split(/\s*\/\/\s*/).join('\n').slice(0, 120);
    s.sec = Math.max(1.5, Math.min(30, s.sec || 5));
    if (!s.what && !s.narration && !s.overlay && !s.card) continue;
    scenes.push(s);
  }
  if (!scenes.length) throw new Error('Hazır senaryoda hiç plan bulunamadı. Her satıra bir plan yazın, alanları "|" ile ayırın.');
  if (scenes.length > 60) throw new Error('En fazla 60 plan olabilir');
  return {
    music,
    scenes: scenes.map((s, i) => ({ n: i + 1, beat: '', what: s.what || (s.card ? 'Siyah kart' : ''), shot: '', image_en: '', motion_en: '', chars: [], sec: s.sec, card: s.card, still: s.still, place: '', narration: s.narration, speaker: 'anlatici', sfx_en: s.sfx_en, overlay: s.overlay, stamp: s.stamp })),
  };
}

module.exports = { parseReady };
