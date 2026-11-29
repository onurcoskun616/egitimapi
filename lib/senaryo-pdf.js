// Araştırma bölümünün senaryosunu yazdırılabilir tek sayfa HTML olarak verir; tarayıcıda "PDF olarak kaydet" ile PDF'e dönüşür.
// Sunucuya bağımlılık eklemeden (Chrome/Android/iOS'un kendi PDF yazdırıcısıyla) Türkçe karakterler sorunsuz çıkar.
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = t => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
const MODE = { tanik: 'tanık (-dı)', duyum: 'duyum (-mış)', kurgu: 'kurgu', sozsuz: 'sözsüz' };
const CERT = { kesin: 'kesin', rivayet: 'rivayet', tartismali: 'tartışmalı' };

function senaryoHtml(r, cards) {
  const s = r.script || {};
  const byId = Object.fromEntries((cards || []).map(c => [c.id, c]));
  const total = (s.acts || []).reduce((a, x) => a + x.scenes.reduce((b, y) => b + (+y.sec || 0), 0), 0);
  let t = 0;
  const acts = (s.acts || []).map((a, ai) => {
    const start = t;
    const scenes = a.scenes.map(x => {
      const from = t; t += +x.sec || 0;
      const chips = (x.cards || []).map(id => { const c = byId[id]; return `<span class="chip ${c ? 'c-' + c.certainty : ''}">${esc(id)}${c ? ' · ' + esc(CERT[c.certainty] || c.certainty) : ''}</span>`; }).join(' ');
      return `<div class="scene">
        <div class="sh"><b>Sahne ${esc(x.n)}</b> <span class="mute">${mmss(from)}–${mmss(t)} · ${esc(x.sec)} sn${x.place ? ' · ' + esc(x.place) : ''}${x.mode ? ' · ' + esc(MODE[x.mode] || x.mode) : ''}</span> ${chips}</div>
        ${x.card_overlay ? `<div class="overlay">${esc(x.card_overlay).replace(/\\n|\n/g, ' · ')}</div>` : ''}
        ${x.what ? `<p class="what">${esc(x.what)}</p>` : ''}
        ${x.narration ? `<blockquote><span class="lbl">Anlatıcı</span>${esc(x.narration)}</blockquote>` : ''}
        ${(x.dialogue || []).map(d => `<p class="dlg"><b>${esc(d.who)}:</b> ${esc(d.line)}${d.note ? ` <span class="mute">(${esc(d.note)})</span>` : ''}</p>`).join('')}
        ${x.visual ? `<p class="vis"><span class="lbl">Görüntü</span>${esc(x.visual)}</p>` : ''}
        ${(x.who || []).length ? `<p class="mute small">Ekranda: ${(x.who || []).map(esc).join(', ')}</p>` : ''}
      </div>`;
    }).join('');
    return `<section class="act"><h2>${ai + 1}. Perde — ${esc(a.name)} <span class="mute">(${mmss(start)}–${mmss(t)})</span></h2>${scenes}</section>`;
  }).join('');
  const castRows = (s.cast || []).map(c => `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.role)}</td><td>${esc(c.voice || '')}</td><td>${c.on_screen === false ? 'hayır' : 'evet'}</td></tr>`).join('');
  const cardRows = (cards || []).map(c => `<div class="card"><b>${esc(c.id)}</b> · ${esc(c.date_text || c.date || '')} · ${esc(c.place || '')} <span class="chip c-${esc(c.certainty)}">${esc(CERT[c.certainty] || c.certainty || '')}</span>${c.kind === 'baglam' ? ' <span class="chip">bağlam</span>' : ''}
    <div><b>${esc(c.title)}</b></div><div>${esc(c.summary)}</div>${c.conflict ? `<div class="mute">Çelişki: ${esc(c.conflict)}</div>` : ''}
    ${(c.sources || []).length ? `<ul class="src">${c.sources.map(x => `<li>${esc(x.author ? x.author + ', ' : '')}${esc(x.title || '')}${x.kind ? ` <i>(${esc(x.kind)})</i>` : ''}${x.url ? `<br><span class="url">${esc(x.url)}</span>` : ''}</li>`).join('')}</ul>` : ''}</div>`).join('');
  const rv = r.review || {}, co = r.continuity || {};
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(s.title || r.title)} — senaryo</title>
<style>
  @page { size: A4; margin: 16mm 15mm; }
  body { font: 11.5pt/1.5 Georgia, 'Times New Roman', serif; color: #1a1a1a; max-width: 780px; margin: 0 auto; padding: 16px; background: #fff; }
  h1 { font-size: 22pt; margin: 0 0 4px; } h2 { font-size: 14pt; margin: 26px 0 8px; border-bottom: 2px solid #b8862f; padding-bottom: 4px; break-after: avoid; }
  h3 { font-size: 12pt; margin: 18px 0 6px; }
  .mute { color: #666; font-weight: normal; } .small { font-size: 9.5pt; }
  .meta { color: #444; margin: 2px 0; }
  .scene { margin: 12px 0; padding: 8px 0 8px 12px; border-left: 3px solid #ddd; break-inside: avoid; }
  .sh { font-size: 10.5pt; }
  .chip { display: inline-block; font: 8.5pt/1.4 Arial, sans-serif; padding: 0 6px; border-radius: 8px; background: #eee; margin-left: 2px; }
  .c-kesin { background: #dcefdc; } .c-rivayet { background: #f6ead0; } .c-tartismali { background: #f6d8d8; }
  .overlay { font: bold 9.5pt Arial, sans-serif; letter-spacing: .05em; color: #8a6418; margin: 4px 0; }
  .what { margin: 4px 0; }
  blockquote { margin: 6px 0; padding: 6px 10px; background: #f7f4ee; border-radius: 4px; }
  .lbl { font: bold 8pt Arial, sans-serif; text-transform: uppercase; color: #8a6418; margin-right: 6px; letter-spacing: .04em; }
  .dlg { margin: 3px 0 3px 10px; } .vis { font-size: 9.5pt; color: #555; font-style: italic; margin: 4px 0; }
  table { border-collapse: collapse; width: 100%; font-size: 10pt; } td, th { border-bottom: 1px solid #ddd; padding: 4px 6px; text-align: left; vertical-align: top; }
  .card { margin: 8px 0; padding: 6px 8px; border: 1px solid #e3e3e3; border-radius: 4px; font-size: 10pt; break-inside: avoid; }
  .src { margin: 4px 0 0 16px; padding: 0; font-size: 9pt; } .url { color: #666; word-break: break-all; }
  .bar { position: sticky; top: 0; background: #1a1a1a; color: #fff; padding: 10px 12px; margin: -16px -16px 16px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; font: 14px Arial, sans-serif; }
  .bar button { font: bold 15px Arial, sans-serif; padding: 10px 16px; border: 0; border-radius: 8px; background: #e0a84f; color: #1a1a1a; }
  @media print { .bar { display: none; } body { padding: 0; } }
</style></head><body>
<div class="bar"><button onclick="window.print()">📄 PDF olarak kaydet</button><span>Yazdır ekranında hedef olarak <b>“PDF olarak kaydet”</b>i seçin.</span></div>
<div class="mute small">Sultan ve Paşa · ${esc(r.title)} · ${esc(r.period)}</div>
<h1>${esc(s.title || r.title)}</h1>
${s.title_en ? `<div class="meta"><i>${esc(s.title_en)}</i></div>` : ''}
<div class="meta">Süre: yaklaşık ${Math.round(total / 60)} dk · ${(s.acts || []).length} perde · ${(s.acts || []).reduce((a, x) => a + x.scenes.length, 0)} sahne${s.narrator ? ' · Anlatıcı: ' + esc(s.narrator) : ''}</div>
${s.logline ? `<p><b>Özet:</b> ${esc(s.logline)}</p>` : ''}
${s.cold_open ? `<h3>Soğuk açılış</h3><p>${esc(s.cold_open)}</p>` : ''}
${castRows ? `<h3>Kadro</h3><table><tr><th>Ad</th><th>Rol</th><th>Ses</th><th>Ekranda</th></tr>${castRows}</table>` : ''}
${acts}
${(s.fiction || []).length ? `<h2>Kurgusal unsurlar</h2><ul>${s.fiction.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
${s.closing_note ? `<h2>Kapanış notu</h2><p>${esc(s.closing_note)}</p>` : ''}
${(s.open_questions || []).length ? `<h2>Açık sorular</h2><ul>${s.open_questions.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
${rv.verdict || co.summary ? `<h2>Kontrol</h2>${rv.verdict ? `<p><b>Tarih editörü:</b> ${esc(rv.verdict)} · ${(rv.issues || []).length} sorun. ${esc(rv.summary || '')}</p>` : ''}${co.summary ? `<p><b>Süreklilik:</b> ${(co.issues || []).length} sorun. ${esc(co.summary)}</p>` : ''}` : ''}
${cardRows ? `<h2>Ek: Olay kartları ve kaynaklar</h2>${cardRows}` : ''}
<p class="mute small" style="margin-top:30px">Oluşturulma: ${esc(new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }))}</p>
</body></html>`;
}

module.exports = { senaryoHtml };
