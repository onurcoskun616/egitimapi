// "🎣 Açılış (ilk 3 saniye)" kartı — Podcast, Kukla hikâye ve Shorts ortak.
// Sunucu view'ı { score:{puan,seviye,neden[]}, audit:{ve_sonra[],yz[],ve_sonra_n}, alts:[{t,kalip,puan,neden,score}] } verir.
(function (root) {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const KAL = { merak: 'Merak boşluğu', ters_kose: 'Ters köşe', rakam: 'Şok rakam', soru: 'Doğrudan soru', tehlike: 'Uyarı / tehlike', hikaye: 'Olayın ortasından', itiraf: 'İtiraf', sir: 'Sır', karsilastirma: 'Karşılaştırma', liste: 'Sayılı vaat', sonuc: 'Sonuçtan başlama' };
  const COL = { 'Güçlü': '#2e9e5b', 'Orta': '#d39b22', 'Zayıf': '#c0392b' };
  const badge = s => `<span style="display:inline-block;padding:2px 9px;border-radius:999px;font-weight:700;font-size:12px;color:#fff;background:${COL[s.seviye] || '#777'}">${esc(s.seviye)} · ${s.puan}</span>`;
  // opts: { first: 'ilk cümle', canUse: bool, canBoost: bool, where: 'ilk konuşma' | 'ilk sahne', note: '' }
  function card(h, opts = {}) {
    if (!h || !h.score) return '';
    const a = h.audit || { ve_sonra: [], yz: [] }, alts = (h.alts || []).filter(x => x.t && x.t.trim() !== String(opts.first || '').trim());
    const sorun = [];
    if (a.ve_sonra_n) sorun.push(`<li><b>"ve sonra" zinciri:</b> ${a.ve_sonra.map(x => `${opts.unit || 'satır'} ${x.i + 1} ("${esc(x.w)}")`).join(', ')} — "ama / bu yüzden" bağlantısına çevrilmeli</li>`);
    if (a.yz.length) sorun.push(`<li><b>Kalıp / yapay zekâ izi:</b> ${a.yz.map(x => `${opts.unit || 'satır'} ${x.i + 1}: "${esc(x.w)}"`).join(', ')}</li>`);
    return `<details class="card hookcard" style="margin-bottom:14px" ${h.score.seviye !== 'Güçlü' || sorun.length ? 'open' : ''}>
      <summary style="cursor:pointer"><b>🎣 Açılış (ilk 3 saniye)</b> ${badge(h.score)} ${sorun.length ? `<span class="small" style="color:#c0392b">· ${sorun.length} yapı uyarısı</span>` : '<span class="small mute">· hikâye yapısı temiz</span>'}</summary>
      <p class="small" style="margin:10px 0 4px">${esc(opts.where || 'İlk cümle')}: <i>"${esc(opts.first || '')}"</i></p>
      ${h.score.neden.length ? `<p class="small mute" style="margin:0 0 8px">${h.score.neden.map(esc).join(' · ')}</p>` : ''}
      ${alts.length ? `<p class="small" style="margin:10px 0 4px"><b>Claude'un diğer açılış önerileri</b></p>
        <div class="hookalts">${alts.map(x => { const k = (h.alts || []).indexOf(x); return `<div style="display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-top:1px solid rgba(128,128,128,.2)">
          <div style="flex:1"><div>"${esc(x.t)}"</div><div class="small mute">${esc(KAL[x.kalip] || x.kalip || '')}${x.neden ? ' — ' + esc(x.neden) : ''}${x.puan ? ` · Claude'un puanı: ${x.puan}` : ''}</div></div>
          <div style="white-space:nowrap;text-align:right">${badge(x.score)}${opts.canUse ? `<br><button class="small" data-hook="${k}" style="margin-top:4px">Bunu kullan</button>` : ''}</div></div>`; }).join('')}</div>` : ''}
      ${sorun.length ? `<p class="small" style="margin:12px 0 4px"><b>Hikâye denetimi</b></p><ul class="small" style="margin:0 0 0 18px;padding:0">${sorun.join('')}</ul>` : ''}
      ${opts.canBoost ? `<div class="row tight" style="margin-top:12px"><button class="small gold" id="hookBoost">💪 Claude açılışı güçlendirsin${sorun.length ? ' ve yapıyı düzeltsin' : ''}</button></div>` : ''}
      ${opts.note ? `<p class="help" style="margin:8px 0 0">${opts.note}</p>` : ''}
      <p class="help" style="margin:8px 0 0">Renkli puan kural tabanlıdır (kısalık, merak, sayı, ters köşe, doğrudan hitap, zayıf giriş); kesin hüküm değil, yön gösterir. İlk cümle en fazla 14 kelime olmalı ve sözünü metin içinde tutmalı.</p>
    </details>`;
  }
  function bind(rootEl, { onUse, onBoost }) {
    const el = rootEl.querySelector('.hookcard'); if (!el) return;
    el.querySelectorAll('[data-hook]').forEach(b => b.onclick = () => onUse && onUse(+b.dataset.hook, b));
    const bb = el.querySelector('#hookBoost'); if (bb && onBoost) bb.onclick = () => onBoost(bb);
  }
  root.HookUI = { card, bind };
})(typeof window !== 'undefined' ? window : this);
