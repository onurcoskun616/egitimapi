// Sinema → Araştırma arayüzü: kaynak ajanları → olay kartları → bölüm senaryosu → tarih kontrolü → film projeleri.
// sinema.js'teki yardımcıları ($, api, esc, toast, route…) kullanır; sinema.js'ten önce yüklenir.

const RSTAGE_TR = { research: 'Kaynak araştırması', cards: 'Olay kartları', script: 'Bölüm senaryosu', check: 'Tarih kontrolü', done: 'Tamamlandı' };
const CERT_TR = { kesin: 'Kesin', rivayet: 'Rivayet', tartismali: 'Tartışmalı' };
const CSTAT_TR = { bekliyor: 'Bekliyor', onaylandi: 'Onaylandı', cikarildi: 'Çıkarıldı' };
const MODE_TR = { tanik: 'tanık (-dı)', duyum: 'duyum (-mış)', kurgu: 'kurgu', sozsuz: 'sözsüz' };
const PROBLEM_TR = { kartsiz: 'Kartsız iddia', kip: 'Kip hatası', sayi: 'Sayı', tarih: 'Tarih', kronoloji: 'Kronoloji', kurgu: 'Kurgu beyanı', donem: 'Dönem hatası', denge: 'Denge', baglam: 'Bağlam abartısı', akis: 'Akış' };
let R = null, rpoll = null;

function rbadge(r) {
  if (r.stage === 'done') return '<span class="badge done">Tamamlandı</span>';
  if (r.status === 'working') return `<span class="badge working">${RSTAGE_TR[r.stage]} · çalışıyor</span>`;
  if (r.status === 'error') return `<span class="badge error">${RSTAGE_TR[r.stage]} · hata</span>`;
  return `<span class="badge">${RSTAGE_TR[r.stage]} · onay bekliyor</span>`;
}
const certBadge = c => `<span class="badge cert-${esc(c)}">${esc(CERT_TR[c] || c)}</span>`;
const srcLinks = list => (list || []).map(s => `<li>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || s.url)}</a>` : esc(s.title || '')}${s.author ? ' — ' + esc(s.author) : ''}${s.ref ? ` <span class="dim">(${esc(s.ref)})</span>` : ''}${s.kind ? ` <span class="dim">· ${esc(s.kind)}</span>` : ''}${s.agent ? ` <span class="dim">· ${esc((R && R.agent_names[s.agent]) || s.agent)}</span>` : ''}</li>`).join('');
const nums = list => (list || []).map(n => `${esc(n.what)}: ${n.low === n.high || !n.high ? esc(n.low) : esc(n.low) + '–' + esc(n.high)} ${esc(n.unit || '')}${n.note ? ` <span class="dim">(${esc(n.note)})</span>` : ''}`).join(' · ');

async function researchList() {
  clearTimeout(rpoll);
  app.innerHTML = '<div class="spin"></div>';
  const list = await api('/arastirma');
  app.innerHTML = `<div class="row" style="margin-bottom:18px"><div><h1>Araştırma dosyaları</h1><p class="mute">Her dosya bir bölüm: dört kaynak ajanı ayrı ayrı araştırır, hakem olay kartlarını çıkarır, senarist bölümü yazar, tarih editörü kontrol eder.</p></div><div style="flex:0"><a class="btn gold" href="#/arastirma/yeni">+ Yeni dosya</a></div></div>
  ${list.length ? `<div class="stack">${list.map(r => `<a class="card" href="#/a/${r.id}" style="display:block"><div class="row"><div><h3 style="margin:0">${esc(r.title)}</h3><div class="mute small">${esc(r.period)}</div></div><div style="flex:0 0 auto">${rbadge(r)}</div></div></a>`).join('')}</div>`
    : `<div class="card empty"><h2>Henüz araştırma dosyası yok</h2><p class="mute">Bir bölümün dönemini ve başlangıç olay listesini girin; ajanlar kaynaklara dayalı araştırmaya başlasın.</p><a class="btn gold" href="#/arastirma/yeni">İlk dosyayı aç</a></div>`}`;
}

async function researchNew() {
  clearTimeout(rpoll);
  const agents = await api('/arastirma-ajanlar');
  app.innerHTML = `<h1>Yeni araştırma dosyası</h1><p class="mute">Ajanlar GitHub Actions'ta Claude aboneliğinizle, web araması açık çalışır. Dört ajan paralel çalışır; adım 10–40 dakika sürebilir.</p>
  <form class="card stack" id="f" style="max-width:860px">
    <div class="row"><div style="flex:2"><label>Bölüm adı</label><input id="title" placeholder="P1 · Doğu Ordusu"></div><div><label>Dönem</label><input id="period" placeholder="Mayıs–Ağustos 1798"></div></div>
    <div><label>Kapsam</label><input id="scope" placeholder="Napolyon'un Toulon'dan çıkışından Nil Savaşı ve Mısır Enstitüsü'ne kadar; İstanbul'daki tepkiler dahil"></div>
    <div><label>Başlangıç olay listesi (yapı kitabından yapıştırın; her satır bir olay)</label><textarea id="seed" rows="8" placeholder="19 Mayıs 1798 · Toulon · Doğu Ordusu yola çıkar&#10;10–12 Haziran · Malta · Şövalyeler teslim olur&#10;…"></textarea><div class="help">Ajanlar listedeki her olayı arar, bulamadıklarını bildirir, listede olmayan önemli olayları ekler.</div></div>
    <div class="row"><div><label>Anlatıcı</label><input id="narrator" value="Cebertî"></div><div><label>Hedef süre (dakika)</label><input id="duration" type="number" min="5" max="60" value="25"></div></div>
    <div><label>Kaynak ajanları</label>${agents.map(a => `<label class="switch" style="align-items:flex-start"><input type="checkbox" data-agent="${esc(a.k)}" checked> <span><b>${esc(a.name)}</b> <span class="dim small">— ${esc(a.lens)}</span><div class="help">${esc(a.scope)}</div></span></label>`).join('')}</div>
    <div><label>Ek notlar (isteğe bağlı)</label><textarea id="notes" rows="2" placeholder="Örnek: Mehmed Ali'nin Mısır'a ilk geliş yılını (1799 mu, 1801 mi) özellikle araştırın."></textarea></div>
    <div class="row tight"><button class="gold" id="go">Araştırmayı başlat →</button></div>
  </form>`;
  $('#f').onsubmit = async e => {
    e.preventDefault(); $('#go').disabled = true;
    try {
      const r = await api('/arastirma', { method: 'POST', body: { title: $('#title').value, period: $('#period').value, scope: $('#scope').value, seed: $('#seed').value, notes: $('#notes').value, narrator: $('#narrator').value, duration: +$('#duration').value, agents: [...document.querySelectorAll('[data-agent]')].filter(x => x.checked).map(x => x.dataset.agent) } });
      route('#/a/' + r.id);
    } catch (er) { toast(er.message, true); $('#go').disabled = false; }
  };
}

async function ract(body, okMsg) {
  try { await api(`/arastirma/${R.id}/action`, { method: 'POST', body }); if (okMsg) toast(okMsg); researchView(R.id, true); }
  catch (e) { toast(e.message, true); }
}
const rworking = () => R.status === 'working';

async function researchView(id, quiet) {
  clearTimeout(rpoll);
  if (!quiet) app.innerHTML = '<div class="spin"></div>';
  const keepScroll = window.scrollY;
  const focused = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && app.contains(document.activeElement);
  const r = await api('/arastirma/' + id);
  const changed = !R || R.id !== r.id || JSON.stringify(R) !== JSON.stringify(r);
  R = r;
  if (!quiet || (changed && !(focused && r.status !== 'working'))) {
    const cur = r.stages.findIndex(s => s.k === r.stage);
    app.innerHTML = `<div class="row"><div><a class="small" href="#/arastirma">← Araştırma dosyaları</a><h1 style="margin-top:6px">${esc(r.title)}</h1><div class="dim small">${esc(r.period)} · anlatıcı ${esc(r.narrator)} · ${esc(r.duration)} dk</div></div>
      <div style="flex:0 0 auto"><button class="small danger" id="rdel">Sil</button></div></div>
      <div class="steps">${r.stages.map((s, i) => `<div class="step ${i < cur ? 'done' : i === cur ? 'cur' : ''}" data-rgoto="${i < cur && r.status !== 'working' ? s.k : ''}"><b>${i + 1}</b>${esc(s.name)}</div>`).join('')}</div>
      ${rstatus(r)}<div id="rstage"></div>`;
    RVIEW[r.stage](r, $('#rstage'));
    $('#rdel').onclick = async () => { if (!confirm('Araştırma dosyası silinsin mi?')) return; await api('/arastirma/' + r.id, { method: 'DELETE' }); route('#/arastirma'); };
    document.querySelectorAll('[data-rgoto]').forEach(el => el.onclick = () => { const k = el.dataset.rgoto; if (k && confirm(`"${RSTAGE_TR[k]}" aşamasına dönülsün mü? Üretilenler korunur.`)) ract({ action: 'goto', stage: k }); });
    if (quiet) window.scrollTo(0, keepScroll);
  }
  if (r.status === 'working' || r.running) rpoll = setTimeout(() => location.hash === '#/a/' + id && researchView(id, true), 5000);
}
function rstatus(r) {
  if (r.status === 'working') return `<div class="status"><div class="spin"></div><div><b>${esc(RSTAGE_TR[r.stage])}</b> <span class="mute">${esc(r.progress && r.progress.text || '')}</span><div class="dim small">Sayfayı kapatabilirsiniz; iş GitHub Actions'ta sürer.</div></div></div>`;
  if (r.status === 'error') return `<div class="status error"><div><b>Hata:</b> ${esc(r.error)}<div style="margin-top:8px"><button class="small gold" onclick="ract({action:'retry'})">Tekrar dene</button></div></div></div>`;
  if (r.stage === 'done') return '';
  return `<div class="status review"><div>✋ <b>Onayınız bekleniyor.</b> <span class="mute">İnceleyin, gerekirse düzeltin, sonra bir sonraki adıma geçin.</span></div></div>`;
}
function rbar(extra, next) { return `<div class="bar">${extra || ''}${next ? `<button class="gold" id="rapprove" ${rworking() ? 'disabled' : ''}>${next}</button>` : ''}</div>`; }
function bindRApprove(before) { const b = $('#rapprove'); if (b) b.onclick = async () => { if (before && (await before()) === false) return; ract({ action: 'approve' }); }; }
function feedbackBox(ph, label) {
  return `<div class="card" style="margin-top:14px"><h3>${esc(label)}</h3><textarea id="rfb" rows="2" placeholder="${esc(ph)}"></textarea><div style="margin-top:8px"><button id="rregen" ${rworking() ? 'disabled' : ''}>Düzeltmeyle yeniden yaz</button></div></div>`;
}
function bindFeedback() { const b = $('#rregen'); if (b) b.onclick = () => { const fb = $('#rfb').value.trim(); if (!fb) return toast('Ne değişsin, yazın', true); ract({ action: 'regenerate', feedback: fb }, 'Claude yeniden yazıyor…'); }; }

function actProjects(r) {
  const acts = (r.script && r.script.acts) || [];
  if (!acts.length) return '';
  const made = r.projects || [];
  return `<div class="card" style="margin-top:14px"><h3>Film projelerine aktar</h3><p class="mute small">Her perde ayrı bir Sinema filmi olur. Filmin senaryo ve sahne planı yalnızca bu perdenin onaylı kartlarına ve sahnelerine dayanır; sonra karakter, kare, ses, video ve kurgu aşamaları her zamanki gibi ilerler.</p>
    <div class="stack">${acts.map((a, i) => { const sec = a.scenes.reduce((x, s) => x + (+s.sec || 0), 0); const done = made.filter(m => m.act === a.name); return `<div class="row tight"><div><b>${esc(a.name)}</b> <span class="dim small">${a.scenes.length} sahne · ≈ ${Math.round(sec / 60 * 10) / 10} dk</span>${done.map(m => ` · <a class="small" href="#/p/${esc(m.id)}">film</a>`).join('')}</div><button class="small" data-mkproj="${i}" ${rworking() ? 'disabled' : ''}>Film projesi oluştur</button></div><div class="dim small" data-kadro="${i}" style="margin-top:-6px"></div>`; }).join('')}</div>
    <div class="help">Kadro: Dizide birden çok sahnede görünen karakterler filme referans görseli açık gider. Bu diziden daha önce çizilmiş bir yüz varsa aynı görsel taşınır, böylece karakter bütün perdelerde aynı görünür. Bunun için perdeleri sırayla oluşturun ve bir sonrakini, öncekinin karakter görselleri onaylandıktan sonra açın.</div>
    <div class="help">Bir film en fazla 300 saniye; daha uzun perdeler senaryo aşamasında kısaltılır. Format 16:9, anlatımlı; filmin ayarlarını sonra değiştirebilirsiniz.</div></div>`;
}
function bindActProjects(r) {
  if (document.querySelector('[data-kadro]')) api(`/arastirma/${r.id}/kadro`).then(k => k.forEach((list, i) => { const el = document.querySelector(`[data-kadro="${i}"]`); if (el) el.innerHTML = list.length ? 'Kadro: ' + list.map(m => `${esc(m.name)} <span style="${m.carried ? 'color:var(--green)' : ''}">(${m.carried ? 'yüz taşınır' : 'yeni yüz'})</span>`).join(' · ') : ''; })).catch(() => {});
  document.querySelectorAll('[data-mkproj]').forEach(b => b.onclick = async () => {
    const act = r.script.acts[+b.dataset.mkproj];
    if (!confirm(`"${act.name}" perdesinden film projesi oluşturulsun mu? Claude senaryo aşamasını hemen başlatır.`)) return;
    try { const p = await api(`/arastirma/${r.id}/film`, { method: 'POST', body: { act: +b.dataset.mkproj, aspect: '16:9', narration: true } }); toast('Film projesi oluşturuldu'); route('#/p/' + p.id); }
    catch (e) { toast(e.message, true); }
  });
}

const LINK_TR = { dogrudan: 'doğrudan etki', dolayli: 'dolaylı etki', eszamanli: 'eş zamanlı' };

const RVIEW = {
  research(r, el) {
    const reports = r.reports || {};
    const keys = [...new Set([...(r.agents || []), ...Object.keys(reports)])];
    const extra = Object.keys(r.agent_names || {}).filter(k => !keys.includes(k));
    el.innerHTML = `<p class="mute">Her ajan yalnızca kendi kaynak çevresinden ve açıp okuduğu sayfalara dayanarak rapor verir. Hatalı ya da zayıf raporu tek başına yeniden çalıştırabilirsiniz.</p>
    <div class="stack">${keys.map(k => { const rep = reports[k] || {}; const d = rep.data || {}; return `<div class="card"><div class="row"><div><h2 style="margin:0">${esc(r.agent_names[k] || k)}</h2>
      <div class="small ${rep.status === 'error' ? 'err' : 'mute'}">${rep.status === 'done' ? (d.debates ? `${d.debates.length} tarihçi tartışması` : `${(d.events || []).length} olay`) : rep.status === 'working' ? 'Araştırıyor…' : rep.status === 'error' ? 'Hata: ' + esc(rep.error) : 'Henüz çalışmadı'}</div></div>
      <div style="flex:0 0 auto"><button class="small" data-agent="${esc(k)}" ${rworking() ? 'disabled' : ''}>Yeniden çalıştır</button></div></div>
      ${d.coverage ? `<div class="small" style="margin-top:8px"><b>Kapsam:</b> ${esc(d.coverage)}</div>` : ''}
      ${(d.not_found || []).length ? `<div class="warn" style="margin-top:8px"><b>Bulamadıkları:</b> ${d.not_found.map(esc).join(' · ')}</div>` : ''}
      ${d.notes ? `<div class="small mute" style="margin-top:6px"><b>Not:</b> ${esc(d.notes)}</div>` : ''}
      ${(d.debates || []).length ? `<details style="margin-top:8px"><summary>Tartışmalar (${d.debates.length})</summary><div class="stack" style="margin-top:8px">${d.debates.map(db => `<div class="small"><b>${esc(db.topic)}</b> <span class="dim">· ${esc(db.event || '')}</span>${(db.positions || []).map(p => `<div class="mute">— <b>${esc(p.who)}</b>${p.work ? ` (<i>${esc(p.work)}</i>${p.year ? ', ' + esc(p.year) : ''})` : ''}: ${esc(p.view)}${p.url ? ` <a href="${esc(p.url)}" target="_blank" rel="noopener">kaynak</a>` : ''}</div>`).join('')}${db.consensus ? `<div class="dim">Genel kabul: ${esc(db.consensus)}</div>` : ''}</div>`).join('')}</div></details>` : ''}
      ${(d.events || []).length ? `<details style="margin-top:8px"><summary>Olaylar (${d.events.length})</summary><div class="stack" style="margin-top:8px">${d.events.map(ev => `<div class="small"><b>${esc(ev.date)}${ev.date_end ? '–' + esc(ev.date_end) : ''} · ${esc(ev.place)} · ${esc(ev.title)}</b> <span class="dim">(${esc(ev.confidence || '')})</span><div class="mute">${esc(ev.account)}</div>${(ev.numbers || []).length ? `<div class="dim">${nums(ev.numbers)}</div>` : ''}<ul style="margin:4px 0 0;padding-left:18px">${srcLinks(ev.sources)}</ul></div>`).join('')}</div></details>` : ''}
    </div>`; }).join('')}</div>
    ${extra.length ? `<div class="card" style="margin-top:12px"><b>Bu dosyada çalışmamış ajanlar</b><div class="mute small">Ekleyip çalıştırabilirsiniz; diğer raporlar korunur. Sonra hakem kartları yeniden çıkarır, onayladığınız kartlar onaylı kalır.</div>${extra.map(k => `<div class="row" style="margin-top:8px"><div>${esc(r.agent_names[k])}</div><div style="flex:0 0 auto"><button class="small gold" data-agent="${esc(k)}" ${rworking() ? 'disabled' : ''}>Ekle ve çalıştır</button></div></div>`).join('')}</div>` : ''}
    ${rbar('', 'Hakeme gönder: olay kartlarını çıkar →')}`;
    el.querySelectorAll('[data-agent]').forEach(b => b.onclick = () => ract({ action: 'agent', agent: b.dataset.agent }, 'Ajan yeniden çalışıyor…'));
    bindRApprove(() => { const ok = keys.filter(k => reports[k] && reports[k].data).length; if (!ok) { toast('Hiçbir ajanın raporu yok', true); return false; } return ok === keys.length || confirm(`${keys.length} ajandan yalnızca ${ok} tanesinin raporu var. Yine de hakeme gönderilsin mi?`); });
  },

  cards(r, el) {
    const cards = r.cards || [];
    if (!cards.length) { el.innerHTML = rworking() ? '<div class="card mute">Hakem raporları karşılaştırıp olay kartlarını hazırlıyor…</div>' : ''; return; }
    const count = s => cards.filter(c => (c.status || 'bekliyor') === s).length;
    el.innerHTML = `${r.summary ? `<div class="card"><b>Hakem özeti:</b> <span class="mute">${esc(r.summary)}</span></div>` : ''}
    ${(r.gaps || []).length ? `<div class="warn" style="margin-top:10px"><b>Hiçbir ajanın bulamadığı olaylar:</b> ${r.gaps.map(esc).join(' · ')}</div>` : ''}
    ${cards.some(c => c.kind === 'baglam') ? `<div class="card" style="margin-top:10px"><b>Bağlam kartları (${cards.filter(c => c.kind === 'baglam').length}):</b> <span class="mute small">Aynı yıllarda başka yerlerde olanlar. "Doğrudan etki" olanları senarist mutlaka işler; diğerlerini kısa geçişlerle ekler. İstemediğinizi "Çıkarıldı" yapın.</span></div>` : ''}
    <p class="mute" style="margin-top:12px">${cards.length} kart · ${count('onaylandi')} onaylı · ${count('bekliyor')} bekliyor · ${count('cikarildi')} çıkarıldı. Çıkarılanlar dışındaki tüm kartlar senariste gider. Kesinlik, anlatıcının kipini belirler: kesin → "-dı", rivayet ve tartışmalı → "-mış".</p>
    <div class="row tight" style="margin-bottom:10px"><button class="small" id="allok" ${rworking() ? 'disabled' : ''}>Bekleyenlerin hepsini onayla</button></div>
    <div class="stack">${cards.map((c, i) => `<div class="card sc" data-ci="${i}" style="${c.status === 'cikarildi' ? 'opacity:.55' : ''}"><div class="num">${esc(c.id)}</div><div>
      <div class="row"><div style="flex:3"><b>${esc(c.date_text || c.date)} · ${esc(c.place)}</b><div style="font-size:16px;margin-top:2px">${esc(c.title)}</div></div>
        <div style="flex:0 0 auto" class="row tight"><select data-k="certainty">${Object.entries(CERT_TR).map(([v, t]) => `<option value="${v}" ${c.certainty === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <select data-k="status">${Object.entries(CSTAT_TR).map(([v, t]) => `<option value="${v}" ${(c.status || 'bekliyor') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
      ${c.kind === 'baglam' ? `<div class="small" style="margin-top:6px"><span class="badge ${c.link === 'dogrudan' ? 'cert-kesin' : 'cert-rivayet'}">Bağlam · ${esc(LINK_TR[c.link] || 'eş zamanlı')}</span> ${esc(c.why || '')}</div>${c.suggest ? `<div class="small" style="margin-top:4px;color:var(--gold)">Anlatıma öneri: ${esc(c.suggest)}</div>` : ''}` : ''}
      <div class="small" style="margin-top:6px">${esc(c.summary)}</div>
      ${c.certainty_why ? `<div class="dim small">${certBadge(c.certainty)} ${esc(c.certainty_why)}</div>` : ''}
      ${(c.numbers || []).length ? `<div class="small" style="margin-top:4px"><b>Sayılar:</b> ${nums(c.numbers)}</div>` : ''}
      ${c.conflict ? `<div class="warn small" style="margin-top:6px"><b>Çelişki:</b> ${esc(c.conflict)}</div>` : ''}
      <details style="margin-top:6px"><summary>Taraflar, kaynaklar, görsel not</summary>
        ${(c.perspectives || []).map(p => `<div class="small"><b>${esc(r.agent_names[p.side] || p.side)}:</b> ${esc(p.account)}</div>`).join('')}
        <ul class="small" style="margin:6px 0;padding-left:18px">${srcLinks(c.sources)}</ul>
        ${c.visual ? `<div class="small"><b>Görsel:</b> ${esc(c.visual)}</div>` : ''}${c.scene ? `<div class="small"><b>Sahne malzemesi:</b> ${esc(c.scene)}</div>` : ''}</details>
      <label>Senariste not</label><input data-k="user_note" value="${esc(c.user_note || '')}" placeholder="(isteğe bağlı)">
    </div></div>`).join('')}</div>
    ${(r.dropped || []).length ? `<details class="card" style="margin-top:14px"><summary>Hakemin çıkardığı iddialar (${r.dropped.length})</summary><ul class="small">${r.dropped.map(d => `<li><b>${esc(d.title)}</b> — <span class="mute">${esc(d.why)}</span></li>`).join('')}</ul></details>` : ''}
    ${feedbackBox('Örnek: Kahire isyanını iki karta ayır; Yafa esir sayılarını yeniden karşılaştır.', 'Hakeme düzeltme yaptır')}
    ${rbar(`<button id="rsave" ${rworking() ? 'disabled' : ''}>Değişiklikleri kaydet</button>`, 'Senaryoyu yazdır →')}`;
    const collect = () => ({ action: 'save', cards: cards.map((c, i) => { const box = el.querySelector(`[data-ci="${i}"]`); const o = { id: c.id }; box.querySelectorAll('[data-k]').forEach(x => o[x.dataset.k] = x.value); return o; }) });
    $('#rsave').onclick = () => ract(collect(), 'Kaydedildi');
    $('#allok').onclick = () => { el.querySelectorAll('[data-k=status]').forEach(s => { if (s.value === 'bekliyor') s.value = 'onaylandi'; }); ract(collect(), 'Kartlar onaylandı'); };
    bindFeedback();
    bindRApprove(async () => { await api(`/arastirma/${r.id}/action`, { method: 'POST', body: collect() }); });
  },

  script(r, el) {
    const s = r.script;
    if (!s) { el.innerHTML = rworking() ? '<div class="card mute">Senarist bölümü yazıyor…</div>' : ''; return; }
    el.innerHTML = scriptHtml(r, s) + feedbackBox('Örnek: Soğuk açılışı Akka surlarından yap; 3. perdede Osmanlı tarafının bakışını güçlendir.', 'Senariste düzeltme yaptır')
      + actProjects(r) + rbar('', 'Tarih kontrolüne gönder →');
    bindFeedback(); bindActProjects(r); bindRApprove();
  },

  check(r, el) {
    const v = r.review;
    if (!v) { el.innerHTML = rworking() ? '<div class="card mute">Tarih editörü senaryoyu kartlarla karşılaştırıyor…</div>' : ''; return; }
    const issues = v.issues || [];
    el.innerHTML = `<div class="card"><h2>${v.verdict === 'temiz' && !issues.length ? '✓ Sorun bulunmadı' : `${issues.length} sorun bulundu`}</h2><div class="mute">${esc(v.summary || '')}</div>
      ${(v.uncovered_cards || []).length ? `<div class="warn" style="margin-top:8px"><b>Senaryoda kullanılmayan kartlar:</b> ${v.uncovered_cards.map(esc).join(', ')}</div>` : ''}</div>
    ${issues.length ? `<div class="stack" style="margin-top:12px">${issues.map(x => `<div class="card sc"><div class="num">${esc(x.scene || '–')}</div><div><b>${esc(PROBLEM_TR[x.problem] || x.problem)}</b>${x.card ? ` <span class="dim small">· ${esc(x.card)}</span>` : ''}<div class="small">“${esc(x.text)}”</div><div class="small mute"><b>Öneri:</b> ${esc(x.fix)}</div></div></div>`).join('')}</div>` : ''}
    <div style="margin-top:12px">${pdfBtn(r)}</div>
    ${continuityHtml(r)}${lexiconHtml(r)}${packageHtml(r)}
    <details class="card" style="margin-top:14px"><summary>Senaryoyu göster</summary>${scriptHtml(r, r.script)}</details>
    ${actProjects(r)}
    ${rbar(issues.length || (v.uncovered_cards || []).length || ((r.continuity || {}).issues || []).length || ((r.lexicon || {}).spelling || []).length || weakPkg(r) ? `<button id="rfix" ${rworking() ? 'disabled' : ''}>Düzeltmeleri senariste uygulat</button>${weakPkg(r) ? `<label class="switch" style="margin:0"><input type="checkbox" id="pkfix"> Kancayı ve bölüm sonunu da güçlendir</label>` : ''}<button id="rrecheck" ${rworking() ? 'disabled' : ''}>Yeniden kontrol et</button>` : `<button id="rrecheck" ${rworking() ? 'disabled' : ''}>Yeniden kontrol et</button>`, 'Bölümü tamamla ✓')}`;
    const fx = $('#rfix'); if (fx) fx.onclick = () => ract({ action: 'fix', package: !!($('#pkfix') && $('#pkfix').checked) }, 'Senarist düzeltiyor…');
    bindLexicon(r);
    el.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(el.querySelector(`[data-copyof="${b.dataset.copy}"]`).value); toast('Kopyalandı'); } catch (e) { toast('Kopyalanamadı', true); } });
    $('#rrecheck').onclick = () => ract({ action: 'retry' }, 'Yeniden kontrol ediliyor…');
    bindActProjects(r);
    bindRApprove(() => !issues.length || confirm('Hâlâ sorun var. Yine de tamamlansın mı?'));
  },

  done(r, el) {
    el.innerHTML = `<div style="margin-bottom:12px">${pdfBtn(r)}</div>` + packageHtml(r) + lexiconHtml(r) + (r.script ? `<div class="card" style="margin-top:12px">${scriptHtml(r, r.script)}</div>` : '') + actProjects(r);
    bindActProjects(r); bindLexicon(r);
    el.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(el.querySelector(`[data-copyof="${b.dataset.copy}"]`).value); toast('Kopyalandı'); } catch (e) { toast('Kopyalanamadı', true); } });
  },
};

const CONT_TR = { olum: 'Ölüm / yokluk', yas: 'Yaş', gorunus: 'Görünüş', unvan: 'Unvan', ad: 'Ad', kurgu: 'Kurgu' };
const weakPkg = r => !!(r.package && [r.package.hook, r.package.cliffhanger].some(h => h && h.verdict === 'zayif'));
function continuityHtml(r) {
  const c = r.continuity; if (!c) return '';
  if (c.error) return `<div class="card" style="margin-top:12px"><b>Süreklilik ajanı çalışmadı:</b> <span class="err">${esc(c.error)}</span></div>`;
  const is = c.issues || [];
  return `<details class="card" style="margin-top:12px" ${is.length ? 'open' : ''}><summary><b>Süreklilik</b> — ${is.length ? `${is.length} sorun` : 'sorun yok'}</summary><div class="mute small">${esc(c.summary || '')}</div>
    ${is.map(x => `<div class="small" style="margin-top:6px"><b>Sahne ${esc(x.scene || '–')} · ${esc(CONT_TR[x.problem] || x.problem)} · ${esc(x.who || '')}</b><div>“${esc(x.text)}”</div><div class="mute">Çelişki: ${esc(x.other || '')}</div><div class="mute"><b>Öneri:</b> ${esc(x.fix)}</div></div>`).join('')}
    ${(c.registry || []).length ? `<details style="margin-top:8px"><summary class="small">Kişi kütüğü (${c.registry.length})</summary><ul class="small">${c.registry.map(p => `<li><b>${esc(p.name)}</b> ${p.born || p.died ? `(${esc(p.born || '?')}–${esc(p.died || '')})` : ''} ${esc(p.titles || '')} <span class="dim">${esc(p.look || '')}</span></li>`).join('')}</ul></details>` : ''}</details>`;
}
function lexiconHtml(r) {
  const l = r.lexicon; if (!l) return '';
  return `<details class="card" style="margin-top:12px"><summary><b>İsim ve telaffuz</b> — ${(l.entries || []).length} telaffuz, ${(l.spelling || []).length} yazım birliği</summary>
    ${(l.spelling || []).length ? `<div class="small" style="margin-top:6px"><b>Yazım birliği</b> (senariste uygulatılır):<ul>${l.spelling.map(x => `<li><b>${esc(x.use)}</b> <span class="dim">← ${(x.variants || []).map(esc).join(', ')}</span></li>`).join('')}</ul></div>` : ''}
    <div class="small" style="margin-top:6px"><b>Telaffuz sözlüğü</b> — seslendirmede kullanılır, altyazıda yazım aynen kalır. Her satır: <code>yazım = okunuş</code>. Bu bölümden oluşturulan filmlere aktarılır.</div>
    <textarea id="lex" rows="6" style="margin-top:6px">${esc((l.entries || []).map(e => `${e.w} = ${e.say}`).join('\n'))}</textarea>
    <div class="row tight" style="margin-top:6px"><button class="small" id="lexsave" ${rworking() ? 'disabled' : ''}>Sözlüğü kaydet</button></div></details>`;
}
function bindLexicon(r) {
  const b = $('#lexsave'); if (!b) return;
  b.onclick = () => { const lexicon = $('#lex').value.split('\n').map(x => x.split('=')).filter(x => x.length >= 2 && x[0].trim() && x[1].trim()).map(x => ({ w: x[0].trim(), say: x.slice(1).join('=').trim() })); ract({ action: 'save', lexicon }, 'Telaffuz sözlüğü kaydedildi'); };
}
function packageHtml(r) {
  const k = r.package; if (!k) return '';
  if (k.error) return `<div class="card" style="margin-top:12px"><b>YouTube paketleme ajanı çalışmadı:</b> <span class="err">${esc(k.error)}</span></div>`;
  const desc = (lang) => `${lang === 'tr' ? k.description_tr : k.description_en || ''}\n\n${lang === 'tr' ? 'Bölümler' : 'Chapters'}:\n${(k.chapters || []).map(c => `${c.t} ${c.name}`).join('\n')}\n\n${lang === 'tr' ? 'Kaynaklar' : 'Sources'}:\n${(k.sources || []).map(s => `- ${s.author ? s.author + ', ' : ''}${s.title}: ${s.url}`).join('\n')}`;
  const verdict = h => h ? `<span class="badge ${h.verdict === 'iyi' ? 'cert-kesin' : 'cert-tartismali'}">${h.verdict === 'iyi' ? 'iyi' : 'zayıf'}</span> ${esc(h.why || '')}${h.suggest ? `<div class="mute">Öneri: ${esc(h.suggest)}</div>` : ''}` : '';
  return `<details class="card" style="margin-top:12px"><summary><b>YouTube paketi</b> — başlık, kapak, açıklama, bölümler</summary>
    <div class="small" style="margin-top:8px"><b>İlk 30 saniye (kanca):</b> ${verdict(k.hook)}</div>
    <div class="small" style="margin-top:6px"><b>Bölüm sonu:</b> ${verdict(k.cliffhanger)}</div>
    <div class="two" style="margin-top:10px"><div><b class="small">Başlıklar (TR)</b><ul class="small">${(k.titles_tr || []).map(t => `<li>${esc(t)}</li>`).join('')}</ul></div><div><b class="small">Titles (EN)</b><ul class="small">${(k.titles_en || []).map(t => `<li>${esc(t)}</li>`).join('')}</ul></div></div>
    <b class="small">Kapak fikirleri</b><ul class="small">${(k.thumbnails || []).map(t => `<li>${esc(t.idea)} — <b>“${esc(t.text)}”</b></li>`).join('')}</ul>
    ${k.series_role ? `<div class="small"><b>Dizideki yeri:</b> ${esc(k.series_role)}</div>` : ''}
    <label>Açıklama (TR) — bölümler ve kaynakça eklendi</label><textarea rows="8" data-copyof="dtr">${esc(desc('tr'))}</textarea><button class="small" data-copy="dtr">Kopyala</button>
    <label>Description (EN)</label><textarea rows="8" data-copyof="den">${esc(desc('en'))}</textarea><button class="small" data-copy="den">Kopyala</button>
    <label>Etiketler</label><textarea rows="2" data-copyof="tags">${esc((k.tags || []).join(', '))}</textarea><button class="small" data-copy="tags">Kopyala</button></details>`;
}

const pdfBtn = r => r.script ? `<a class="btn small" href="/api/sinema/arastirma/${esc(r.id)}/senaryo" target="_blank" rel="noopener">📄 Senaryoyu PDF olarak aç</a>` : '';

function scriptHtml(r, s) {
  const total = (s.acts || []).reduce((a, x) => a + x.scenes.reduce((b, y) => b + (+y.sec || 0), 0), 0);
  const cardBy = Object.fromEntries((r.cards || []).map(c => [c.id, c]));
  return `<div class="stack"><div><div style="float:right">${pdfBtn(r)}</div><h2 style="margin:0">${esc(s.title)}</h2><div class="dim small">${esc(s.title_en || '')} · anlatıcı ${esc(s.narrator || r.narrator)} · ≈ ${Math.round(total / 60)} dk</div><p>${esc(s.logline)}</p>${s.cold_open ? `<div class="small"><b>Soğuk açılış:</b> ${esc(s.cold_open)}</div>` : ''}</div>
    ${(s.acts || []).map(a => `<div><h3>${esc(a.name)}</h3><div class="stack">${a.scenes.map(sc => `<div class="card sc"><div class="num">${sc.n}</div><div>
      ${sc.card_overlay ? `<div class="small" style="font-family:monospace;white-space:pre-line">${esc(sc.card_overlay)}</div>` : ''}
      <div class="small"><b>${esc(sc.place || '')}</b> <span class="dim">· ${esc(MODE_TR[sc.mode] || sc.mode || '')} · ${esc(sc.sec || '')} sn</span> ${(sc.cards || []).map(id => cardBy[id] ? `<span class="badge cert-${esc(cardBy[id].certainty)}" title="${esc(cardBy[id].title)} · ${esc(CERT_TR[cardBy[id].certainty] || '')}">${esc(id)}</span>` : `<span class="badge error" title="Böyle bir kart yok">${esc(id)}?</span>`).join(' ')}</div>
      <div class="small">${esc(sc.what)}</div>
      ${sc.narration ? `<div style="margin-top:6px;font-style:italic">“${esc(sc.narration)}”</div>` : ''}
      ${(sc.dialogue || []).map(d => `<div class="small"><b>${esc(d.who)}:</b> ${esc(d.line)} ${d.note === 'kurgu' ? '<span class="dim">(kurgu)</span>' : ''}</div>`).join('')}
      ${sc.visual ? `<details><summary class="small">Görsel tarif</summary><div class="small mute">${esc(sc.visual)}</div></details>` : ''}
    </div></div>`).join('')}</div></div>`).join('')}
    ${(s.fiction || []).length ? `<div class="small"><b>Kurgusal unsurlar:</b> ${s.fiction.map(esc).join(' · ')}</div>` : ''}
    ${s.closing_note ? `<div class="small"><b>Kapanış notu:</b> ${esc(s.closing_note)}</div>` : ''}
    ${(s.open_questions || []).length ? `<div class="warn small"><b>Açık sorular:</b> ${s.open_questions.map(esc).join(' · ')}</div>` : ''}</div>`;
}
