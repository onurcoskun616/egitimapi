// Podcast Stüdyosu arayüzü (yalnızca yönetici, bağımlılıksız)
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let pollTimer = null, ME_OK = false, CUR = null;

async function api(path, opts = {}) {
  const r = await fetch('/api/podcast' + path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) { location.href = '/#/giris'; throw new Error('Yönetici girişi gerekli'); }
  if (!r.ok) throw new Error(j.error || 'Hata ' + r.status);
  return j;
}
function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => t.hidden = true, bad ? 6000 : 2800); }
const dur = s => { s = Math.round(+s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
window.addEventListener('hashchange', render);

const PACE = { n: 'Normal geçiş', h: '⚡ Hemen cevap', o: '↪ Araya girer (kısa örtüşme)', d: '… Duraksar' };
const STEPS = [['script', 'Senaryo'], ['review', 'Senaryo onayı'], ['voice', 'Seslendirme'], ['done', 'Hazır']];

async function render() {
  clearTimeout(pollTimer);
  const h = location.hash || '#/';
  if (!ME_OK) { const me = await fetch('/api/me').then(r => r.ok ? r.json() : {}).catch(() => ({})); if (!me.user || me.user.role !== 'admin') { location.href = '/#/giris'; return; } ME_OK = true; $('#top').hidden = false; }
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', (a.dataset.nav === 'list' && h === '#/') || (a.dataset.nav === 'new' && h === '#/yeni') || (a.dataset.nav === 'set' && h === '#/ayarlar')));
  try {
    if (h === '#/yeni') return await newView();
    if (h === '#/ayarlar') return await settingsView();
    if (h.startsWith('#/p/')) return await projectView(h.slice(4));
    return await listView();
  } catch (e) { app.innerHTML = `<div class="card err">${esc(e.message)}</div>`; }
}

/* ---------- bölüm listesi ---------- */
async function listView() {
  const rows = await api('/projects');
  const badge = r => r.status === 'working' ? `<span class="badge working">${esc(r.stage_name)}…</span>` : r.status === 'error' ? '<span class="badge error">Hata</span>' : r.stage === 'done' ? '<span class="badge done">Hazır</span>' : `<span class="badge">${esc(r.stage_name)}</span>`;
  app.innerHTML = `
    <div class="row" style="align-items:flex-end;margin-bottom:14px"><div><h1>Podcast bölümleri</h1><p class="mute">Konu verin, Claude konuşmacıların sohbetini yazsın, siz düzenleyin; her satır kendi sunucusunun ElevenLabs sesiyle seslendirilip tek MP3 olur.</p></div><div style="flex:0 0 auto"><a class="btn gold" href="#/yeni">+ Yeni bölüm</a></div></div>
    ${rows.length ? `<div class="grid wide">${rows.map(r => `
      <a class="card proj" href="#/p/${r.id}" style="padding:16px">
        <div style="font-size:30px">🎙️</div>
        <h3 style="margin-top:6px">${esc(r.title || r.topic)}</h3>
        <div class="row tight small mute">${badge(r)}${r.audio ? `<span>⏱ ${dur(r.audio.sec)}</span>` : ''}<span>${new Date(r.created_at).toLocaleDateString('tr-TR')}</span></div>
      </a>`).join('')}</div>` : `<div class="card empty"><div style="font-size:42px">🎙️</div><h2>Henüz bölüm yok</h2><p class="mute">Önce <a href="#/ayarlar">sunucuların seslerini</a> kontrol edin, sonra ilk bölümü oluşturun.</p><a class="btn gold" href="#/yeni">İlk bölümü oluştur</a></div>`}`;
  if (rows.some(r => r.status === 'working')) pollTimer = setTimeout(render, 6000);
}

/* ---------- konuşmacı + rol düzenleyici (yeni bölüm ve bölüm sayfası) ---------- */
const KIND = { sunucu: '🎙️ Sunucu', anlatici: '📖 Anlatıcı', karakter: '🏛️ Tarihî karakter' };
let FORMAT = 'sohbet';
const DEFROLE = (i, h) => (h && h.kind === 'karakter') ? 'karakter' : (h && h.kind === 'anlatici') || ((FORMAT === 'tarih' || FORMAT === 'hikaye' || FORMAT === 'skec') && i === 0) ? 'anlatici' : FORMAT === 'hikaye' || FORMAT === 'skec' ? 'karakter' : i === 0 ? 'moderator' : i === 1 ? 'teknik' : 'konuk';
function castEditor(hosts, cast, roles, list) {
  return `<div class="castbox">${hosts.map((h, i) => { const on = cast.includes(i); if (h.hidden && !on) return ''; const r = roles[i] || { key: DEFROLE(i, h), note: h.kind === 'karakter' ? '' : (h.role || '') };
    return `<div class="crow ${on ? 'on' : ''}" data-i="${i}" style="border-left:4px solid ${esc(h.color || '#e0a458')}">
      <label class="switch" style="margin:0;min-width:150px"><input type="checkbox" class="cin" ${on ? 'checked' : ''}> <b>${esc(h.name)}</b>${h.kind && h.kind !== 'sunucu' ? ' <span class="dim small">' + (KIND[h.kind] || '').split(' ')[0] + '</span>' : ''}${h.voice_id === '' || h.ready === false ? ' <span class="dim small">(ses yok)</span>' : ''}</label>
      <select class="crole">${['', ...Object.keys(list)].map(k => `<option value="${k}" ${k === (r.key || '') ? 'selected' : ''}>${k ? esc(list[k]) : '— rol yok / yalnız not —'}</option>`).join('')}</select>
      <input class="cnote" value="${esc(r.note || '')}" placeholder="Ek not (isteğe bağlı): ör. Togg sahibi, 20 yıllık usta, şüpheci">
    </div>`; }).join('')}</div>`;
}
function bindCast() { document.querySelectorAll('.crow .cin').forEach(c => c.onchange = () => c.closest('.crow').classList.toggle('on', c.checked)); }
function collectCast() {
  const cast = [], roles = {};
  document.querySelectorAll('.crow').forEach(r => { const i = +r.dataset.i; if (!r.querySelector('.cin').checked) return; cast.push(i); roles[i] = { key: r.querySelector('.crole').value, note: r.querySelector('.cnote').value.trim() }; });
  return { cast, roles };
}

/* ---------- yeni bölüm ---------- */
async function newView() {
  const [S, eps] = await Promise.all([api('/settings'), api('/projects').catch(() => [])]); const hs = S.settings.hosts;
  const missing = hs.filter(h => !h.voice_id);
  let mode = 'konu';
  app.innerHTML = `
    <h1>Yeni podcast bölümü</h1>

    <label>Bölüm türü</label>
    <div class="chips" id="fmt"><span class="chip on" data-f="sohbet">🎙️ Podcast sohbeti</span><span class="chip" data-f="tarih">🏛️ Tarihî canlandırma (anlatıcı + karakterler)</span><span class="chip" data-f="hikaye">📖 Hikâye / fıkra anlatımı (kukla hikâye için)</span><span class="chip" data-f="skec">🎭 Skeç: dış söz ↔ iç ses (komedi)</span></div>
    <div class="row" style="margin-top:6px"><div style="flex:0 0 260px"><label>Hedef kitle</label><select id="aud"><option value="genel">Genel izleyici</option><option value="lise">Lise öğrencileri</option><option value="ortaokul">Ortaokul öğrencileri</option><option value="ilkokul">İlkokul öğrencileri</option></select></div>
      <div><p class="help" id="fmthelp" style="margin-top:28px"></p></div></div>
    <label>Bu bölümde konuşacaklar ve rolleri</label>
    <div id="castwrap">
    ${castEditor(hs, [0, 1], {}, S.role_list || {})}
    </div>
    <p class="help">Rol, Claude'un o kişiyi nasıl konuşturacağını belirler: yönetici sohbeti yönetir, uzman bilgi ve rakam verir, teknik anlatıcı nasıl çalıştığını anlatır, eleştirmen itiraz eder ve kanıt ister… Ek notla kişiliği netleştirebilirsiniz.${hs.length < 40 ? ' <a href="#/ayarlar">+ Konuşmacı / karakter ekle</a>' : ''}</p>
    <div class="card" style="margin-top:12px">
      <div class="row">
        <div style="flex:0 0 240px"><label style="margin-top:0">Anlatıcı payı</label><select id="narr"><option value="0.2">Az — %20 (karakterler konuşsun)</option><option value="0.25" selected>Dengeli — %25 (önerilen)</option><option value="0.35">Orta — %35</option><option value="0.5">Çok — %50</option></select></div>
        <div><label style="margin-top:0">Önceki bölüm (dizinin devamıysa)</label><select id="prev"><option value="">— yok, ilk bölüm —</option>${eps.filter(e => e.stage !== 'script').map(e => `<option value="${e.id}">${esc(e.title || e.topic)}</option>`).join('')}</select></div>
      </div>
      <label>Sonraki bölümde ne anlatılacak? (kapanış kancası buna bağlanır, isteğe bağlı)</label>
      <input id="nexttopic" placeholder="Örn: 1476 — Vlad'ın üçüncü kez tahta çıkışı ve ölümü">
      <p class="help">Her bölüm doğrudan bir karakter sahnesiyle (soğuk açılış) başlar ve bir sonraki bölüme merak bırakan kancayla biter. Önceki bölüm seçilirse "Geçen bölümde…" hatırlatması yapılır ve önceki kanca bu bölümde sürdürülür.</p>
    </div>
    <div class="chips" id="mode" style="margin-top:12px"><span class="chip on" data-m="konu">✍️ Konu ver, Claude yazsın</span><span class="chip" data-m="metin">📋 Hazır metnim var</span><span class="chip" data-m="ses">🎙️ Ses kaydım var</span></div>
    <div class="card" style="margin-top:14px">
      <div class="row">
        <div><label>Podcast adı (videoda görünür)</label><input id="show" value="${esc(S.settings.show || '')}" placeholder="Örn: Elektrikli Gündem"></div>
        <div style="max-width:200px"><label>Bölüm no (isteğe bağlı)</label><input id="episode" placeholder="Örn: 2"></div>
        <div style="max-width:240px"><label>Dil</label><select id="lang">${[['tr', '🇹🇷 Türkçe'], ['en', '🌍 İngilizce'], ['es', '🇪🇸 İspanyolca'], ['pt', '🇧🇷 Portekizce'], ['de', '🇩🇪 Almanca'], ['fr', '🇫🇷 Fransızca']].map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></div>
      </div>
      <p class="help" style="margin-top:4px">Varsayılan adı "Sunucular ve ayarlar" sayfasından kalıcı olarak ayarlayabilirsiniz.</p>
      <div id="konu">
        <label>Bölüm konusu</label>
        <textarea id="topic" rows="3" placeholder="Örn: Togg'da son dönemde görülen OBC (araç içi şarj ünitesi) arızası: kullanıcı şikâyetleri, Togg'un çözümleri, arızanın olası nedenleri"></textarea>
        <div class="row">
          <div><label>Hedef süre</label><select id="minutes">${[3, 5, 8, 12, 15, 20, 30].map(m => `<option value="${m}" ${m === 8 ? 'selected' : ''}>${m} dakika</option>`).join('')}</select></div>
        </div>
        <div class="card" style="margin:10px 0;padding:12px 14px">
          <label style="margin:0">🎬 Yorumlanacak video (isteğe bağlı)</label>
          <p class="help" style="margin:4px 0 8px">Bir video yüklerseniz Claude videoya bakar (kareler + konuşma dökümü) ve senaryoyu videoyu parça parça yorumlayan bir sohbet olarak yazar. <b>Kukla animasyonu</b>nda video stüdyodaki büyük ekranda oynar, durur, karakterler o parçayı yorumlar, sonra devam eder. MP4, en fazla 15 dk / 500 MB. Başkasına ait videoları yalnızca kullanma hakkınız varsa kullanın.</p>
          <input type="file" id="yvid" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.m4v"> <span class="small" id="yvst"></span>
        </div>
        <label style="margin-top:12px">📎 Kaynak belgeler <span class="small dim">(isteğe bağlı)</span></label>
        <input type="file" id="srcf" multiple accept="${window.Kaynak ? Kaynak.ACCEPT : ''}"> <span class="small" id="srcst"></span>
        <p class="help">PDF, Word, PowerPoint, Excel ya da metin dosyası (ders notu, MEB modülü, sunum, katalog, tablo). Claude bilgileri, terimleri ve sayıları önce bu belgelerden alır; belgeyle çelişen bilgi yazmaz. Konu boş bırakılırsa belgenin tamamı anlatılır. Dosyalar sunucuya yüklenmez, yalnızca içindeki metin okunur. Taranmış (fotoğraf) PDF'ler okunamaz.</p>
        <label>Notlar ve istekler (isteğe bağlı)</label><textarea id="notes" rows="3" placeholder="Örn: Teknik kısmı otomotiv öğrencilerinin anlayacağı dille anlat; sonunda Togg sahiplerine 4 pratik öneri ver; kanıtsız suçlama olmasın."></textarea>
        <label class="switch"><input type="checkbox" id="web" checked> Güncel bilgileri web aramasıyla doğrula ve kaynak listesi ver (önerilen)</label>
        <label class="switch"><input type="checkbox" id="tags" ${/v3/.test(S.settings.model) ? 'checked' : ''}> Gülme, kıkırdama, iç çekme gibi doğal sesler ekle ${/v3/.test(S.settings.model) ? '' : '<span class="dim">(Ayarlar\'da Eleven v3 modeli seçilmeli)</span>'}</label>
        <p class="help">Konuşma her zaman doğal sohbet gibi yazılır: kısa tepkiler, hızlı atışmalar, ara sıra kısa araya girmeler ve hafif mizah.</p>
      </div>
      <div id="sesbox" hidden>
        <label>Bölüm başlığı (isteğe bağlı)</label>
        <input id="stitle" placeholder="Örn: Ben Erzurumlu Değilem">
        <label>Ses kaydı</label>
        <input type="file" id="sfile" accept="audio/*,video/mp4,video/quicktime,video/webm,.mp3,.wav,.m4a,.ogg,.opus,.aac,.flac,.mp4,.mov,.webm"> <span class="small" id="sfst"></span>
        <p class="help">Kendi sesinizle okuduğunuz bir fıkra, hikâye, ders anlatımı ya da sohbet kaydı (MP3, WAV, M4A; video da olur, sesi alınır; en fazla 30 dk). Kayıt kelime kelime zamanlı olarak yazıya dökülür (ElevenLabs, kayıt süresi kadar kredi), ses olduğu gibi kullanılır, yeniden seslendirilmez. Sonra <b>Video → Kukla animasyonu → Anlatım: Hikâye</b> ile Claude her cümleyi bir sahneye çevirir. Yukarıda kayıtta konuşan kişileri seçin: kayıtta ilk konuşan, listede ilk seçilen kişi olur. Başkasının sesini yalnızca izniyle kullanın.</p>
      </div>
      <div id="metin" hidden>
        <label>Bölüm başlığı</label>
        <input id="mtitle" placeholder="Örn: Togg'da OBC arızası">
        <label>Senaryo metni</label>
        <textarea id="mtext" rows="16" placeholder="${esc(hs[0].name).toUpperCase()}: Merhaba, podcast'imize hoş geldiniz!\n${esc(hs[1].name).toUpperCase()}: Ben de ${esc(hs[1].name)}…"></textarea>
        <p class="help">Her konuşmanın başına konuşmacının adını yazın (${hs.map(h => `<code>${esc(h.name).toLocaleUpperCase('tr')}:</code>`).join(' / ')}; <code>SES 1:</code>, <code>SES 2:</code>, <code>SES 3:</code>… da olur). Ad yoksa paragraflar sırayla iki sunucuya dağıtılır. Sonra bölüm sayfasındaki <b>✨ Doğallaştır</b> ile metni gerçek bir sohbete çevirebilirsiniz.</p>
      </div>
      <div class="bar"><button class="gold" id="go">Oluştur</button></div>
    </div>`;
  $('#mode').onclick = e => { const c = e.target.closest('.chip'); if (!c) return; mode = c.dataset.m; document.querySelectorAll('#mode .chip').forEach(x => x.classList.toggle('on', x === c)); $('#konu').hidden = mode !== 'konu'; $('#metin').hidden = mode !== 'metin'; $('#sesbox').hidden = mode !== 'ses'; $('#go').textContent = mode === 'konu' ? 'Claude senaryoyu yazsın' : mode === 'ses' ? 'Kaydı yükle ve yazıya dök' : 'Metni satırlara ayır'; };
  $('#go').textContent = 'Claude senaryoyu yazsın';
  bindCast(); FORMAT = 'sohbet';
  const FH = { skec: 'Tek bir "ya şöyle olsaydı?" fikri (ör. herkesin içinden geçeni duymak) 4–5 günlük durumda tekrar eder: biri bir şey söyler, iç sesi tersini düşünür, ana karakter buna göre davranır; sonda ters köşe. İlk seçtiğiniz kişi anlatıcı/ana karakter, diğerleri durumlardaki kişileri seslendirir. Video adımında "Kukla → Hikâye (dikey)" ile iç seslerde düşünce balonu ve etiket çıkar, altyazı kelime kelime büyük görünür. Dil seçerek İngilizce yazdırabilirsiniz.', hikaye: 'Tek anlatıcı kısa bir hikâye, fıkra ya da olay anlatır (1–3 dk); hikâyedeki kişilerin sözlerini seçtiğiniz diğer konuşmacılar seslendirir. Video adımında "Kukla → Hikâye (dikey)" ile her cümle bir sahneye dönüşür. Claude güçlü bir açılışla başlar ve "ama / bu yüzden" yapısıyla yazar.', sohbet: 'Sunucular konuyu sohbet ederek anlatır.', tarih: 'Anlatıcı sahneyi kurar, tarihî karakterler kendi ağızlarından konuşur. Açılışta merak kancası, arada "Biliyor muydunuz?", sonda kısa soru-cevap. Diyaloglar tarihî kaynaklara dayalı canlandırmadır. Ayarlar\'dan karakter ekleyip ses atayın, sonra burada işaretleyin.' };
  const PH = { skec: 'Örn: Sabah uyanıyorsun ve herkesin içinden geçeni duyuyorsun · What if your phone could talk back? · Bir gün herkes sadece doğruyu söylemek zorunda kalsa', hikaye: 'Örn: Bir Erzurumlu berbere gider (fıkra) · Çırağın kendi motorunu ilk kez çalıştırdığı gün · Buji neden kararır? — bir ustanın başından geçenle anlat', sohbet: "Örn: Togg'da son dönemde görülen OBC (araç içi şarj ünitesi) arızası: kullanıcı şikâyetleri, Togg'un çözümleri, arızanın olası nedenleri", tarih: 'Örn: Fatih Sultan Mehmet ile Kazıklı Voyvoda (III. Vlad): 1462 Eflak seferi, Vlad\'ın Gece Baskını ve Tırgovişte önlerindeki karşılaşma' };
  const setFmt = f => { FORMAT = f; document.querySelectorAll('#fmt .chip').forEach(x => x.classList.toggle('on', x.dataset.f === f)); $('#fmthelp').textContent = FH[f]; $('#topic').placeholder = PH[f]; const cur = collectCast(); $('#castwrap').innerHTML = castEditor(hs, cur.cast.length ? cur.cast : [0, 1], {}, S.role_list || {}); bindCast(); if (f === 'tarih' && $('#aud').value === 'genel') $('#aud').value = 'lise'; if ((f === 'hikaye' || f === 'skec') && $('#minutes') && +$('#minutes').value > 4) $('#minutes').value = 2; };
  $('#fmt').onclick = e => { const c = e.target.closest('.chip'); if (c) setFmt(c.dataset.f); }; $('#fmthelp').textContent = FH.sohbet;
  $('#go').onclick = async () => {
    const { cast, roles } = collectCast();
    if (mode === 'ses') {   // kayıt doğrudan depoya yüklenir, sonra sunucu yazıya döker
      const f = $('#sfile').files[0]; if (!f) return toast('Ses kaydını seçin', true); if (!cast.length) return toast('Kayıtta konuşan kişiyi seçin', true);
      if (f.size > 300 * 1048576) return toast('Ses kaydı en fazla 300 MB olmalı', true);
      $('#go').disabled = true;
      try {
        const tg = await api('/ses/target', { method: 'POST', body: { name: f.name, size: f.size } });
        await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('PUT', tg.url); x.setRequestHeader('Content-Type', f.type || 'audio/mpeg');
          x.upload.onprogress = e => { if (e.lengthComputable) $('#sfst').textContent = 'Yükleniyor… %' + Math.round(e.loaded / e.total * 100); };
          x.onload = () => x.status < 300 ? ok() : no(new Error('Kayıt yüklenemedi: HTTP ' + x.status)); x.onerror = () => no(new Error('Kayıt yüklenemedi (bağlantı)')); x.send(f); });
        $('#sfst').textContent = '✓ Yüklendi';
        const r = await api('/projects', { method: 'POST', body: { mode: 'ses', cast, roles, topic: $('#stitle').value, ses_path: tg.path, ses_name: f.name, show: $('#show').value, episode: $('#episode').value } });
        location.hash = '#/p/' + r.id;
      } catch (e) { toast(e.message, true); $('#go').disabled = false; }
      return;
    }
    if (cast.length < (FORMAT === 'hikaye' || FORMAT === 'skec' ? 1 : 2)) return toast(FORMAT === 'hikaye' || FORMAT === 'skec' ? 'Anlatıcıyı seçin' : 'En az iki konuşmacı seçin', true);
    const b = mode === 'konu'
      ? { cast, roles, format: FORMAT, audience: $('#aud').value, narr: +$('#narr').value, prev_id: $('#prev').value || null, next_topic: $('#nexttopic').value, mode, lang: $('#lang') ? $('#lang').value : 'tr', topic: $('#topic').value, minutes: +$('#minutes').value, show: $('#show').value, episode: $('#episode').value, notes: $('#notes').value, web: $('#web').checked, tags: $('#tags').checked }
      : { cast, roles, format: FORMAT, audience: $('#aud').value, narr: +$('#narr').value, prev_id: $('#prev').value || null, next_topic: $('#nexttopic').value, mode, lang: $('#lang') ? $('#lang').value : 'tr', topic: $('#mtitle').value, text: $('#mtext').value };
    $('#go').disabled = true;
    const sf = mode === 'konu' && $('#srcf') ? Array.from($('#srcf').files) : [];
    if (sf.length) { try { b.sources = await Kaynak.extractAll(sf, $('#srcst')); $('#srcst').textContent = '✓ ' + Kaynak.summary(b.sources); } catch (e) { toast(e.message, true); $('#go').disabled = false; return; } }
    const yf = mode === 'konu' && $('#yvid') && $('#yvid').files[0];
    if (yf) {   // video doğrudan depoya yüklenir (ilerleme gösterilir)
      if (yf.size > 500 * 1048576) { $('#go').disabled = false; return toast('Video en fazla 500 MB olmalı', true); }
      try {
        const tg = await api('/yorum/target', { method: 'POST', body: { name: yf.name, size: yf.size } });
        await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('PUT', tg.url); x.setRequestHeader('Content-Type', yf.type || 'video/mp4');
          x.upload.onprogress = e => { if (e.lengthComputable) $('#yvst').textContent = 'Yükleniyor… %' + Math.round(e.loaded / e.total * 100); };
          x.onload = () => x.status < 300 ? ok() : no(new Error('Video yüklenemedi: HTTP ' + x.status)); x.onerror = () => no(new Error('Video yüklenemedi (bağlantı)')); x.send(yf); });
        $('#yvst').textContent = '✓ Yüklendi'; b.yorum_path = tg.path; b.yorum_name = yf.name;
      } catch (e) { toast(e.message, true); $('#go').disabled = false; return; }
    }
    try { const r = await api('/projects', { method: 'POST', body: b }); location.hash = '#/p/' + r.id; }
    catch (e) { toast(e.message, true); $('#go').disabled = false; }
  };
}

/* ---------- sunucular ve ayarlar ---------- */
async function settingsView() {
  app.innerHTML = '<div class="row tight"><div class="spin"></div><span class="mute">ElevenLabs sesleri alınıyor…</span></div>';
  const S = await api('/settings'); const s = S.settings; const voices = S.voices || [];
  const vopts = cur => `<option value="">— ses seçin —</option>` + voices.map(v => `<option value="${esc(v.voice_id)}" ${v.voice_id === cur ? 'selected' : ''}>${esc(v.name)}${v.category && v.category !== 'premade' ? '' : ' (hazır ses)'}</option>`).join('') + (cur && !voices.some(v => v.voice_id === cur) ? `<option value="${esc(cur)}" selected>${esc(((S.vinfo || []).find(x => x && x.id === cur) || {}).name || cur)} (listede yok)</option>` : '');
  const rng = (id, label, v, min, max, step, help) => `<label>${label}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${v}"><div class="kv"><span>${help || ''}</span><b id="${id}_v">${v}</b></div>`;
  app.innerHTML = `
    <h1>Sunucular ve ayarlar</h1>
    ${S.ffmpeg === false ? '<div class="warn" style="margin-bottom:8px">Sunucuda ffmpeg henüz yok; birkaç dakika içinde otomatik kurulur. O zamana kadar konuşmalar örtüşmeden, sırayla birleştirilir.</div>' : ''}
    ${!S.key ? '<div class="warn">Sunucuda ELEVENLABS_API_KEY tanımlı değil; sesler listelenemiyor.</div>' : S.voices_error ? `<div class="warn">${esc(S.voices_error)}</div>` : ''}
    <div class="two" style="margin-top:14px">
      ${s.hosts.map((_, i) => `
        <div class="host">
          <div class="row tight" style="justify-content:space-between"><h3 style="color:${esc(s.hosts[i].color || '#e0a458')}">${i + 1}. ${s.hosts[i].kind === 'karakter' ? 'karakter' : s.hosts[i].kind === 'anlatici' ? 'anlatıcı' : 'konuşmacı'}</h3>
            <span class="row tight" style="gap:6px">${i >= 2 ? `<label class="switch small" style="margin:0"><input type="checkbox" id="hid${i}" ${s.hosts[i].hidden ? 'checked' : ''}> Gizle</label>` : ''}${i >= 2 && i === s.hosts.length - 1 ? '<button class="small danger" id="hdel">Sil</button>' : ''}</span></div>
          <div class="row tight"><div style="flex:1"><label>Adı</label><input id="n${i}" value="${esc(s.hosts[i].name)}"></div>
            <div style="flex:0 0 170px"><label>Türü</label><select id="k${i}">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${k === (s.hosts[i].kind || 'sunucu') ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
          <label>${s.hosts[i].kind === 'karakter' ? 'Kimdir? (Claude bu bilgiyle konuşturur)' : 'Rolü / tanımı (isteğe bağlı)'}</label><input id="r${i}" value="${esc(s.hosts[i].role || '')}" placeholder="${s.hosts[i].kind === 'karakter' ? 'Örn: II. Mehmed (Fatih Sultan Mehmet), Osmanlı padişahı, 1432–1481; kararlı, sabırlı, stratejist' : i === 0 ? 'Örn: sunucu / moderatör' : 'Örn: konuk uzman, otomotiv mühendisi'}">
          <label>ElevenLabs sesi</label><select id="v${i}">${vopts(s.hosts[i].voice_id)}</select>
          <p class="help" id="vm${i}"></p>
          <label>Video kartı görseli ve rengi</label>
          <div class="row tight" style="gap:10px"><div class="ph" style="width:64px;height:64px;border-radius:50%;background:${esc(s.hosts[i].color || '#e0a458')} center/cover;${S.photos && S.photos[i] ? `background-image:url('${esc(S.photos[i])}')` : ''}"></div>
            <input type="file" accept="image/*" id="ph${i}" hidden><button class="small" data-ph="${i}">Görsel yükle</button><a class="btn small" href="/kukla#h=${i}" title="Kukla animasyonu için çizgi film karakteri">🎭 Kukla</a>${S.photos && S.photos[i] ? `<button class="small danger" data-phrm="${i}">Kaldır</button>` : ''}
            <input type="color" id="c${i}" value="${esc(s.hosts[i].color || '#e0a458')}" style="width:52px;height:38px;padding:2px"></div>
          <p class="help">Fotoğraf ya da çizim (kare önerilir). Yüklenmezse renkli baş harf kullanılır.</p>
          ${rng('sp' + i, 'Konuşma hızı', s.hosts[i].speed, 0.7, 1.2, 0.05, 'Eleven v3 hız ayarını kullanmaz')}
          <div class="row tight" style="margin-top:10px"><button class="small" data-test="${i}">▶ Sesi dinle</button><audio id="a${i}" hidden controls></audio></div>
        </div>`).join('')}
    </div>
    ${s.hosts.length < 40 ? '<div class="row tight" style="margin-top:12px"><button id="hadd">+ Konuşmacı ekle</button><button id="cadd">🏛️ + Tarihî karakter ekle</button><span class="help">Karakterler kalıcıdır (Fatih, III. Vlad…); her birine ayrı ElevenLabs sesi atayın. Her bölümde kimlerin konuşacağını yeni bölüm ekranında seçersiniz. Kullanmadıklarınızı "Gizle" ile listeden saklayın.</span></div>' : ''}
    <div class="card" style="margin-top:14px">
      <div class="row">
        <div><label>Podcast adı (varsayılan)</label><input id="show" value="${esc(s.show || '')}"></div>
        <div><label>Ses ayarları</label><select id="vssrc"><option value="elevenlabs" ${(s.vs_source || 'elevenlabs') === 'elevenlabs' ? 'selected' : ''}>ElevenLabs'teki sesin kendi ayarları (önerilen — sitedeki gibi çıkar)</option><option value="panel" ${s.vs_source === 'panel' ? 'selected' : ''}>Bu paneldeki ayarlar (kararlılık, benzerlik, stil)</option></select>
          <p class="help">ElevenLabs sitesinde ses iyi ama burada farklıysa: ayar "kendi ayarları" olsun ve model, sitede kullandığınız modelle aynı olsun.</p></div>
        <div><label>Seslendirme yöntemi</label><select id="engine">${Object.entries(S.engines || {}).map(([k, v]) => `<option value="${k}" ${k === (s.engine || 'diyalog') ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select><p class="help" id="enghelp"></p></div>
      </div>
      <div class="row">
        <div><label>Ses modeli</label><select id="model">${Object.entries(S.models).map(([k, v]) => `<option value="${k}" ${k === s.model ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      </div>
      <div class="row">
        <div>${rng('gap', 'Konuşmalar arası boşluk (sn)', s.gap, 0, 1.5, 0.05)}</div>
        <div>${rng('stability', 'Kararlılık', s.stability, 0, 1, 0.05, 'düşük: daha duygulu · yüksek: daha düz')}</div>
      </div>
      <div class="row">
        <div>${rng('similarity', 'Sese benzerlik', s.similarity, 0, 1, 0.05, 'klon sesler için yüksek tutun')}</div>
        <div>${rng('style', 'Stil abartısı', s.style, 0, 1, 0.05, 'yüksek değer kararsızlaştırabilir')}</div>
      </div>
      <div class="row"><div><label>Sabit tohum (seed)</label><input id="seed" type="number" min="0" value="${+s.seed || 0}"><p class="help">Aynı sayı, aynı metinde benzer okuma verir; sesler beğenilmezse farklı bir sayı deneyin. 0 = varsayılan.</p></div><div></div></div>
      <p class="help">Diyalog yönteminde yalnızca Kararlılık kullanılır (Eleven v3: düşük = yaratıcı, orta = doğal, yüksek = sağlam/tutarlı). Ton kayıyorsa Kararlılığı 0,8 üstüne çıkarın.</p>
      <div class="bar"><button class="gold" id="save">Kaydet</button></div>
    </div>`;
  document.querySelectorAll('input[type=range]').forEach(r => r.oninput = () => { $('#' + r.id + '_v').textContent = r.value; });
  const syncEngine = () => { const v3 = /v3|v4/.test($('#model').value); const o = $('#engine').querySelector('option[value=diyalog]'); if (o) o.disabled = !v3; if (!v3 && $('#engine').value === 'diyalog') $('#engine').value = 'satir'; $('#enghelp').textContent = v3 ? '' : 'Diyalog yöntemi yalnızca Eleven v3 ile çalışır; bu modelde satır satır üretilir.'; };
  const MN = { eleven_multilingual_v2: 'Multilingual v2', eleven_v3: 'Eleven v3', eleven_turbo_v2_5: 'Turbo v2.5', eleven_flash_v2_5: 'Flash v2.5', eleven_multilingual_v1: 'Multilingual v1', eleven_turbo_v2: 'Turbo v2', eleven_flash_v2: 'Flash v2', eleven_monolingual_v1: 'English v1' };
  const vinfo = () => s.hosts.forEach((_, i) => {
    const el = $('#vm' + i); if (!el) return;
    const vi = (S.vinfo || [])[i]; const cur = $('#v' + i).value;
    const info = vi && vi.id === cur ? (vi.error ? `<span style="color:#e86a5a">⚠ Bu ses kimliğine API anahtarıyla erişilemiyor: ${esc(vi.error)}</span>` : `ElevenLabs'teki adı: <b>${esc(vi.name)}</b> · tür: ${esc(vi.category || '?')}${vi.owner === 'başka hesap' ? ' · <span style="color:#e8a25a">başka hesaba ait (kütüphane sesi)</span>' : ''}${vi.fine_tuning ? ' · eğitim: ' + esc(vi.fine_tuning) : ''}<br>`) : '';
    const v = voices.find(x => x.voice_id === cur) || (vi && vi.id === cur && !vi.error ? { category: vi.category, models: vi.models } : null);
    if (!v) { el.innerHTML = info || 'Listede hesabınızdaki kendi (klon) sesleriniz önce gelir.'; return; }
    const ms = v.models || [], mdl = $('#model').value;
    el.innerHTML = info + `Tür: ${esc(v.category || '?')}` + (ms.length ? ` · bu ses şu modeller için eğitilmiş: <b>${ms.map(m => esc(MN[m] || m)).join(', ')}</b>` + (ms.includes(mdl) ? '' : ` <span style="color:#e8a25a">⚠ seçili model (${esc(MN[mdl] || mdl)}) bunlardan değil; ses sitedekinden farklı çıkabilir</span>`) : '');
  });
  $('#model').onchange = () => { syncEngine(); vinfo(); }; syncEngine(); vinfo();
  s.hosts.forEach((_, i) => { const sel = $('#v' + i); if (sel) sel.addEventListener('change', vinfo); });
  const body = () => ({ show: $('#show').value, vs_source: $('#vssrc').value, engine: $('#engine').value, seed: +$('#seed').value || 0, model: $('#model').value, gap: +$('#gap').value, stability: +$('#stability').value, similarity: +$('#similarity').value, style: +$('#style').value, hosts: s.hosts.map((_, i) => ({ name: $('#n' + i).value, kind: $('#k' + i).value, hidden: !!($('#hid' + i) && $('#hid' + i).checked), role: $('#r' + i).value, voice_id: $('#v' + i).value, speed: +$('#sp' + i).value, color: $('#c' + i).value })) });
  $('#save').onclick = async () => { try { await api('/settings', { method: 'POST', body: body() }); toast('Kaydedildi'); } catch (e) { toast(e.message, true); } };
  const HC = ['#e0a458', '#7fa8d6', '#8fc28a', '#d98bb5', '#c9a0f0', '#e6d36b', '#e07a5f', '#81b29a', '#f2cc8f', '#9fa8da'];
  const addH = kind => async () => { const b = body(); const n = b.hosts.length; b.hosts.push({ name: kind === 'karakter' ? `Karakter ${n + 1}` : `Konuşmacı ${n + 1}`, kind, role: '', voice_id: '', speed: 1, color: HC[n % HC.length] }); try { await api('/settings', { method: 'POST', body: b }); await settingsView(); const el = $('#n' + n); if (el) { el.scrollIntoView({ block: 'center' }); el.select(); } } catch (e) { toast(e.message, true); } };
  const hadd = $('#hadd'); if (hadd) hadd.onclick = addH('sunucu'); const cadd = $('#cadd'); if (cadd) cadd.onclick = addH('karakter');
  const hdel = $('#hdel'); if (hdel) hdel.onclick = async () => { if (!confirm('Son konuşmacı silinsin mi? Bu konuşmacının geçtiği eski bölümler yeniden seslendirilemez.')) return; const b = body(); b.hosts.pop(); try { await api('/settings', { method: 'POST', body: b }); settingsView(); } catch (e) { toast(e.message, true); } };
  document.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => { const i = b.dataset.ph, inp = $('#ph' + i); inp.onchange = () => {
    const f = inp.files[0]; if (!f) return; if (f.size > 6e6) return toast('Görsel en fazla 6 MB olmalı', true);
    const rd = new FileReader(); rd.onload = async () => { try { await api('/settings', { method: 'POST', body: body() }); await api('/host-photo', { method: 'POST', body: { host: +i, data: rd.result } }); toast('Görsel yüklendi'); settingsView(); } catch (e) { toast(e.message, true); } }; rd.readAsDataURL(f);
  }; inp.click(); });
  document.querySelectorAll('[data-phrm]').forEach(b => b.onclick = async () => { try { await api('/host-photo', { method: 'POST', body: { host: +b.dataset.phrm, remove: true } }); settingsView(); } catch (e) { toast(e.message, true); } });
  document.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
    const i = +b.dataset.test; b.disabled = true; b.textContent = '…';
    try {
      await api('/settings', { method: 'POST', body: body() });
      const r = await fetch('/api/podcast/test-voice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ host: i, voice_id: $('#v' + i).value }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Hata ' + r.status);
      const a = $('#a' + i); a.src = URL.createObjectURL(await r.blob()); a.hidden = false; a.play();
    } catch (e) { toast(e.message, true); }
    b.disabled = false; b.textContent = '▶ Sesi dinle';
  });
}

/* ---------- bölüm ---------- */
let KAYIT = false, SKEC = false;
const EXN = { mutlu: 'mutlu', gururlu: 'gururlu', kizgin: 'kızgın', saskin: 'şaşkın', korkmus: 'korkmuş', uzgun: 'üzgün', terli: 'terli', utangac: 'utangaç', kizarmis: 'kıpkırmızı' };
const GEN = { isaret: 'işaret ediyor', el_salla: 'el sallıyor', eller_belde: 'eller belde', dusunme: 'düşünüyor', el_agizda: 'eli ağzında', omuz_silk: 'omuz silkiyor', sevinc: 'sevinçle kollar havada', yumruk: 'yumruk sallıyor', tutma: 'elindekini gösteriyor' };
const PRN = { cay: 'çay', kahve: 'kahve', telefon: 'telefon', kitap: 'kitap', anahtar: 'İngiliz anahtarı', canta: 'çanta', tesbih: 'tesbih', mikrofon: 'mikrofon', kalem: 'kalem', simit: 'simit' };
async function projectView(id) {
  const p = await api('/projects/' + id); CUR = p;
  const working = p.status === 'working', sc = p.script, hosts = p.hosts;
  const si = p.stage === 'video' ? 3 : STEPS.findIndex(s => s[0] === p.stage);
  const clips = (p.audio && p.audio.clips) || [];
  KAYIT = !!(p.audio && p.audio.engine === 'kayit'); SKEC = p.opts.format === 'skec';
  const lexTxt = sc ? (sc.lexicon || []).map(e => `${e.w} = ${e.say}`).join('\n') : '';
  app.innerHTML = `
    <div class="row" style="align-items:flex-end"><div><h1>${esc(p.title || p.topic)}</h1><p class="mute small">${esc(p.topic)}</p></div>
      <div style="flex:0 0 auto"><button class="small danger" id="del">Sil</button></div></div>
    <div class="steps">${STEPS.map(([k, n], i) => `<div class="step ${i < si ? 'done' : i === si ? 'cur' : ''}"><b>${i + 1}</b>${n}</div>`).join('')}</div>
    ${working ? `<div class="status"><div class="spin"></div><div>${esc(p.progress || 'Çalışıyor…')}</div></div>` : ''}
    ${p.status === 'error' ? `<div class="status error"><div><b>Hata:</b> ${esc(p.error)}</div><button class="small" id="retry" style="margin-left:auto">Tekrar dene</button></div>` : ''}
    ${!(p.audio && p.audio.engine === 'kayit') && p.opts.mode !== 'ses' && !hosts.every(h => h.ready) ? `<div class="warn" style="margin-bottom:12px">${hosts.filter(h => !h.ready).map(h => esc(h.name)).join(' ve ')} için ses seçilmemiş → <a href="#/ayarlar">Sunucular ve ayarlar</a></div>` : ''}
    ${p.audio && p.audio.url ? `
      <div class="card final" style="margin-bottom:14px">
        <h2>🎧 Bölüm hazır</h2>
        <div class="player"><audio controls preload="metadata" src="${esc(p.audio.url)}"></audio><a class="btn gold" href="${esc(p.audio.url)}" download target="_blank">⬇ MP3 indir</a></div>
        <p class="small mute" style="margin-top:8px">Süre ${dur(p.audio.sec)} · ${(p.audio.bytes / 1048576).toFixed(1)} MB · model ${esc(p.audio.model)}${p.audio.new_chars != null ? ` · son seslendirmede ${p.audio.new_chars.toLocaleString('tr')} karakter harcandı` : ''}${p.audio.engine === 'diyalog' ? ' · diyalog yöntemi' : ''}${p.audio.mixed ? (p.audio.engine === 'diyalog' ? ' · ses seviyesi eşitlendi' : ' · doğal geçişler ve kısa örtüşmeler uygulandı') : p.audio.mixed === false ? ' · <span style="color:var(--gold2)">sunucuda ffmpeg yok: konuşmalar sırayla eklendi, örtüşme yok</span>' : ''}</p>
        ${p.stage !== 'done' && p.stage !== 'video' && !working ? '<p class="warn small">Senaryo değişti: yeni hâli için tekrar "Seslendir"e basın (değişmeyen satırlar yeniden ücretlendirilmez).</p>' : ''}
      </div>` : ''}
    ${sc && !working ? `<details class="card" style="margin-bottom:14px"><summary><b>👥 Konuşmacılar ve roller</b> <span class="dim small">· ${(p.cast || []).map(i => esc((p.hosts[i] || {}).name || '?') + ((p.roles || {})[i] && (p.roles[i].key || p.roles[i].note) ? ' (' + esc(p.roles[i].key ? (p.role_list || {})[p.roles[i].key] : p.roles[i].note) + ')' : '')).join(', ')}</span></summary>
      ${(FORMAT = (p.opts && p.opts.format) || 'sohbet', castEditor(p.hosts, p.cast || [0, 1], p.roles || {}, p.role_list || {}))}
      <div class="row tight" style="margin-top:10px"><button class="small" id="rsave">Rolleri kaydet</button><button class="small gold" id="rrewrite">Kaydet ve Claude senaryoyu yeni rollere göre yeniden yazsın</button></div></details>` : ''}
    ${yorumCard(p, working)}
    ${p.audio && p.audio.url ? videoCard(p, working) : ''}
    ${sc ? `
      ${sc.summary ? `<div class="card" style="margin-bottom:14px"><label style="margin-top:0">Bölüm açıklaması</label><textarea id="summary" rows="3">${esc(sc.summary)}</textarea>
        ${sc.next_hook ? `<p class="small" style="margin:8px 0 0">🪝 <b>Sonraki bölüm kancası:</b> ${esc(sc.next_hook)}</p>` : ''}
        ${p.opts.prev ? `<p class="small mute" style="margin:6px 0 0">↩ Önceki bölümün devamı: ${esc(p.opts.prev.title)}</p>` : ''}
        ${sc.narr_share != null ? `<p class="small mute" style="margin:6px 0 0">Anlatıcı payı: %${Math.round(sc.narr_share * 100)}${p.opts.narr ? ' (hedef %' + Math.round(p.opts.narr * 100) + ')' : ''}</p>` : ''}</div>` : ''}
      ${sc.verified === false && p.opts.web !== false ? (p.opts.yorum ? '<div class="warn" style="margin-bottom:10px">Video yorumunda Claude videoya bakarak yazar, web araması yapmaz; videoda geçmeyen rakam ve bilgileri yayından önce kontrol edin.</div>' : '<div class="warn" style="margin-bottom:10px">Web araması kullanılamadı; güncel bilgileri yayından önce kontrol edin.</div>') : ''}
      ${sc.check && sc.check.length ? `<div class="warn" style="margin-bottom:10px"><b>Yayından önce doğrulayın:</b><ul style="margin:6px 0 0 18px;padding:0">${sc.check.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
      ${(p.opts.sources || []).length ? `<p class="small mute" style="margin:0 0 8px">📎 Kaynak belgeler: ${p.opts.sources.map(x => esc(x.name) + ' (' + x.pages + ' sayfa)').join(', ')}</p>` : ''}
      ${window.HookUI ? HookUI.card(p.hook, { first: sc.lines[0] && sc.lines[0].t, where: KAYIT ? 'Kaydın ilk cümlesi' : 'İlk konuşma', canUse: !working && !KAYIT, canBoost: !working && !KAYIT, note: KAYIT ? 'Bu bölüm ses kaydınızdan; açılışı değiştirmek için kaydı güçlü bir ilk cümleyle yeniden alabilirsiniz.' : '' }) : ''}
      <label>Bölüm başlığı</label><input id="title" value="${esc(sc.title || p.title || '')}" ${working ? 'disabled' : ''}>
      <h2 style="margin-top:18px">Senaryo <span class="small mute">· ${sc.lines.length} konuşma · ≈ ${p.est_min} dk · ≈ ${p.est_chars.toLocaleString('tr')} karakter</span></h2>
      <div id="lines">${sc.lines.map((l, i) => lineRow(l, i, hosts, clips[i], working, p.stage, (p.spoken || [])[i])).join('')}</div>
      ${working || KAYIT ? '' : '<button class="small" id="addEnd">+ Konuşma ekle</button>'}
      ${KAYIT ? '<p class="help">Bu bölüm ses kaydınızdan yazıya döküldü. Yazım hatalarını ve konuşanı düzeltip <b>Kaydet</b>\'e basabilirsiniz (altyazı buna göre değişir); ses aynı kalır, satır eklenip silinmez.</p>' : ''}
      <details style="margin-top:16px" open><summary>Telaffuz sözlüğü (${(sc.lexicon || []).length})</summary>
        <p class="help">Her satıra <code>Yazılış = Okunuş</code> yazın. Örn: <code>OBC = O-Be-Ce</code>, <code>T10X = Te on İks</code>, <code>kW = kilovat</code>. Metinde yazılış kalır, ses okunuşu söyler. Sayılar zaten yazıyla okunur.</p>
        <textarea id="lex" rows="6" ${working ? 'disabled' : ''}>${esc(lexTxt)}</textarea>
        ${working ? '' : '<div class="row tight" style="margin-top:6px"><button class="small" id="lexrun">🔤 Telaffuzu Claude kontrol etsin</button><span class="help">Yabancı adları (Vlahovic → Vlahoviç) ve kısaltmaları bulup sözlüğe ekler. Seslendirmeden önce yeni ad varsa bu kontrol kendiliğinden yapılır.</span></div>'}</details>
      ${sc.sources && sc.sources.length ? `<details style="margin-top:10px"><summary>Kaynaklar (${sc.sources.length})</summary><ul class="src small">${sc.sources.map(s => `<li>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title)}</li>`).join('')}</ul></details>` : ''}
      ${working ? '' : KAYIT ? `<div class="bar"><button id="txt">⬇ Metni indir (.txt)</button><button class="gold" id="save">Kaydet</button></div>` : `
        <div class="card" style="margin-top:16px;border-color:#6b4e2a">
          <h3 style="margin-bottom:4px">✨ Doğal sohbete çevir</h3>
          <p class="small mute" style="margin:0 0 6px">Claude bilgileri değiştirmeden konuşmayı gerçek bir sohbete çevirir: kısa tepkiler ("Hı hı.", "Vay be."), ara sıra "yani / şey", hızlı atışmalar, kısa araya girmeler ve hafif mizah.</p>
          <label class="switch" style="margin:6px 0"><input type="checkbox" id="ntags" ${p.v3 ? 'checked' : ''}> Gülme, kıkırdama, iç çekme sesleri ekle ${p.v3 ? '' : '<span class="dim">(Ayarlar\'da Eleven v3 modeli seçilmeli)</span>'}</label>
          <div class="row tight"><button class="small gold" id="natural">✨ Doğallaştır</button></div></div>
        <div class="card" style="margin-top:16px"><label style="margin-top:0">Claude'dan değişiklik isteyin</label>
          <textarea id="fb" rows="2" placeholder="Örn: Girişi kısalt, Onur daha çok soru sorsun, sonuna dinleyiciye bir soru ekle."></textarea>
          <div class="row tight" style="margin-top:8px"><button class="small" id="rescript">Claude düzeltsin</button></div></div>
        <div class="bar">
          <button id="txt">⬇ Metni indir (.txt)</button>
          <button id="txtsay" title="Sesin okuyacağı hâli: kısaltmalar ve sayılar Türkçe okunuşuyla (ElevenLabs Studio'ya yapıştırmak için)">🔊 Seslendirme metni (.txt)</button>
          <button id="save">Kaydet</button>
          <button class="gold" id="voice">🎙️ ${p.audio && p.audio.path ? 'Yeniden seslendir' : 'Seslendir'} (≈ ${p.est_chars.toLocaleString('tr')} karakter)</button>
        </div>`}
    ` : ''}`;
  bindProject(p);
  if (working) pollTimer = setTimeout(render, 4000);
}

function yorumCard(p, working) {
  const y = p.opts && p.opts.yorum; if (!y) return '';
  const T = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const n = (p.script && p.script.lines.length) || 0;
  return `<div class="card" style="margin-bottom:14px">
    <h2>🎬 Yorumlanan video</h2>
    <div class="row" style="gap:14px;align-items:flex-start;flex-wrap:wrap">
      ${p.yorum_url ? `<video src="${esc(p.yorum_url)}" controls preload="metadata" style="width:320px;max-width:100%;border-radius:10px;background:#000"></video>` : ''}
      <div style="flex:1;min-width:260px">
        <p class="small mute" style="margin-top:0">${esc(y.name || 'video')}${y.sec ? ' · ' + T(y.sec) : ''}${y.transcript ? ' · konuşma dökümü çıkarıldı' : y.sec ? ' · konuşma dökümü yok' + (y.tnote ? ' (' + esc(y.tnote) + ')' : '') : ''}</p>
        ${y.segs && y.segs.length ? `<label class="small dim">Oynatılacak parçalar (satır no: parça o satırdan ÖNCE oynar; süreler saniye)</label>
        <div id="ysegs">${y.segs.map((s, k) => `<div class="row tight" style="gap:6px;align-items:center;margin-top:4px" data-ys="${k}">
          <span class="small" style="min-width:18px">${k + 1}.</span>
          <label class="small dim" style="margin:0">satır</label><input type="number" min="1" max="${n + 1}" value="${s.before + 1}" data-f="before" style="width:64px">
          <input type="number" step="0.5" min="0" value="${s.from}" data-f="from" style="width:74px"><span class="small">–</span><input type="number" step="0.5" min="0" value="${s.to}" data-f="to" style="width:74px">
          <span class="small dim">${esc(s.what || '')}</span><button class="small danger" data-ysdel="${k}">✕</button></div>`).join('')}</div>
        <div class="row tight" style="gap:8px;margin-top:8px"><button class="small" id="ysadd">+ Parça</button><button class="small gold" id="yssave" ${working ? 'disabled' : ''}>Parçaları kaydet</button></div>
        <p class="help">Video yalnızca <b>Kukla animasyonu</b> tarzında gösterilir; diğer tarzlarda ve MP3'te yalnızca konuşmalar yer alır.</p>` : '<p class="small dim">Parçalar senaryo yazılınca belirlenir.</p>'}
      </div>
    </div></div>`;
}

function videoCard(p, working) {
  const v = p.video || {}; const files = v.files || {}; const fm = (p.opts.video && p.opts.video.formats) || ['yatay', 'dikey'];
  const segs = v.segments || [];
  return `<div class="card" style="margin-bottom:14px">
    <h2>🎬 Video</h2>
    ${!p.audio.timed ? '<p class="warn small">Bu bölümün konuşma zamanları kayıtlı değil. Videonun sesi takip etmesi için önce bir kez <b>Yeniden seslendir</b>\'e basın.</p>' : ''}
    ${Object.keys(files).length ? `<div class="vids">${['yatay', 'dikey'].filter(f => files[f]).map(f => `<div class="vid ${f}"><video controls preload="metadata" poster="${esc(files[f].cover_url || '')}" src="${esc(files[f].video_url)}"></video>
      <div class="row tight small" style="margin-top:6px"><a class="btn small gold" href="${esc(files[f].video_url)}" download target="_blank">⬇ ${f === 'yatay' ? '16:9 YouTube' : '9:16 Shorts/Reels'} (${files[f].mb} MB)</a><a class="btn small" href="${esc(files[f].cover_url)}" target="_blank">Kapak</a></div></div>`).join('')}</div>` : '<p class="small mute">Eray ve Onur\'un kartları, konuşan tarafta ses dalgası, kelime kelime akan altyazı ve konuya göre değişen grafiklerle (madde listesi, rakam, çubuk grafik, karşılaştırma, adım akışı) video üretilir; maddeler konuşmada söylendikleri anda gelir. Render GitHub Actions\'ta yapılır (4 dakikalık bölüm ≈ 5–10 dk).</p>'}
    ${segs.length ? `<details style="margin-top:10px"><summary>Ara görseller (${segs.length})</summary><ol class="small">${segs.map(x => `<li>${esc(x.title)} <span class="dim">· ${x.from + 1}. konuşmadan itibaren${x.gtype ? ' · grafik: ' + ({ list: 'madde listesi', stat: 'büyük rakam', bars: 'çubuk grafik', compare: 'karşılaştırma', steps: 'adım akışı', quote: 'alıntı' }[x.gtype] || x.gtype) : ''}${x.has_img ? ' · fal.ai görseli' : ''}${x.has_svg ? ' · Claude çizimi' : ''}${x.err ? ' · görsel çizilemedi' : ''}</span></li>`).join('')}</ol></details>` : ''}
    ${working ? '' : `<label style="margin-top:10px">Video tarzı</label>
      <select id="vtheme">${Object.entries(p.themes || {}).map(([k, n]) => `<option value="${k}" ${k === ((p.opts.video && p.opts.video.theme) || v.theme || (p.opts.yorum || p.opts.format === 'hikaye' || p.opts.format === 'skec' || p.opts.mode === 'ses' ? 'kukla' : 'izometrik')) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <p class="help" id="vthelp"></p>
      <div id="kbox" style="display:none;margin-top:8px" class="card">
        <div class="row tight" style="gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:8px">
          <div style="min-width:260px"><label class="small dim">Anlatım</label><select id="kmode">${[['sohbet', '🎙️ Sohbet: sunucular stüdyoda konuşur'], ['hikaye', '📖 Hikâye: her cümle ayrı sahne (Claude canlandırır)']].map(([k, n]) => `<option value="${k}" ${k === ((p.opts.video && p.opts.video.kukla_mode) || (p.audio && p.audio.engine === 'kayit' || p.opts.format === 'hikaye' || p.opts.format === 'skec' ? 'hikaye' : 'sohbet')) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <div style="min-width:220px"><label class="small dim">Görsel tarz (renk, doku, film efekti)</label><select id="ktarz">${window.TARZLAR ? TARZLAR.STYLES.filter(x => x.kukla).map(x => `<option value="${x.id}" ${x.id === ((p.opts.video && p.opts.video.kukla_tarz) || 'varsayilan') ? 'selected' : ''} title="${esc(x.aciklama)}">${esc(x.ad)}</option>`).join('') : '<option value="varsayilan">Varsayılan</option>'}</select></div>
          <div style="min-width:220px"><label class="small dim">Altyazı stili</label><select id="kcapst">${[['cumle', 'Cümle (2 satır, vurgu sarı)'], ['kelime', 'Kelime kelime (ortada büyük, konuşan etiketi)']].map(([k, n]) => `<option value="${k}" ${k === ((p.opts.video && p.opts.video.kukla_cap) || (p.opts.format === 'skec' ? 'kelime' : 'cumle')) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <div style="min-width:200px"><label class="small dim">Ekran</label><select id="kfmt">${[['dikey', '📱 Dikey 9:16 (Shorts, Reels)'], ['yatay', '🖥️ Yatay 16:9 (YouTube)']].map(([k, n]) => `<option value="${k}" ${k === ((p.opts.video && p.opts.video.kukla_format) || (p.audio && p.audio.engine === 'kayit' || p.opts.format === 'hikaye' || p.opts.format === 'skec' ? 'dikey' : 'yatay')) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        </div>
        <p class="help" id="kmhelp" style="margin:0 0 8px"></p>
        <div class="row tight" style="gap:12px;align-items:flex-end;flex-wrap:wrap">
          <div style="min-width:220px" id="kbgbox"><label class="small dim">Arka plan</label><select id="kbg">${Object.entries({ otomatik: '🎬 Senaryoya göre değişsin (Claude seçer)', ...(p.kukla_bgs || {}), gorsel: 'Kendi görselim (tek arka plan)' }).map(([k, n]) => `<option value="${k}" ${k === ((p.opts.video && p.opts.video.kukla_bg) || 'otomatik') ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
          <span id="kbgup" style="display:none"><input type="file" id="kbgf" accept="image/*" hidden><button class="small" id="kbgbtn">${p.kukla_bg_url ? 'Görseli değiştir' : 'Arka plan görseli yükle'}</button>${p.kukla_bg_url ? ` <a class="small" href="${esc(p.kukla_bg_url)}" target="_blank">yüklü görsel</a>` : ''}</span>
          <div id="knewbox" style="min-width:220px"><label class="small dim">Uygun mekân yoksa</label><select id="knew">${[['ucretsiz', 'Yenisini üret (ücretsiz)'], ['fal', 'Yenisini üret (kaliteli, fal ≈ 0,08 $)'], ['yok', 'Üretme, en yakını seç']].map(([k, n]) => `<option value="${k}" ${k === ((p.opts.video && p.opts.video.kukla_new) || 'ucretsiz') ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
          <label class="switch" style="margin:0"><input type="checkbox" id="kcap" ${!(p.opts.video && p.opts.video.captions === false) ? 'checked' : ''}> Altyazı</label>
          <a class="btn small" href="/kukla" target="_blank">🎭 Karakterleri düzenle</a>
        </div>
        ${p.video && p.video.kukla_story ? `<details id="kstory" style="margin-top:10px"><summary class="small">📖 Claude'un sahne planı: ${p.video.kukla_story.shots.length} çekim · ${p.video.kukla_story.cast.map(c => esc(c.name)).join(', ')}</summary>
          <ol class="small" style="margin:6px 0 0 18px;padding:0">${p.video.kukla_story.shots.map(x => { const nm = i => esc((p.video.kukla_story.cast[i] || {}).name || '?'); const ex = Object.entries(x.expr || {}).map(([i, v]) => nm(i) + ': ' + (EXN[v] || v)), ge = Object.entries(x.gesture || {}).map(([i, v]) => nm(i) + ': ' + (GEN[v] || v)), pr = Object.entries(x.prop || {}).map(([i, v]) => nm(i) + ' elinde ' + (PRN[v] || v));
            return `<li>${String(Math.floor(x.t / 60)).padStart(2, '0')}:${String(Math.floor(x.t % 60)).padStart(2, '0')} · <b>${({ genis: 'Geniş', yakin: 'Yakın', detay: 'Detay' })[x.shot]}</b> · ${esc((p.kukla_bgs || {})[x.bg] || x.bg)} · ${x.chars.map(nm).join(', ')}${x.move !== 'yok' ? ' · yürüyor' : ''}${[...ex, ...ge, ...pr].length ? ' <span class="dim">(' + [...ex, ...ge, ...pr].join('; ') + ')</span>' : ''}</li>`; }).join('')}</ol>
          <button class="small" id="kreplan" style="margin-top:8px">🔁 Claude sahneleri yeniden planlasın ve videoyu oluştursun</button></details>` : ''}
        ${p.video && p.video.kukla_plan ? `<div id="kplan" style="margin-top:10px"><label class="small dim">Claude'un seçtiği mekânlar (değiştirip kaydedin, sonra videoyu yeniden oluşturun)</label>
          ${p.video.kukla_plan.map((x, k) => `<div class="row tight" style="gap:8px;align-items:center;margin-top:4px"><span class="small" style="min-width:110px">${String(Math.floor(x.t / 60)).padStart(2, '0')}:${String(x.t % 60).padStart(2, '0')} · satır ${x.from + 1}</span><select data-kp="${k}" style="max-width:220px">${Object.entries({ ...(p.kukla_bgs || {}), ...(p.kukla_bg_url ? { gorsel: 'Kendi görselim' } : {}) }).map(([a, n]) => `<option value="${a}" ${a === x.bg ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select><span class="small dim">${esc(x.why || '')}</span></div>`).join('')}
          <button class="small" id="kpsave" style="margin-top:8px">Mekânları kaydet</button></div>` : ''}
        <p class="small mute" style="margin:8px 0 0">${(p.hosts || []).map((h, k) => (p.cast || []).includes(k) ? `${esc(h.name)}: ${p.kukla_ready && p.kukla_ready[k] ? '✓ karakteri hazır' : 'karakteri yok (örnek karakter kullanılır)'}` : '').filter(Boolean).join(' · ')}. Sohbette en fazla 4 karakter; hikâyede Claude kişileri kendisi tasarlar ya da kayıtlı karakterlerinizi kullanır. Render GitHub Actions'ta, ücretsiz (4 dakikalık bölüm ≈ 8–15 dk).</p>
      </div>
      <div class="row tight" style="margin-top:10px;gap:14px">
      <label class="switch" style="margin:0"><input type="checkbox" id="vf_yatay" ${fm.includes('yatay') ? 'checked' : ''}> 16:9 yatay</label>
      <label class="switch" style="margin:0"><input type="checkbox" id="vf_dikey" ${fm.includes('dikey') ? 'checked' : ''}> 9:16 dikey</label>
      <label class="switch" style="margin:0"><input type="checkbox" id="vimg" ${!(p.opts.video && p.opts.video.images === false) ? 'checked' : ''}> Sahne görselleri</label></div>
      <div class="modes">
        <div class="mode free"><b>🆓 Ücretsiz</b><span>Sahneleri Claude vektör çizim (SVG) olarak çizer; grafikler, altyazı ve tüm animasyonlar dahil. Ek ücret yok (Claude aboneliğiniz ve GitHub Actions).</span>
          <button class="gold" id="mkfree" ${p.audio.timed ? '' : 'disabled'}>🎬 Ücretsiz video oluştur</button></div>
        <div class="mode paid"><b>💳 Ücretli (fal.ai)</b><span>Sahneler fal.ai ile fotoğraf/3D render kalitesinde çizilir; aynı nesne aşama aşama değişebilir. Tahmini maliyet: <b id="vcost">—</b></span>
          <button id="mkpaid" ${p.audio.timed && p.fal ? '' : 'disabled'}>💳 Ücretli video oluştur</button>${p.fal ? '' : '<span class="dim small">fal.ai anahtarı (FAL_KEY) tanımlı değil</span>'}</div>
      </div>
      ${segs.length ? '<div class="row tight" style="margin-top:8px"><button class="small" id="replan">Sahneleri yeniden planla</button></div>' : ''}`}
  </div>`;
}

function lineRow(l, i, hosts, clip, working, stage, spoken) {
  const dis = working ? 'disabled' : '';
  return `<div class="ln" data-i="${i}" style="border-left:4px solid ${esc((hosts[l.h] && hosts[l.h].color) || '#e0a458')}">
    <div class="no">${i + 1}</div>
    <div class="who"><select data-k="h" ${dis}>${hosts.map((h, k) => `<option value="${k}" ${k === l.h ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select>
      <select data-k="p" class="pace" title="Bu konuşma nasıl başlasın?" ${dis}>${Object.entries(PACE).map(([k, v]) => `<option value="${k}" ${k === (l.p || 'n') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div><textarea data-k="t" rows="${Math.min(6, Math.max(2, Math.ceil(l.t.length / 95)))}" ${dis}>${esc(l.t)}</textarea>${spoken && spoken !== l.t ? `<div class="say" title="Sesin okuyacağı biçim">🔊 ${esc(spoken)}</div>` : ''}
      ${SKEC || l.ic || l.tag || l.b ? `<div class="row tight small" style="gap:8px;margin-top:6px;flex-wrap:wrap;align-items:center"><label style="display:flex;gap:5px;align-items:center;margin:0"><input type="checkbox" data-k="ic" style="width:auto" ${l.ic ? 'checked' : ''} ${dis}> 💭 İç ses</label><input data-k="tag" value="${esc(l.tag || '')}" placeholder="Ekran etiketi (PATRON / PATRONUN İÇİ)" style="width:220px;padding:5px 8px;font-size:12px" ${dis}><input data-k="b" value="${esc(l.b || '')}" placeholder="Balon: ? / %30 / kalp" title="Düşünce balonu: ? ! … , en fazla 6 karakter yazı ya da simge: kalp, makas, para, saat, ampul, kilit, yildiz, kafatasi, ates, uyku, yemek, ev, araba" style="width:150px;padding:5px 8px;font-size:12px" ${dis}></div>` : ''}</div>
    <div class="acts">
      ${clip && clip.url ? `<button data-a="play" data-url="${esc(clip.url)}" title="Bu satırı dinle">▶</button>` : ''}
      ${!working && !KAYIT && stage === 'done' && (clip || (CUR && CUR.audio && CUR.audio.engine === 'diyalog')) ? `<button data-a="revoice" title="${clip ? 'Bu satırı' : 'Bu satırın bulunduğu bölümü'} yeniden seslendir">↻</button>` : ''}
      ${working || KAYIT ? '' : `<button data-a="add" title="Altına konuşma ekle">+</button><button data-a="rm" title="Sil" class="danger">×</button>`}
    </div>
  </div>`;
}

function collect() {
  const lines = [...document.querySelectorAll('#lines .ln')].map(r => { const o = { h: +r.querySelector('[data-k=h]').value, p: r.querySelector('[data-k=p]').value, t: r.querySelector('[data-k=t]').value.trim() };
    const ic = r.querySelector('[data-k=ic]'), tg = r.querySelector('[data-k=tag]'), b = r.querySelector('[data-k=b]');
    if (ic && ic.checked) o.ic = true; if (tg && tg.value.trim()) o.tag = tg.value.trim(); if (b && b.value.trim()) o.b = b.value.trim(); return o; }).filter(l => l.t);
  const lexicon = ($('#lex') ? $('#lex').value : '').split('\n').map(s => s.split('=')).filter(a => a.length >= 2 && a[0].trim() && a.slice(1).join('=').trim()).map(a => ({ w: a[0].trim(), say: a.slice(1).join('=').trim() }));
  return { title: $('#title') ? $('#title').value.trim() : '', summary: $('#summary') ? $('#summary').value.trim() : (CUR.script.summary || ''), lines, lexicon };
}
async function act(action, extra = {}) { return api(`/projects/${CUR.id}/action`, { method: 'POST', body: { action, ...extra } }); }

function bindProject(p) {
  const on = (sel, fn) => { const el = $(sel); if (el) el.onclick = fn; };
  on('#del', async () => { if (!confirm('Bu bölüm ve tüm ses dosyaları silinsin mi?')) return; await act('delete'); location.hash = '#/'; });
  on('#retry', async () => { try { await act('retry'); render(); } catch (e) { toast(e.message, true); } });
  on('#save', async () => { try { await act('save', { script: collect() }); toast('Kaydedildi'); render(); } catch (e) { toast(e.message, true); } });
  if (window.HookUI) HookUI.bind(document, {
    onUse: async (k, btn) => { const alt = p.hook.alts[k]; const ta = document.querySelector('#lines .ln [data-k=t]'); if (!alt || !ta) return; btn.disabled = true; ta.value = alt.t;
      try { await act('save', { script: collect() }); toast('Açılış değişti; ilk konuşmanın sesi yeniden üretilecek'); render(); } catch (e) { toast(e.message, true); btn.disabled = false; } },
    onBoost: async btn => { btn.disabled = true; try { await act('save', { script: collect() }); await act('guclendir'); render(); } catch (e) { toast(e.message, true); btn.disabled = false; } },
  });
  on('#voice', async () => {
    const hs = p.hosts.filter(h => !h.ready); if (hs.length) return toast(hs.map(h => h.name).join(' ve ') + ' için önce Ayarlar\'dan ses seçin', true);
    try { await act('save', { script: collect() }); await act('voice'); render(); } catch (e) { toast(e.message, true); }
  });
  on('#natural', async () => { try { await act('save', { script: collect() }); await act('naturalize', { tags: $('#ntags').checked, extra: $('#fb') ? $('#fb').value.trim() : '' }); render(); } catch (e) { toast(e.message, true); } });
  on('#rescript', async () => { const fb = $('#fb').value.trim(); if (!fb) return toast('Ne değişsin, yazın', true); try { await act('save', { script: collect() }); await act('rescript', { feedback: fb }); render(); } catch (e) { toast(e.message, true); } });
  on('#txt', () => {
    const sc = collect(); const names = p.hosts.map(h => h.name.toLocaleUpperCase('tr'));
    const txt = (sc.title ? sc.title + '\n\n' : '') + sc.lines.map(l => `${names[l.h]}: ${l.t}`).join('\n\n') + '\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' })); a.download = (sc.title || 'podcast').replace(/[\\/:*?"<>|]+/g, '').slice(0, 60) + '.txt'; a.click();
  });
  const est = () => {   // ücretli tahmini: sahne sayısı × görsel ücreti (planlanmışsa gerçek sahne sayısı)
    const th = $('#vtheme') ? $('#vtheme').value : 'studyo', v = p.video || {};
    const n = v.segments && v.segments.length && v.theme === th ? v.segments.length : Math.max(4, Math.round((p.audio.sec || 240) / (th === 'studyo' ? 30 : 9)));
    return { n, usd: n * 0.035 };
  };
  const upCost = () => { const e = est(); if ($('#vcost')) $('#vcost').textContent = `≈ ${e.usd.toFixed(2).replace('.', ',')} $ (${e.n} sahne × ≈ 0,035 $)`; };
  const mkv = (mode, replan) => async () => {
    const isK = $('#vtheme') && $('#vtheme').value === 'kukla';
    const formats = isK ? [$('#kfmt').value] : ['yatay', 'dikey'].filter(f => $('#vf_' + f) && $('#vf_' + f).checked); if (!formats.length) return toast('En az bir format seçin', true);
    const imgs = !!($('#vimg') && $('#vimg').checked);
    if (mode === 'ucretli' && imgs) { const e = est(); if (!confirm(`Ücretli video: fal.ai ile ${e.n} kadar sahne görseli çizilecek, tahmini maliyet ≈ ${e.usd.toFixed(2)} $. Devam edilsin mi?`)) return; }
    const th = $('#vtheme') ? $('#vtheme').value : 'studyo';
    try { await act('video', { formats, images: imgs, mode, theme: th, replan, kukla_bg: $('#kbg') ? $('#kbg').value : undefined, captions: $('#kcap') ? $('#kcap').checked : true, kukla_new: $('#knew') ? $('#knew').value : undefined, kukla_mode: $('#kmode') ? $('#kmode').value : undefined, kukla_cap: $('#kcapst') ? $('#kcapst').value : undefined, kukla_tarz: $('#ktarz') ? $('#ktarz').value : undefined, kukla_format: $('#kfmt') ? $('#kfmt').value : undefined }); render(); } catch (e) { toast(e.message, true); }
  };
  on('#mkfree', mkv('ucretsiz', false)); on('#mkpaid', mkv('ucretli', false)); on('#replan', mkv((p.opts.video && p.opts.video.mode) || 'ucretsiz', true)); on('#kreplan', mkv('ucretsiz', true));
  const TH = { studyo: 'Sunucu kartları + grafik paneli; konuşan sunucu öne çıkar.', izometrik: 'Örnekteki apartman videosu gibi: tam ekran 3D izometrik maket sahneleri (aynı nesne aşama aşama değişir), üstte sabit iki satır başlık, lacivert bilgi kartları, ortada sarı vurgulu kısa altyazı.', cizgi: 'Örnekteki uçak videosu gibi: kâğıt kesik çizgi film sahneleri, krem kâğıt başlık kartı ve bilgi kartları, tırnaklı yazı.', arayuz: 'Örnekteki ev yatırımı videosu gibi: koyu turkuaz arayüz zemini, parlayan çerçeveli bilgi kartları, rakam ve akışlarla anlatım. Görselsiz de güzel durur (fotoğrafı kapatabilirsiniz).' };
  TH.kukla = 'Konuşmacılar, Kukla Stüdyosu\'nda tasarladığınız çizgi film karakterleri olarak sahnede durur; konuşan karakterin dudakları sese göre hareket eder (Rhubarb), göz kırpar, jest yapar; kamera konuşana yaklaşır, kelime kelime altyazı akar. Tamamen ücretsiz.';
  const vt = $('#vtheme'); if (vt) { const up = () => { $('#vthelp').textContent = TH[vt.value] || ''; upCost(); const k = vt.value === 'kukla'; if ($('#kbox')) $('#kbox').style.display = k ? '' : 'none'; document.querySelectorAll('.modes .paid, #vimg, #vf_dikey, #vf_yatay').forEach(el => { const w = el.closest('label') || el; w.style.display = k ? 'none' : ''; }); }; vt.onchange = up; up(); }
  const kbg = $('#kbg'); if (kbg) { const u = () => { const hk = $('#kmode') && $('#kmode').value === 'hikaye'; $('#kbgbox').style.display = hk ? 'none' : ''; $('#kbgup').style.display = !hk && ['gorsel', 'otomatik'].includes(kbg.value) ? '' : 'none'; if ($('#kplan')) $('#kplan').style.display = !hk && kbg.value === 'otomatik' ? '' : 'none'; if ($('#kstory')) $('#kstory').style.display = hk ? '' : 'none'; if ($('#knewbox')) $('#knewbox').style.display = hk || kbg.value === 'otomatik' ? '' : 'none';
    $('#kmhelp').textContent = hk ? 'Claude her cümleyi bir çekime çevirir: mekân, sahnedeki kişiler, ifade (şaşkın, terli, kıpkırmızı…), jest, eldeki nesne ve geniş / yakın / detay plan. Uygun mekân yoksa yenisini üretip kütüphaneye ekler. Vurgu kelimeleri altyazıda sarı olur.' : 'Sunucular stüdyoda yan yana durur, konuşan yakın planda gösterilir.'; }; kbg.onchange = u; if ($('#kmode')) $('#kmode').onchange = u; u(); }
  const ysRead = () => [...document.querySelectorAll('[data-ys]')].map(r => ({ before: (+r.querySelector('[data-f=before]').value || 1) - 1, from: +r.querySelector('[data-f=from]').value, to: +r.querySelector('[data-f=to]').value, what: (p.opts.yorum.segs[+r.dataset.ys] || {}).what || '' }));
  on('#yssave', async () => { try { await act('yorum_segs', { segs: ysRead() }); toast('Parçalar kaydedildi; videoyu yeniden oluşturun'); render(); } catch (e) { toast(e.message, true); } });
  on('#ysadd', async () => { const s = ysRead(); const last = s[s.length - 1] || { before: 0, to: 0 }; s.push({ before: Math.min(((p.script && p.script.lines.length) || 1), last.before + 3), from: last.to, to: Math.min(p.opts.yorum.sec || last.to + 10, last.to + 10), what: '' }); try { await act('yorum_segs', { segs: s }); render(); } catch (e) { toast(e.message, true); } });
  document.querySelectorAll('[data-ysdel]').forEach(b => b.onclick = async () => { const s = ysRead(); s.splice(+b.dataset.ysdel, 1); try { await act('yorum_segs', { segs: s }); render(); } catch (e) { toast(e.message, true); } });
  on('#kpsave', async () => { const bgs = [...document.querySelectorAll('[data-kp]')].map(el => el.value); try { await act('kukla_plan', { bgs }); toast('Mekânlar kaydedildi; videoyu yeniden oluşturun'); render(); } catch (e) { toast(e.message, true); } });
  on('#kbgbtn', () => $('#kbgf').click());
  if ($('#kbgf')) $('#kbgf').onchange = () => { const f = $('#kbgf').files[0]; if (!f) return; if (f.size > 9e6) return toast('Görsel en fazla 9 MB olmalı', true); const rd = new FileReader(); rd.onload = async () => { try { await api(`/projects/${CUR.id}/kukla-bg`, { method: 'POST', body: { data: rd.result } }); toast('Arka plan yüklendi'); render(); } catch (e) { toast(e.message, true); } }; rd.readAsDataURL(f); };
  bindCast();
  const saveRoles = rewrite => async () => { const { cast, roles } = collectCast(); if (cast.length < 2) return toast('En az iki konuşmacı seçin', true); try { if (rewrite) await act('save', { script: collect() }); await act('roles', { cast, roles, rewrite }); toast(rewrite ? 'Claude yeniden yazıyor' : 'Roller kaydedildi'); render(); } catch (e) { toast(e.message, true); } };
  on('#rsave', saveRoles(false)); on('#rrewrite', saveRoles(true));
  on('#lexrun', async () => { try { await act('save', { script: collect() }); await act('telaffuz'); render(); } catch (e) { toast(e.message, true); } });
  on('#txtsay', async () => {
    try { await act('save', { script: collect() }); } catch (e) { return toast(e.message, true); }
    const q = await api('/projects/' + p.id); const names = q.hosts.map(h => h.name.toLocaleUpperCase('tr'));
    const txt = q.script.lines.map((l, i) => `${names[l.h]}: ${q.spoken[i] || l.t}`).join('\n\n') + '\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' })); a.download = (q.script.title || 'podcast').replace(/[\\/:*?"<>|]+/g, '').slice(0, 60) + ' · seslendirme.txt'; a.click();
  });
  on('#addEnd', () => addLine(document.querySelectorAll('#lines .ln').length - 1));
  const box = $('#lines'); if (!box) return;
  box.addEventListener('change', e => { if (e.target.dataset.k === 'h') { const r = e.target.closest('.ln'); const h = p.hosts[+e.target.value]; r.style.borderLeftColor = (h && h.color) || '#e0a458'; } });
  box.addEventListener('click', async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const r = b.closest('.ln'), i = +r.dataset.i;
    if (b.dataset.a === 'rm') { r.remove(); renumber(); }
    if (b.dataset.a === 'add') addLine([...box.children].indexOf(r));
    if (b.dataset.a === 'play') { const au = window._au || (window._au = new Audio()); if (!au.paused && au._u === b.dataset.url) { au.pause(); return; } au.src = b.dataset.url; au._u = b.dataset.url; au.play(); }
    if (b.dataset.a === 'revoice') { try { await act('save', { script: collect() }); await act('line', { i }); render(); } catch (err) { toast(err.message, true); } }
  });
}
function addLine(afterIdx) {
  const box = $('#lines'); const rows = [...box.children]; const prev = rows[afterIdx];
  const cast = CUR.cast && CUR.cast.length ? CUR.cast : [0, 1]; const ph = prev ? +prev.querySelector('[data-k=h]').value : cast[cast.length - 1];
  const h = cast[(cast.indexOf(ph) + 1) % cast.length];
  const tmp = document.createElement('div'); tmp.innerHTML = lineRow({ h, p: 'h', t: '' }, 0, CUR.hosts, null, false, '');
  const el = tmp.firstElementChild; if (prev) prev.after(el); else box.appendChild(el);
  renumber(); el.querySelector('textarea').focus();
}
function renumber() { document.querySelectorAll('#lines .ln').forEach((r, k) => { r.dataset.i = k; r.querySelector('.no').textContent = k + 1; }); }

render();
