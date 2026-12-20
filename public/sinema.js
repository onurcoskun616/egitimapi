// Eğitim Stüdyosu — Sinematik film modülü arayüzü (yalnızca yönetici, bağımlılıksız)
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let pollTimer = null;

function mediaUp(s) {
  if (s.card) return '';
  return `<div style="margin-top:6px"><label class="btn small" style="margin:0;color:var(--ink)">⬆ ${s.upload ? 'Başka klip / görsel yükle' : 'Kendi klibimi / görselimi yükle'}<input type="file" data-sup="${s.n}" accept="video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp" hidden></label>${s.upload ? `<div class="dim small" style="margin-top:4px">${s.upload === 'video' ? '🎞 Yüklenen klip' : '🖼 Yüklenen görsel (durağan kare, kamera kaydırmasıyla)'}</div>` : ''}</div>`;
}
function bindMediaUp(p, el) {
  el.querySelectorAll('[data-sup]').forEach(inp => inp.onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    toast(`Plan ${inp.dataset.sup} yükleniyor (${(f.size / 1048576).toFixed(1)} MB)…`);
    try { await api(`/projects/${p.id}/scenes/${inp.dataset.sup}/media`, { method: 'POST', body: f, headers: { 'Content-Type': f.type || 'video/mp4' } }); toast('Yüklendi'); projectView(p.id, true); }
    catch (er) { toast(er.message, true); }
  });
}
// Doğrulama ajanı sonuçları: her bilgi için hüküm, açıklama, düzeltme ve kaynaklar
function factBox(p) {
  const s = p.script || {}, fc = p.opts.factcheck, checks = s.check || [];
  if (!checks.length && !fc) return '';
  const B = { dogru: ['✓ Doğru', '#3f9d5a'], kismen: ['≈ Kısmen doğru', '#d9a13b'], yanlis: ['✗ Yanlış', '#d0584f'], belirsiz: ['? Belirsiz', '#8a8a8a'] };
  const row = x => { const [t, c] = B[x.verdict] || B.belirsiz; return `<li style="margin-bottom:8px"><div>${esc(x.claim)}</div><div class="small"><b style="color:${c}">${t}</b>${x.note ? ' — ' + esc(x.note) : ''}</div>${x.fix ? `<div class="small" style="color:var(--gold)">Öneri: ${esc(x.fix)}</div>` : ''}${(x.sources || []).length ? `<div class="dim small">${x.sources.map(u => `<a href="${esc(u.url)}" target="_blank" rel="noopener">${esc(u.title)}</a>`).join(' · ')}</div>` : ''}</li>`; };
  if (!fc || fc.error) return `<div class="warn"><b>Doğrulanması gereken bilgiler:</b><ul style="margin:6px 0 0;padding-left:18px">${checks.map(c => `<li>${esc(c)}</li>`).join('')}</ul>${fc && fc.error ? `<div class="err small">Doğrulama ajanı çalışamadı: ${esc(fc.error)}</div>` : ''}<div class="row tight" style="margin-top:8px"><button class="small" id="fcGo" type="button">🔎 Doğrulama ajanını çalıştır</button></div></div>`;
  const all = [...(fc.items || []), ...(fc.extra || [])], bad = all.filter(x => x.verdict !== 'dogru');
  const cnt = k => all.filter(x => x.verdict === k).length;
  return `<div class="warn"><b>🔎 Doğrulama ajanı</b> <span class="small">${cnt('dogru')} doğru · ${cnt('kismen')} kısmen · ${cnt('yanlis')} yanlış · ${cnt('belirsiz')} belirsiz</span>
    <ul style="margin:8px 0 0;padding-left:18px">${(fc.items || []).map(row).join('')}</ul>
    ${(fc.extra || []).length ? `<div class="small" style="margin-top:6px"><b>Listede olmayan, ajanın bulduğu hatalar:</b></div><ul style="margin:6px 0 0;padding-left:18px">${fc.extra.map(row).join('')}</ul>` : ''}
    <div class="row tight" style="margin-top:8px;flex-wrap:wrap;gap:8px">${bad.some(x => x.fix || x.note) ? `<button class="small gold" id="fcFix" type="button">Bulguları senaryoya işlet</button>` : ''}<button class="small" id="fcGo" type="button">Yeniden doğrula</button></div></div>`;
}
function monoInfo(m) { const w = (m || []).map(x => x.text || '').join(' ').split(/\s+/).filter(Boolean).length; return w ? `<b>${w} kelime ≈ ${Math.round(w / 1.95)} sn</b>` : ''; }
// Filmde konuşanlar: anlatıcı + sözü olan karakterler (radyo hariç); filme özel ses ve varsayılan açıklaması
function speakersOf(p) {
  const cnt = {}; (p.scenes || []).filter(s => (s.narration || '').trim()).forEach(s => { const c = (p.characters || []).find(c => c.id === s.speaker); const k = s.speaker === 'radyo' ? null : c ? c.id : 'anlatici'; if (k) cnt[k] = (cnt[k] || 0) + 1; });
  const out = [];
  if (cnt.anlatici) out.push({ id: 'anlatici', name: 'Anlatıcı', lines: cnt.anlatici, cur: p.opts.narrator_voice || '', def: 'Ayarlardaki anlatıcı sesi' });
  (p.characters || []).filter(c => cnt[c.id]).forEach(c => out.push({ id: c.id, name: c.name || c.id, lines: cnt[c.id], cur: ((p.opts.char_voices || {})[c.id]) || '', def: c.voice ? `Ayarlardaki “${c.voice}” sesi` : 'Anlatıcı sesi' }));
  return out;
}
const speaksUI = s => !!(s.voice && s.speaker && s.speaker !== 'anlatici' && s.speaker !== 'radyo' && (s.chars || []).includes(s.speaker));
async function api(path, opts = {}) {
  const r = await fetch('/api/sinema' + path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, body: opts.body && typeof opts.body !== 'string' && !(opts.body instanceof Blob) ? JSON.stringify(opts.body) : opts.body });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) { toLogin(); throw new Error('Yönetici girişi gerekli'); }
  if (!r.ok) throw new Error(j.error || 'Hata ' + r.status);
  return j;
}
function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => t.hidden = true, bad ? 6000 : 2800); }
function route(h) { if (location.hash !== h) location.hash = h; else render(); }
window.addEventListener('hashchange', render);
function toLogin() { location.href = '/#/giris?r=' + encodeURIComponent('#/yonetim'); }
let ME_OK = false;

async function render() {
  clearTimeout(pollTimer);
  const h = location.hash || '#/';
  if (!ME_OK) { const me = await fetch('/api/me').then(r => r.ok ? r.json() : {}).catch(() => ({})); if (!me.user || me.user.role !== 'admin') return toLogin(); ME_OK = true; $('#top').hidden = false; }
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', (a.dataset.nav === 'list' && h === '#/') || (a.dataset.nav === 'panel' && h === '#/ayarlar') || (a.dataset.nav === 'new' && h === '#/yeni') || (a.dataset.nav === 'research' && (h.startsWith('#/arastirma') || h.startsWith('#/a/')))));
  try {
    if (h === '#/yeni') return await newView();
    if (h === '#/ayarlar') return await panelView();
    if (h === '#/arastirma') return await researchList();
    if (h === '#/arastirma/yeni') return await researchNew();
    if (h.startsWith('#/a/')) return await researchView(h.slice(4));
    if (h.startsWith('#/p/')) return await projectView(h.slice(4));
    return await listView();
  } catch (e) { app.innerHTML = `<div class="card err">${esc(e.message)}</div>`; }
}


/* ---------- proje listesi ---------- */
const STAGE_TR = { script: 'Senaryo', chars: 'Karakterler', board: 'Sahne planı', frames: 'Sahne kareleri', audio: 'Ses ve müzik', videos: 'Video klipler', edit: 'Kurgu', done: 'Tamamlandı' };
function badge(p) {
  if (p.stage === 'done') return '<span class="badge done">Tamamlandı</span>';
  if (p.status === 'working') return `<span class="badge working">${STAGE_TR[p.stage]} · hazırlanıyor</span>`;
  if (p.status === 'error') return `<span class="badge error">${STAGE_TR[p.stage]} · hata</span>`;
  return `<span class="badge">${STAGE_TR[p.stage]} · onay bekliyor</span>`;
}
async function listView() {
  app.innerHTML = '<div class="spin"></div>';
  const list = await api('/projects');
  app.innerHTML = `<div class="row" style="margin-bottom:18px"><div><h1>Sinematik filmler</h1><p class="mute">Her proje bir video. Kartlara tıklayıp kaldığınız aşamadan devam edin.</p></div><div style="flex:0"><a class="btn gold" href="#/yeni">+ Yeni film</a></div></div>
  ${list.length ? `<div class="grid">${list.map(p => `<a class="card proj" href="#/p/${p.id}"><div class="th" style="${p.thumb ? `background-image:url('${esc(p.thumb)}')` : ''}">${p.thumb ? '' : '🎬'}</div><div class="bd"><h3>${esc(p.title || p.topic)}</h3>${badge(p)} <span class="dim small">${new Date(p.created_at).toLocaleDateString('tr-TR')}</span></div></a>`).join('')}</div>`
    : `<div class="card empty"><h2>Henüz film yok</h2><p class="mute">Bağlantılar (fal.ai, ElevenLabs, GitHub, Claude) eğitim platformuyla ortaktır. Model seçimleri için <a href="#/ayarlar">Ayarlar</a>.</p><a class="btn gold" href="#/yeni">İlk filmi başlat</a></div>`}`;
}

/* ---------- yeni video ---------- */
function chipGroup(name, items, val) { return `<div class="chips" data-chips="${name}">${items.map(([v, t]) => `<span class="chip ${v == val ? 'on' : ''}" data-v="${v}">${t}</span>`).join('')}</div>`; }
function bindChips() { document.querySelectorAll('[data-chips]').forEach(g => g.onclick = e => { const c = e.target.closest('.chip'); if (!c) return; g.querySelectorAll('.chip').forEach(x => x.classList.remove('on')); c.classList.add('on'); }); }
const chipVal = n => document.querySelector(`[data-chips="${n}"] .chip.on`)?.dataset.v;
const LOOKS_UI = [['', 'Gerçekçi'], ['karikatur', 'Gerçekçi karikatür (komedi)'], ['masal', 'Masal çizimi (düz 2B, sıcak renkler)'], ['duz_cizgi', 'Düz çizgi film (webçizgi)'], ['anime', 'Çizgi film (2B)'], ['cizgi_roman', 'Çizgi roman'], ['sulu_boya', 'Suluboya'], ['animasyon', '3B animasyon'], ['oyun3d', 'Oyun karakteri 3B (yaşam simülasyonu)'], ['gravur', 'Eski gravür']];
let lookTimer = null;
async function loadLookSamples() {
  clearTimeout(lookTimer);
  try {
    const r = await api('/look-samples');
    for (const [k, url] of Object.entries(r.samples || {})) { const box = document.querySelector(`[data-lk="${k}"]`); if (box && url && !box.querySelector('img')) box.innerHTML = `<img src="${esc(url)}" alt="" loading="lazy">`; }
    if (r.generating && document.querySelector('[data-lk]')) lookTimer = setTimeout(loadLookSamples, 15000);
  } catch {}
}
function newView() {
  app.innerHTML = `<h1>Yeni film</h1><p class="mute">Sadece konuyu yazın. Senaryo, karakterler, sahne planı, görseller, videolar, müzik ve kurgu sırayla hazırlanır; her aşamada onayınız istenir (isterseniz tam otomatik).</p>
  <form class="card" id="f" style="max-width:760px">
    <label data-keep>Kaynak</label>${chipGroup('src', [['konu', 'Konudan yaz (senaryoyu Claude yazar)'], ['ses', 'Ses kaydından (anlatımı canlandır)'], ['anlatici', 'Anlatıcı önce (önce anlatım ve ses, kurgu sese göre)'], ['hazir', 'Hazır senaryo (kendi planlarım ve kliplerim)']], 'konu')}
    <div id="nkBox" style="display:none;margin-bottom:10px"><label>Anlatıcı</label>${chipGroup('nkind', [['tanik', 'Olayın tanığı (birinci ağızdan: "Adım Ömer, Beyazıt\'ta kaşıkçıyım…")'], ['belgesel', 'Belgesel dış ses (üçüncü ağızdan)'], ['sen', '"Sen" anlatımlı hiciv (hayat portresi: "Araban Volvo XC90…")'], ['kissa', 'Kıssadan hisse (kısa hikâye + ders, fon müziği, sarı vurgulu altyazı)']], 'tanik')}
      <div id="kissaBox" style="display:none;margin-top:8px"><div class="row" style="display:flex;gap:8px"><div style="flex:1"><label>Kanal adı (kapanış kartı)</label><input id="kHandle" placeholder="@kanaladi"></div><div style="flex:1"><label>Seri adı (isteğe bağlı)</label><input id="kSeries" placeholder="Olayın Aslı"></div></div><div class="dim small">Sonda koyu bir kapanış kartı çıkar: seri adı, kanal adı, Beğen · Kaydet · Paylaş.</div></div><div class="dim small">Claude önce filmin tamamını tek parça anlatım olarak yazar; onayladığınızda anlatım tek seferde seslendirilir, sahneler ve kesmeler bu sese göre kurulur.</div></div>
    <div id="readyBox" data-keep style="display:none;margin-bottom:10px"><div class="dim small" style="margin-bottom:6px">Planları kendiniz yazın; Claude senaryo yazmaz, görüntü ya da video üretilmez. Her satır bir plan, alanlar <b>|</b> ile ayrılır: süre, <b>KART</b> (siyah ekran) ya da <b>DURAĞAN</b> (görsel + kamera kaydırması), ne göründüğü, <b>Anlatım:</b>, <b>Ses:</b> (efekt, İngilizce), <b>Yazı:</b> (ekran yazısı, <b>//</b> yeni satır), <b>Damga:</b> (sol üstte zaman/yer, ör. <i>15 HAZİRAN 1826 · ŞAFAK // Etmeydanı</i>). <b>Müzik:</b> satırı müzik tarifidir. Film oluşunca her plana kendi klibinizi (MP4) ya da görselinizi yüklersiniz; anlatım, efekt, müzik ve kurguyu stüdyo yapar.</div>
      <textarea id="readyText" rows="12" placeholder="Müzik: Cinematic historical trailer, low strings and war drums, building tension
4 sn | KART | Ses: distant cannon shot and waves
5 sn | Liman, şafak; filo | Anlatım: 1798. Bir general doğuya yelken açtı. | Ses: waves, seagulls
2 sn | DURAĞAN | Generalin yüzü | Anlatım: Bir adam.
5 sn | KART | Yazı: FİLMİN ADI // Yakında"></textarea></div>
    <div id="srcBox" style="display:none;margin-bottom:10px"><div class="dim small" style="margin-bottom:6px">Birinin bir olayı anlattığı ses ya da video kaydını yükleyin (MP3, M4A, WAV, MP4; en fazla ~200 MB). Kayıt yazıya dökülür, anlatılan her cümle sırayla çizilir; filmin sesi kaydın kendisidir, altyazı sözlerle eş zamanlı çıkar. Başkasına ait kaydı yalnızca izniyle kullanın.</div>
      <input type="file" id="srcFile" accept="audio/*,video/mp4"><label class="switch" style="margin-top:6px"><input type="checkbox" id="srcMusic"> Arkaya hafif fon müziği ekle</label></div>
    <label id="topicLbl" data-keep>Konu / anlatılacak olay</label>
    <textarea id="topic" data-keep rows="4" placeholder="Örnek: 27 Aralık 1919'da Mustafa Kemal'in Heyet-i Temsiliye ile Ankara'ya gelişi; Dikmen sırtlarında halkın karşılaması, zeybek gösterisi, Hacı Bayram Camii önünde çocuklarla karşılaşma."></textarea>
    <label>Süre</label>${chipGroup('duration', [[30, '30 sn'], [60, '1 dk'], [90, '1,5 dk'], [120, '2 dk'], [180, '3 dk']], 90)}
    <label>Üretim</label>${chipGroup('uretim', [['standart', 'Standart (Nano Banana Pro görsel + Kling video, ücretli)'], ['ucretsiz', 'Ücretsiz taslak (ücretsiz görsel + kamera hareketi, video üretilmez)']], 'standart')}
    <div class="dim small" style="margin:-4px 0 10px">Ücretsiz taslakta görseller Cloudflare/Pollinations FLUX ile bedava üretilir, her plan kurguda yavaş kamera hareketiyle canlanır. Karakter tutarlılığı ve kalite standarda göre düşüktür; senaryo, anlatım ve kurguyu denemek için idealdir. Anlatım ve müzik ElevenLabs kredisi kullanır.</div>
    <label data-keep>Format</label>${chipGroup('aspect', [['1:1', 'Kare 1:1 (Instagram)'], ['16:9', 'Yatay 16:9 (YouTube)'], ['9:16', 'Dikey 9:16 (Reels / Shorts)']], '1:1')}
    <label>Ton</label>${chipGroup('tone', [['duygusal, epik tarih draması', 'Duygusal tarih draması'], ['belgesel, sakin ve bilgilendirici', 'Belgesel'], ['destansı, coşkulu', 'Destansı'], ['merak uyandıran, gizemli', 'Merak uyandıran'], ['tanıtım filmi: çağdaş, sıcak, umut dolu; doğal ışık, gerçek ve samimi insan anları, akıcı kamera hareketleri', 'Tanıtım filmi'], ['belgesel drama: sessiz, ağır tempolu, duygusal; simge nesneler, sıradan insanların tepkileri ve gerçek belgelerle anlatım', 'Belgesel drama'], ['iğneleyici, eğlenceli hiciv; tatlı-sert gözlem komedisi', 'Hiciv / gözlem komedisi']], 'duygusal, epik tarih draması')}
    <label>Görsel dil</label><div class="dim small" style="margin-bottom:6px">Örnek görseller aynı sahnenin her tarzda nasıl görüneceğini gösterir.</div>
    <div class="chips looks" data-chips="look">${LOOKS_UI.map(([v, t]) => `<span class="chip look ${v === '' ? 'on' : ''}" data-v="${v}"><span class="lk-img" data-lk="${v || 'gercekci'}"><span class="dim small">Örnek hazırlanıyor…</span></span><span class="lk-t">${t}</span></span>`).join('')}</div>
    <label>Hareket</label>${chipGroup('motion', [['video', 'Video klipler (canlı hareket)'], ['karma', 'Karma: karakterli planlar video, diğerleri durağan (yarı fiyat)'], ['kamera', 'Durağan kare + kamera kaydırması (en ucuz)']], 'video')}
    <label>Kurgu temposu</label>${chipGroup('tempo', [['uzun', 'Uzun planlar (az ve ağır akan planlar)'], ['dengeli', 'Dengeli'], ['hizli', 'Hızlı kesmeler']], 'dengeli')}
    <label class="switch"><input type="checkbox" id="narration"> Seslendirme ekle: dış ses, karakter replikleri, radyo anonsları (ElevenLabs)</label>
    <label class="switch"><input type="checkbox" id="bridge"> Sonunda günümüze bağla (ör. "Dedemin babası o sabah on yaşındaymış")</label>
    <label>Seri: önceki bir filmin karakterlerini kullan (isteğe bağlı)</label>
    <div class="dim small" style="margin-bottom:6px">Aynı sunucularla yeni bölüm yapıyorsanız seçin; karakterler önceki filmdeki çizimleriyle aynen gelir.</div>
    <select id="fromId"><option value="">— yok —</option></select>
    <div id="fromChars" class="row tight" style="flex-wrap:wrap;gap:10px;margin:8px 0 12px"></div>
    <label>Kendi karakterleriniz (isteğe bağlı)</label>
    <div class="dim small" style="margin-bottom:6px">Bir kişinin fotoğrafını ya da bir çizimi yükleyin; yapay zekâ onu tanınır biçimde filmin görsel diline göre yeniden çizer ve her sahnede aynı karakter olarak kullanır (ör. serinin sabit sunucuları). Başkasının fotoğrafını yalnızca izniyle kullanın. En fazla 6.</div>
    <input type="file" id="castFiles" accept="image/jpeg,image/png,image/webp" multiple>
    <div id="castList" class="stack" style="margin:8px 0 12px"></div>
    <label>Kendi mekân görselleriniz (isteğe bağlı)</label>
    <div class="dim small" style="margin-bottom:6px">Okul, bina ya da işletmenizin fotoğraf veya çizimleri. Film bu mekânlarda geçer; yapay zekâ mekânı aynen koruyup içine insanları yerleştirir, üzerindeki ölçü ve etiket yazılarını siler. En fazla 8 görsel.</div>
    <input type="file" id="placeFiles" accept="image/jpeg,image/png,image/webp" multiple>
    <div id="placeList" class="stack" style="margin:8px 0 12px"></div>
    <label>Ek istekler (isteğe bağlı)</label><textarea id="notes" rows="2" placeholder="Örnek: kış mevsimi, gün batımı ışığı; sonunda bayraklı çocuklar olsun; ekranda tarih yazsın."></textarea>
    <label class="switch"><input type="checkbox" id="auto"> Tam otomatik: onay beklemeden sonuna kadar ilerle</label>
    <div class="row tight" data-keep style="margin-top:16px"><button class="gold" id="go">Başlat →</button><span class="dim small" id="goHint">İlk adımda Claude senaryoyu yazar (1–3 dk).</span></div>
  </form>`;
  bindChips(); loadLookSamples();
  const readySync = () => {
    const h = chipVal('src') === 'hazir';
    if (h && !$('#f').dataset.rdAspect) { $('#f').dataset.rdAspect = 1; document.querySelectorAll('[data-chips="aspect"] .chip').forEach(c => c.classList.toggle('on', c.dataset.v === '16:9')); }
    [...$('#f').children].forEach(x => { if (x.dataset.keep !== undefined || x.matches('[data-chips="src"],[data-chips="aspect"]')) return; if (h) { if (x.dataset.hid === undefined) x.dataset.hid = x.style.display || ''; x.style.display = 'none'; } else if (x.dataset.hid !== undefined) { x.style.display = x.dataset.hid; delete x.dataset.hid; } });
    $('#readyBox').style.display = h ? '' : 'none';
    if (h) { $('#topicLbl').textContent = 'Film adı'; $('#topic').rows = 1; $('#goHint').textContent = 'Film plan listesiyle açılır; sonra her plana klip ya da görsel yüklersiniz.'; }
    else { $('#topic').rows = 4; $('#goHint').textContent = 'İlk adımda Claude senaryoyu yazar (1–3 dk).'; }
  };
  const srcSync = () => { if ($('#nkBox')) $('#nkBox').style.display = chipVal('src') === 'anlatici' ? '' : 'none'; const r = chipVal('src') === 'ses'; $('#srcBox').style.display = r ? '' : 'none'; $('#topicLbl').textContent = r ? 'Kısa açıklama (isteğe bağlı: kim anlatıyor, nerede geçiyor)' : 'Konu / anlatılacak olay'; document.querySelectorAll('[data-chips="duration"],[data-chips="tempo"]').forEach(x => { x.style.opacity = r ? .4 : 1; x.style.pointerEvents = r ? 'none' : ''; }); };
  // "Sen" anlatımlı hiciv seçilince bu türün olağan ayarları önerilir (dikey, oyun karakteri 3B, karma hareket, hiciv tonu, 2 dk)
  const pick = (g, v) => { const el = document.querySelector(`[data-chips="${g}"] .chip[data-v="${v}"]`); if (!el) return; el.parentNode.querySelectorAll('.chip').forEach(x => x.classList.remove('on')); el.classList.add('on'); };
  const nk = document.querySelector('[data-chips="nkind"]');
  if (nk) nk.addEventListener('click', () => setTimeout(() => { if ($('#kissaBox')) $('#kissaBox').style.display = chipVal('nkind') === 'kissa' ? '' : 'none';
    if (chipVal('nkind') === 'kissa') { pick('aspect', '9:16'); pick('look', 'masal'); pick('motion', 'kamera'); pick('duration', 90);
      if (!$('#topic').value.trim()) $('#topic').placeholder = 'Örnek: Aslan bile sirkte gösteri yaparken kurt neden boyun eğmez? (özgürlük ve karakter üzerine bir kıssa)';
      toast('Kıssa için önerilen ayarlar seçildi: dikey, masal çizimi, durağan kare + kamera kaydırması, 1,5 dk'); return; }
    if (chipVal('nkind') !== 'sen') return; pick('aspect', '9:16'); pick('look', 'oyun3d'); pick('motion', 'karma'); pick('tone', 'iğneleyici, eğlenceli hiciv; tatlı-sert gözlem komedisi'); pick('duration', 120);
    if (!$('#topic').value.trim()) $('#topic').placeholder = 'Örnek: Göktürk\'te yaşayan, Instagram\'da her şeyi paylaşan, iki çocuklu bir ev hanımının bir günü; organik kurye, pet kliniği, çocuk doğum günü, Cup of Joy\'da sabah kahvesi.';
    toast('Hiciv için önerilen ayarlar seçildi: dikey, oyun karakteri 3B, karma hareket, 2 dk'); }));
  document.querySelector('[data-chips="src"]').addEventListener('click', () => setTimeout(() => { readySync(); srcSync(); if (chipVal('src') === 'hazir') readySync(); }));
  let placeFiles = [];
  const drawPlaces = () => { $('#placeList').innerHTML = placeFiles.map((f, i) => `<div class="card" style="display:flex;gap:10px;align-items:flex-start;padding:10px"><img src="${f.url}" style="width:110px;height:74px;object-fit:cover;border-radius:6px">
      <div style="flex:1"><input data-pn="${i}" value="${esc(f.name)}" placeholder="Mekân adı (ör. Koridor)"><input data-pd="${i}" value="${esc(f.desc)}" placeholder="Kısa açıklama (ör. derslik koridoru, dolaplar, tavanda yuvarlak ışıklar)" style="margin-top:6px"></div>
      <button type="button" class="small" data-px="${i}">Kaldır</button></div>`).join('');
    document.querySelectorAll('[data-pn]').forEach(x => x.oninput = () => placeFiles[+x.dataset.pn].name = x.value);
    document.querySelectorAll('[data-pd]').forEach(x => x.oninput = () => placeFiles[+x.dataset.pd].desc = x.value);
    document.querySelectorAll('[data-px]').forEach(x => x.onclick = () => { placeFiles.splice(+x.dataset.px, 1); drawPlaces(); }); };
  let FILMS = [];
  api('/projects').then(list => { FILMS = list.filter(f => (f.characters || []).length); $('#fromId').innerHTML = '<option value="">— yok —</option>' + FILMS.map(f => `<option value="${esc(f.id)}">${esc(f.title || f.topic)} (${f.characters.length} karakter)</option>`).join(''); }).catch(() => {});
  $('#fromId').onchange = () => { const f = FILMS.find(f => f.id === $('#fromId').value); $('#fromChars').innerHTML = f ? f.characters.map(c => `<label style="display:flex;flex-direction:column;align-items:center;gap:4px;cursor:pointer;width:96px"><img src="${esc(c.image)}" style="width:80px;height:80px;object-fit:cover;border-radius:8px"><span class="small"><input type="checkbox" data-fc="${esc(c.id)}" checked> ${esc(c.name)}</span></label>`).join('') : ''; };
  let castFiles = [];
  const drawCast = () => { $('#castList').innerHTML = castFiles.map((f, i) => `<div class="card" style="display:flex;gap:10px;align-items:flex-start;padding:10px"><img src="${f.url}" style="width:74px;height:74px;object-fit:cover;border-radius:6px">
      <div style="flex:1"><input data-cn="${i}" value="${esc(f.name)}" placeholder="Karakter adı (ör. Dayı)"><input data-cd="${i}" value="${esc(f.desc)}" placeholder="Kısa tanım (ör. bilge, esprili anlatıcı; kürk şapka, yeşil palto)" style="margin-top:6px"></div>
      <button type="button" class="small" data-cx="${i}">Kaldır</button></div>`).join('');
    document.querySelectorAll('[data-cn]').forEach(x => x.oninput = () => castFiles[+x.dataset.cn].name = x.value);
    document.querySelectorAll('[data-cd]').forEach(x => x.oninput = () => castFiles[+x.dataset.cd].desc = x.value);
    document.querySelectorAll('[data-cx]').forEach(x => x.onclick = () => { castFiles.splice(+x.dataset.cx, 1); drawCast(); }); };
  $('#castFiles').onchange = e => { for (const f of e.target.files) if (castFiles.length < 6) castFiles.push({ file: f, url: URL.createObjectURL(f), name: `Karakter ${castFiles.length + 1}`, desc: '' }); e.target.value = ''; drawCast(); };
  $('#placeFiles').onchange = e => { for (const f of e.target.files) if (placeFiles.length < 8) placeFiles.push({ file: f, url: URL.createObjectURL(f), name: `Mekân ${placeFiles.length + 1}`, desc: '' }); e.target.value = ''; drawPlaces(); };
  $('#f').onsubmit = async e => {
    e.preventDefault(); $('#go').disabled = true;
    try {
      if (chipVal('src') === 'hazir') {
        if (!$('#readyText').value.trim()) throw new Error('Plan listesini yazın');
        const p = await api('/projects', { method: 'POST', body: { ready_text: $('#readyText').value, topic: $('#topic').value, aspect: chipVal('aspect') } });
        return route('#/p/' + p.id);
      }
      const cast = [];
      for (let i = 0; i < castFiles.length; i++) { toast(`Karakter görseli yükleniyor (${i + 1}/${castFiles.length})…`); const f = castFiles[i]; const r = await api('/upload', { method: 'POST', body: f.file, headers: { 'Content-Type': f.file.type || 'image/jpeg' } }); cast.push({ path: r.path, name: f.name, desc: f.desc }); }
      const places = [];
      for (let i = 0; i < placeFiles.length; i++) { toast(`Mekân görseli yükleniyor (${i + 1}/${placeFiles.length})…`); const f = placeFiles[i]; const r = await api('/upload', { method: 'POST', body: f.file, headers: { 'Content-Type': f.file.type || 'image/jpeg' } }); places.push({ path: r.path, name: f.name, desc: f.desc }); }
      let source_audio = null;
      if (chipVal('src') === 'ses') {
        const f = $('#srcFile').files[0]; if (!f) throw new Error('Ses ya da video kaydını seçin');
        toast(`Kayıt yükleniyor (${(f.size / 1048576).toFixed(1)} MB)…`);
        const r = await api('/upload', { method: 'POST', body: f, headers: { 'Content-Type': f.type || 'audio/mpeg' } }); source_audio = r.path;
      }
      const p = await api('/projects', { method: 'POST', body: { source_audio, music: $('#srcMusic').checked, cast, places, from_id: $('#fromId').value || null, from_chars: [...document.querySelectorAll('[data-fc]:checked')].map(x => x.dataset.fc), topic: $('#topic').value, duration: +chipVal('duration'), aspect: chipVal('aspect'), tone: chipVal('tone'), free: chipVal('uretim') === 'ucretsiz', voice_first: chipVal('src') === 'anlatici' ? chipVal('nkind') : null, handle: ($('#kHandle') || {}).value || '', series: ($('#kSeries') || {}).value || '', narration: $('#narration').checked || chipVal('src') === 'anlatici', bridge: $('#bridge').checked, tempo: chipVal('tempo'), look: chipVal('look'), motion: chipVal('motion'), notes: $('#notes').value, auto: $('#auto').checked } });
      route('#/p/' + p.id);
    } catch (er) { toast(er.message, true); $('#go').disabled = false; }
  };
}

/* ---------- proje ---------- */
let P = null; // açık proje
async function act(body, okMsg) {
  try { await api(`/projects/${P.id}/action`, { method: 'POST', body }); if (okMsg) toast(okMsg); projectView(P.id, true); }
  catch (e) { toast(e.message, true); }
}
async function projectView(id, quiet) {
  clearTimeout(pollTimer);
  if (!quiet) app.innerHTML = '<div class="spin"></div>';
  const keepScroll = window.scrollY;
  // Düzenleme yapılıyorsa (odak bir alandaysa) yeniden çizme
  const focused = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && app.contains(document.activeElement);
  const p = await api('/projects/' + id);
  const changed = !P || P.id !== p.id || JSON.stringify(P) !== JSON.stringify(p);
  P = p;
  if (changed && !(focused && p.status !== 'working')) {
    const pl = (p.opts && p.opts.places) || [];
    app.innerHTML = header(p) + (pl.length ? `<div class="row tight" style="gap:8px;margin:0 0 12px;flex-wrap:wrap">${pl.map(m => `<div title="${esc(m.desc || '')}" style="width:120px"><img src="${esc(m.url || '')}" style="width:120px;height:80px;object-fit:cover;border-radius:6px"><div class="dim small">${esc(m.id)} · ${esc(m.name)}</div></div>`).join('')}</div>` : '') + statusBox(p) + `<div id="stage"></div>`;
    STAGE_VIEW[p.stage](p, $('#stage'));
    bindHeader(p);
    if (quiet) window.scrollTo(0, keepScroll);
  }
  if (p.status === 'working' || p.running) pollTimer = setTimeout(() => location.hash === '#/p/' + id && projectView(id, true), 3000);
}
function header(p) {
  const cur = p.stages.findIndex(s => s.k === p.stage);
  return `<div class="row"><div><a class="small" href="#/">← Filmler</a><h1 style="margin-top:6px">${esc(p.title || p.topic)}</h1>
    <div class="dim small">${esc(p.opts.duration)} sn · ${esc(p.opts.aspect)} · ${p.opts.narration ? 'anlatımlı' : 'anlatımsız'} · harcanan ≈ $${p.cost.toFixed(2)}</div></div>
    <div style="flex:0 0 auto;min-width:auto;flex-wrap:nowrap" class="row tight"><label class="switch" style="margin:0" title="Açıksa aşamalar onay beklemeden ilerler"><input type="checkbox" id="auto" ${p.auto ? 'checked' : ''}> Otomatik</label><button class="small danger" id="del">Sil</button></div></div>
  <div class="steps">${p.stages.map((s, i) => `<div class="step ${i < cur ? 'done' : i === cur ? 'cur' : ''}" data-goto="${i < cur && p.status !== 'working' ? s.k : ''}"><b>${i + 1}</b>${esc(s.name)}</div>`).join('')}</div>`;
}
function bindHeader(p) {
  $('#auto').onchange = e => act({ action: 'auto', value: e.target.checked }, e.target.checked ? 'Otomatik mod açık' : 'Onaylı mod');
  $('#del').onclick = async () => { if (!confirm('Proje silinsin mi?')) return; await api('/projects/' + p.id, { method: 'DELETE' }); route('#/'); };
  document.querySelectorAll('[data-goto]').forEach(el => el.onclick = () => { const k = el.dataset.goto; if (k && confirm(`"${STAGE_TR[k]}" aşamasına dönülsün mü? Üretilen içerikler korunur; onayladığınızda yalnızca eksikler üretilir.`)) act({ action: 'goto', stage: k }); });
}
function statusBox(p) {
  if (p.status === 'working') return `<div class="status"><div class="spin"></div><div><b>${esc(STAGE_TR[p.stage])}</b> hazırlanıyor… <span class="mute">${esc(p.progress && p.progress.text || '')}</span><div class="dim small">Sayfayı kapatabilirsiniz; iş arka planda sürer.</div></div></div>`;
  if (p.status === 'error') return `<div class="status error"><div><b>Hata:</b> ${esc(p.error)}<div style="margin-top:8px" class="row tight"><button class="small gold" onclick="act({action:'retry'})">Tekrar dene</button><a class="btn small" href="#/ayarlar">Sinema ayarları</a></div></div></div>`;
  if (p.stage === 'done') return '';
  const errs = itemErrors(p);
  return `<div class="status review"><div>✋ <b>Onayınız bekleniyor.</b> <span class="mute">İnceleyin, gerekirse düzeltin, sonra “Onayla ve devam” deyin.</span>${errs ? `<div class="err" style="margin-top:6px">${errs} öğe üretilemedi — kartlardaki hatayı okuyup tek tek yeniden deneyin ya da “Eksikleri tamamla”ya basın.</div>` : ''}</div></div>`;
}
function itemErrors(p) {
  const list = p.stage === 'chars' ? p.characters : ['frames', 'audio', 'videos'].includes(p.stage) ? p.scenes : [];
  return (list || []).filter(x => x.error).length + (p.stage === 'audio' && p.audio && p.audio.error ? 1 : 0);
}
const working = () => P.status === 'working';
function bar(extra = '', next = 'Onayla ve devam →') { return `<div class="bar">${extra}<button class="gold" id="approve" ${working() ? 'disabled' : ''}>${next}</button></div>`; }
function bindApprove(beforeFn) { const b = $('#approve'); if (b) b.onclick = async () => { if (beforeFn && (await beforeFn()) === false) return; act({ action: 'approve' }); }; }

// Portre ajanı: ünlü tarihî kişiler için Wikidata/Wikimedia Commons'ta doğruluğu kayıtlı, serbest lisanslı dönem portrelerini bulur
// ve kullanıcıya "referans olarak kullanılsın mı?" diye sorar. Reddedilen öneriler bu oturumda yeniden sorulmaz.
// Kostüm ve telaffuz ajanlarının sahne planı denetimi: özet + düzenlenebilir telaffuz sözlüğü
function reviewBox(p) {
  const r = (p.opts && p.opts.review) || {}, lex = (p.opts && p.opts.lexicon) || [];
  const fixed = (p.scenes || []).filter(s => s.period_note).length;
  if (!fixed && !lex.length && !r.costume_error && !r.lex_error && !(r.spelling || []).length && !r.costume) return '';
  return `<details class="card" style="margin-bottom:12px"><summary><b>Ajan denetimi</b> — kostüm ajanı ${fixed} sahneyi düzeltti · telaffuz sözlüğünde ${lex.length} ad</summary>
    ${r.costume ? `<div class="small mute" style="margin-top:6px">Kostüm ve teçhizat: ${esc(r.costume)}</div>` : ''}${r.costume_error ? `<div class="err small">Kostüm ajanı çalışmadı: ${esc(r.costume_error)}</div>` : ''}${r.lex_error ? `<div class="err small">Telaffuz ajanı çalışmadı: ${esc(r.lex_error)}</div>` : ''}
    ${(r.spelling || []).length ? `<div class="small" style="margin-top:6px"><b>Yazım birliği önerisi</b> (sözleri buna göre düzeltebilirsiniz): ${r.spelling.map(x => `<b>${esc(x.use)}</b> <span class="dim">← ${(x.variants || []).map(esc).join(', ')}</span>`).join(' · ')}</div>` : ''}
    <div class="small" style="margin-top:8px"><b>Telaffuz sözlüğü</b> — seslendirmede kullanılır, altyazıda yazım aynen kalır. Her satır: <code>yazım = okunuş</code>. Değiştirirseniz önceden seslendirilmiş sahneleri yeniden seslendirin.</div>
    <textarea id="lex" rows="5" style="margin-top:6px">${esc(lex.map(e => `${e.w} = ${e.say}`).join('\n'))}</textarea>
    <div class="row tight" style="margin-top:6px"><button class="small" id="lexsave" ${working() ? 'disabled' : ''}>Sözlüğü kaydet</button></div></details>`;
}
function bindLex(p) {
  const b = $('#lexsave'); if (!b) return;
  b.onclick = () => act({ action: 'lexicon', lexicon: $('#lex').value.split('\n').map(x => x.split('=')).filter(x => x.length >= 2 && x[0].trim() && x[1].trim()).map(x => ({ w: x[0].trim(), say: x.slice(1).join('=').trim() })) }, 'Telaffuz sözlüğü kaydedildi');
}

// Mekân ajanı: filmdeki tarihî mekânlar için dönem gravürü, tablo ve haritası önerir; onaylanan görsel filmin mekânı olur
async function mekanAjani(p, el, collect, extra) {
  const box = el.querySelector('#mekanAjani'); if (!box) return;
  const pl = (p.opts && p.opts.places) || [];
  const noKey = `mekan-hayir-${p.id}`; let no = []; try { no = JSON.parse(sessionStorage.getItem(noKey) || '[]'); } catch (e) {}
  const head = `<h3>Mekân ajanı</h3><div class="mute small">Filmdeki tarihî mekânlar için filmin yılına yakın, serbest lisanslı dönem gravürü, tablo ve haritalarını Wikimedia Commons'tan arar. Seçtiğiniz görsel filmin mekânı olur: sahne kareleri bu mekânın görüntüsü temel alınarak filmin tarzında çizilir.</div>
    ${pl.length ? `<div class="row tight" style="gap:10px;flex-wrap:wrap;margin-top:8px">${pl.map(m => `<div style="width:130px"><img src="${esc(m.url || '')}" style="width:130px;height:86px;object-fit:cover;border-radius:6px"><div class="small">${esc(m.id)} · ${esc(m.name)}</div>${m.source ? `<div class="dim" style="font-size:11px">${esc(m.source.artist || '')}${m.source.date ? ', ' + esc(m.source.date) : ''}</div>` : ''}<button class="small" type="button" data-mdel="${esc(m.id)}">Kaldır</button></div>`).join('')}</div>` : ''}
    <div class="row tight" style="margin-top:10px"><input id="mekanQ" placeholder="Başka bir mekân ara (ör. Akka surları, Ebukır koyu)" value="${esc(extra || '')}"><button class="small" type="button" id="mekanGo" style="flex:0 0 auto">Ara</button></div><div id="mekanList" style="margin-top:8px"></div>`;
  box.innerHTML = head;
  const bindTop = () => {
    box.querySelector('#mekanGo').onclick = () => { const v = box.querySelector('#mekanQ').value.trim(); if (v) mekanAjani(p, el, collect, v); };
    box.querySelectorAll('[data-mdel]').forEach(b => b.onclick = async () => { try { await api(`/projects/${p.id}/mekan/${b.dataset.mdel}`, { method: 'DELETE' }); toast('Mekân kaldırıldı'); projectView(p.id, true); } catch (e) { toast(e.message, true); } });
  };
  bindTop();
  if (working()) return;
  const list = box.querySelector('#mekanList');
  list.innerHTML = '<div class="dim small">Mekân ajanı filmdeki mekânlar için dönem görselleri arıyor…</div>';
  let r; try { r = await api(`/projects/${p.id}/mekanlar${extra ? '?q=' + encodeURIComponent(extra) : ''}`); } catch (e) { list.innerHTML = `<div class="err small">Mekân ajanı çalışmadı: ${esc(e.message)}</div>`; return; }
  const items = (r.items || []).filter(it => extra || !no.includes(it.name));
  if (!items.length) { list.innerHTML = '<div class="dim small">Aranacak yeni mekân yok. Yukarıdan bir mekân adı yazarak arayabilirsiniz.</div>'; return; }
  const NOTE = { ic: 'gemi içi, iç mekân ya da açık deniz: dönem görseli aranmadı, yapay zekâ sahne tarifinden çizer', yok: 'Wikidata\'da bir yer olarak bulunamadı', gorselsiz: 'filmin yılına yakın serbest lisanslı dönem görseli bulunamadı', hata: 'Wikimedia\'ya ulaşılamadı' };
  list.innerHTML = items.map((it, k) => `<div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.08)"><b>${esc(it.name)}</b>${it.place ? ` → <a href="${esc(it.place.url)}" target="_blank" rel="noopener">${esc(it.place.label)}</a>` : ''}
    ${it.status !== 'bulundu' ? `<div class="dim small">${NOTE[it.status] || ''}${it.error ? ' (' + esc(it.error) + ')' : ''}.</div>` : `<div class="dim small">Filmin yılına (${esc(r.era || '')}) yakın olanlar önce. Birini mekân olarak kullanalım mı?</div>
    <div class="row tight" style="flex-wrap:wrap;gap:10px;margin-top:6px">${it.candidates.map((c, i) => `<div style="width:150px"><a href="${esc(c.page)}" target="_blank" rel="noopener"><img src="${esc(c.thumb)}" loading="lazy" style="width:150px;height:100px;object-fit:cover;border-radius:6px"></a>
      <div class="dim" style="font-size:11.5px;line-height:1.3;margin:4px 0">${esc(c.artist || 'Sanatçı bilinmiyor')}${c.date ? ', ' + esc(c.date) : ''}${c.map ? ' · <b>harita</b>' : ''}<br>${esc(c.license)}</div>
      <button class="small" type="button" data-mk="${k}:${i}">Bunu kullan</button></div>`).join('')}</div>
    <div style="margin-top:6px"><button class="small" type="button" data-mno="${k}">Hayır, kullanma</button></div>`}</div>`).join('');
  list.querySelectorAll('[data-mk]').forEach(b => b.onclick = async () => {
    const [k, i] = b.dataset.mk.split(':').map(Number); const it = items[k], c = it.candidates[i];
    try {
      toast('Mekân görseli alınıyor…');
      if (collect) await api(`/projects/${p.id}/action`, { method: 'POST', body: collect() });
      await api(`/projects/${p.id}/mekan-ekle`, { method: 'POST', body: { url: c.full, page: c.page, name: it.name, desc: it.place ? it.place.label : '', meta: { title: c.title, artist: c.artist, date: c.date, license: c.license, page: c.page } } });
      toast('Mekân eklendi; sahne planı bu mekânı kullanacak'); projectView(p.id, true);
    } catch (e) { toast(e.message, true); }
  });
  list.querySelectorAll('[data-mno]').forEach(b => b.onclick = () => { no.push(items[+b.dataset.mno].name); try { sessionStorage.setItem(noKey, JSON.stringify(no)); } catch (e) {} b.closest('div[style]').parentElement.remove(); });
}

// Çeviri ve altyazı ajanı: Türkçe (ücretsiz) ve İngilizce / Arapça (Claude çevirir) SRT; YouTube'a ayrı dil olarak yüklenir
const SUB_LANG = { tr: 'Türkçe', en: 'English', ar: 'العربية' };
function subsBox(p) {
  const subs = (p.final && p.final.subs) || {};
  return `<div class="card"><b>Altyazı (SRT)</b> <span class="dim small">— YouTube Studio → Altyazılar'a dil dil yüklenir; uluslararası izleyici için İngilizce ve Arapça. Zamanlar kurgudan alınır.</span>
    <div class="row tight" style="flex-wrap:wrap;gap:8px;margin-top:8px">${Object.entries(SUB_LANG).map(([k, n]) => { const x = subs[k] || {};
      return `<div style="min-width:150px">${x.url ? `<a class="btn small" href="${esc(x.url)}" download="${esc((p.title || 'film').replace(/[^\wığüşöçİĞÜŞÖÇ -]/g, ''))}.${k}.srt" target="_blank">⬇ ${n}</a> ` : ''}${x.working ? `<span class="dim small"><span class="spin" style="display:inline-block;width:12px;height:12px;vertical-align:middle"></span> ${n} hazırlanıyor…</span>` : `<button class="small" data-sub="${k}">${x.url ? 'Yeniden' : n + ' hazırla'}</button>`}${x.error ? `<div class="err small">${esc(x.error)}</div>` : ''}</div>`; }).join('')}</div></div>`;
}

async function portreAjani(p, el, collect) {
  const boxes = [...el.querySelectorAll('[data-portre]')];
  if (!boxes.length || working()) return;
  const noKey = `portre-hayir-${p.id}`;
  let no = []; try { no = JSON.parse(sessionStorage.getItem(noKey) || '[]'); } catch (e) {}
  const NOTE = { yok: 'ünlü bir tarihî kişi olarak bulunamadı (Wikidata)', portresiz: 'serbest lisanslı dönem portresi bulunamadı', kurgu: 'kurgusal karakter, portre aranmadı', gorunmuyor: 'ekranda yüzü görünmüyor, portre aranmadı' };
  const note = (box, html) => { box.innerHTML = `<div class="dim small" style="margin-top:8px">${html}</div>`; };
  boxes.forEach(b => note(b, 'Portre ajanı bu kişi için dönem portresi arıyor…'));
  let r; try { r = await api(`/projects/${p.id}/portreler`); } catch (e) { boxes.forEach(b => note(b, 'Portre ajanı çalışmadı: ' + esc(e.message))); return; }
  boxes.forEach(b => b.innerHTML = '');
  for (const it of r.items || []) {
    const box = el.querySelector(`[data-portre="${CSS.escape(it.char_id)}"]`); if (!box || no.includes(it.char_id) || it.status === 'var') continue;
    if (it.status === 'hata') { note(box, 'Portre ajanı: Wikimedia\'ya ulaşılamadı (' + esc(it.error || '') + '). Sayfayı birkaç dakika sonra yenileyin.'); continue; }
    if (it.status !== 'bulundu') { note(box, 'Portre ajanı: ' + (it.person ? `<a href="${esc(it.person.url)}" target="_blank" rel="noopener">${esc(it.person.label)}</a> için ` : '') + (NOTE[it.status] || '') + '.'); continue; }
    const life = it.person.born ? ` (${it.person.born}–${it.person.died || ''})` : '';
    box.innerHTML = `<div class="warn" style="margin-top:10px"><b>Portre ajanı:</b> Bu karakter <a href="${esc(it.person.url)}" target="_blank" rel="noopener">${esc(it.person.label)}</a>${esc(life)} olabilir${it.person.description ? ' — ' + esc(it.person.description) : ''}. Wikimedia Commons'ta serbest lisanslı dönem portreleri buldum; filmin yılına (${esc(r.era || '')}) yakın olanlar önce. Birini referans olarak kullanalım mı? Karakter bu portreye benzetilerek filmin tarzında yeniden çizilir.
      <div class="row tight" style="flex-wrap:wrap;gap:10px;margin-top:8px">${it.candidates.map((c, i) => `<div style="width:120px"><a href="${esc(c.page)}" target="_blank" rel="noopener"><img src="${esc(c.thumb)}" loading="lazy" style="width:120px;height:150px;object-fit:cover;border-radius:6px"></a>
        <div class="dim" style="font-size:11.5px;line-height:1.3;margin:4px 0">${esc(c.artist || 'Sanatçı bilinmiyor')}${c.date ? ', ' + esc(c.date) : ''}${c.age ? `<br><b>tasvir edilen yaş ≈ ${esc(c.age)}</b>` : ''}<br>${esc(c.license)}</div>
        <button class="small" type="button" data-pt="${i}">Bunu kullan</button></div>`).join('')}</div>
      <div style="margin-top:8px"><button class="small" type="button" data-pno>Hayır, kullanma</button> <span class="dim small">Kişi yanlış eşleştiyse "Hayır" deyin.</span></div></div>`;
    box.querySelectorAll('[data-pt]').forEach(b => b.onclick = async () => {
      const c = it.candidates[+b.dataset.pt];
      try {
        toast('Portre alınıyor…');
        await api(`/projects/${p.id}/action`, { method: 'POST', body: collect() });
        const g = await api('/portre-al', { method: 'POST', body: { url: c.full, page: c.page } });
        await act({ action: 'charref', id: it.char_id, path: g.path, portrait: { title: c.title, artist: c.artist, date: c.date, license: c.license, page: c.page, person: it.person.label } }, 'Portre referans olarak eklendi; karakter görseli buna göre çizilecek');
      } catch (e) { toast(e.message, true); }
    });
    box.querySelector('[data-pno]').onclick = () => { no.push(it.char_id); try { sessionStorage.setItem(noKey, JSON.stringify(no)); } catch (e) {} box.innerHTML = ''; };
  }
}

const STAGE_VIEW = {
  script(p, el) {
    const s = p.script;
    if (!s) { el.innerHTML = working() ? '<div class="card mute">Claude senaryoyu ve karakterleri yazıyor… Bu adım GitHub Actions üzerinde 1–3 dakika sürer.</div>' : ''; return; }
    el.innerHTML = `<div class="two">
      <div class="card stack"><h2>Senaryo</h2>
        <div><label>Başlık</label><input data-s="title" value="${esc(s.title)}"></div>
        <div><label>Tek cümlelik özet</label><input data-s="logline" value="${esc(s.logline)}"></div>
        <div><label>Hikâye</label><textarea data-s="synopsis" rows="7">${esc(s.synopsis)}</textarea></div>
        <div><label>Dönem ve yer</label><input data-s="era" value="${esc(s.era)}"></div>
        <div class="row"><div><label>Açılış yazısı</label><input data-o="main" value="${esc(s.opening && s.opening.main)}"></div><div><label>Alt satır</label><input data-o="sub" value="${esc(s.opening && s.opening.sub)}"></div></div>
        <div><label>Bölümler</label>${(s.beats || []).map((b, i) => `<div class="small"><b>${i + 1}. ${esc(b.name)}</b> — <span class="mute">${esc(b.summary)}</span></div>`).join('')}</div>
        <details><summary>Görsel stil ve müzik tarifi (İngilizce, yapay zekâ için)</summary><label>Görsel stil</label><textarea data-s="look" rows="2">${esc(s.look)}</textarea><label>Müzik</label><textarea data-s="music" rows="2">${esc(s.music)}</textarea></details>
        ${factBox(p)}
      </div>
      <div class="stack"><h2>Karakterler</h2>${(p.characters || []).map((c, i) => `<div class="card" data-c="${i}">
        <div class="row"><div><label>Ad</label><input data-k="name" value="${esc(c.name)}"></div><div><label>Rol</label><input data-k="role" value="${esc(c.role)}"></div></div>
        <label>Tanım</label><input data-k="about" value="${esc(c.about)}">
        <label>Görünüş (İngilizce, görsel üretimi için — gerçek ad yazılmaz)</label><textarea data-k="look_en" rows="3">${esc(c.look_en)}</textarea>${c.period_note ? `<div class="dim small">🧵 Kostüm ajanı düzeltti: ${esc(c.period_note)}</div>` : ''}
        <div class="row"><div><label>Ses türü</label><select data-k="voice">${VOICE_TYPES.map(([v, n]) => `<option value="${v}" ${c.voice === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
        <label class="switch"><input type="checkbox" data-k="ref" ${c.ref ? 'checked' : ''}> Referans görseli üret (birden çok sahnede görünecekse)</label>
        <div class="row tight" style="align-items:center;gap:8px;margin-top:6px">${c.src_ref_url ? `<img src="${esc(c.src_ref_url)}" style="width:54px;height:54px;object-fit:cover;border-radius:6px"><span class="dim small">${c.portrait ? `Dönem portresi: ${esc(c.portrait.artist || '')}${c.portrait.date ? ', ' + esc(c.portrait.date) : ''} · ${esc(c.portrait.license || '')} · <a href="${esc(c.portrait.page || '#')}" target="_blank" rel="noopener">Wikimedia Commons</a>` : 'Yüklenen referans: bu kişi filmin tarzında yeniden çizilecek'}</span>` : '<span class="dim small">İsterseniz bir fotoğraf ya da çizim yükleyin; karakter ona benzetilerek çizilir.</span>'}
          <label class="small" style="cursor:pointer;text-decoration:underline">${c.src_ref_url ? 'Değiştir' : 'Referans yükle'}<input type="file" accept="image/jpeg,image/png,image/webp" data-cref="${esc(c.id)}" style="display:none"></label>${c.src_ref_url ? `<button class="small" type="button" data-crx="${esc(c.id)}">Kaldır</button>` : ''}</div><div data-portre="${esc(c.id)}"></div></div>`).join('')}</div></div>
      <div class="card" style="margin-top:14px" id="mekanAjani"></div>
      ${p.opts.voice_first ? `<div class="card" style="margin-top:14px"><h3>Anlatım — filmin sesi</h3><div class="dim small">Bu metin tek parça seslendirilir; sahneler ve kesmeler bu sese göre kurulur. Bölümleri boş satırla ayırın; bir bölüm içinde <b>konu değişince satır başı yapın</b> — anlatıcı orada kısa bir nefes alır, görüntü o konuda biraz kalır. ${monoInfo(s.monologue)}</div>
        ${(s.monologue || []).some(m => m.stamp) ? `<div class="dim small" style="margin-top:6px">Damgalar: ${(s.monologue || []).filter(m => m.stamp).map(m => esc(String(m.stamp).replace(/\n/g, ' · '))).join(' | ')}</div>` : ''}
        <textarea id="mono" rows="16" style="margin-top:8px">${esc((s.monologue || []).map(m => m.text).join('\n\n'))}</textarea>
        <div class="row tight" style="margin-top:8px;flex-wrap:wrap;gap:8px"><button class="small" id="monoSave" type="button">Anlatımı kaydet</button><label class="small" style="display:flex;align-items:center;gap:6px;margin:0"><input type="checkbox" id="monoPace" ${p.opts.pace === false ? '' : 'checked'} style="width:auto"> Seslendirme ajanı konu satırlarını ayarlasın</label><select id="monoPause" style="width:auto" title="Konu arası duraklama">${[['kisa', 'Duraklama: kısa'], ['orta', 'Duraklama: orta'], ['uzun', 'Duraklama: uzun']].map(([v, t]) => `<option value="${v}" ${(p.opts.pause_len || 'orta') === v ? 'selected' : ''}>${t}</option>`).join('')}</select><select id="monoPmode" style="width:auto" title="Nerede durulsun">${[['konu', 'Konu ve paragraf aralarında'], ['cumle', 'Her cümleden sonra da']].map(([v, t]) => `<option value="${v}" ${(p.opts.pause_mode || 'konu') === v ? 'selected' : ''}>${t}</option>`).join('')}</select><select id="monoSpeed" style="width:auto" title="Okuma hızı">${[['', 'Hız: Ayarlardaki'], ['0.85', 'Hız 0.85 (çok ağır)'], ['0.88', 'Hız 0.88 (ağır)'], ['0.92', 'Hız 0.92 (belgesel)'], ['0.96', 'Hız 0.96'], ['1', 'Hız 1.0 (normal)']].map(([v, t]) => `<option value="${v}" ${String(p.opts.tts_speed || '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select><button class="small gold" id="monoSpeak" type="button" ${working() ? 'disabled' : ''}>${p.narration_url ? '🔊 Yeniden seslendir' : '🔊 Seslendir ve dinle'}</button></div>
        ${p.narration_url ? `<div style="margin-top:10px"><div class="dim small">Seslendirilmiş anlatım${p.opts.transcript ? ` · ${Math.round(p.opts.transcript.sec)} sn` : ''} — sahne planı bu sesi kullanır. Metni ya da sesi değiştirirseniz yeniden seslendirin.</div><audio controls src="${esc(p.narration_url)}" style="width:100%;margin-top:6px"></audio></div>` : ''}
        <label style="margin-top:12px">Anlatıcı sesi</label><div class="row tight" style="flex-wrap:wrap;gap:8px"><select id="mvSel" style="flex:1;min-width:200px"><option value="${esc(p.opts.narrator_voice || '')}">${p.opts.narrator_voice ? 'Bu filme seçilen ses' : 'Ayarlardaki varsayılan / anlatıcı karakterinin türündeki ses'}</option></select><button class="small" id="mvPrev" type="button">▶ Örnek</button><button class="small" id="mvSave" type="button">Sesi seç</button></div><audio id="mvAudio" style="display:none"></audio></div>` : ''}
      <div class="card" style="margin-top:14px"><h3>Claude'a düzeltme yaptır</h3><textarea id="fb" rows="2" placeholder="Örnek: Zeybek sahnesini çıkar, karşılamaya Ankara'nın ileri gelenlerini ekle; daha az karakter olsun."></textarea>
      <div class="row tight" style="margin-top:8px"><button id="regen" ${working() ? 'disabled' : ''}>Düzeltmeyle yeniden yaz</button></div></div>
      ${bar(`<button id="save" ${working() ? 'disabled' : ''}>Değişiklikleri kaydet</button>`)}`;
    const collect = () => {
      const script = {}; el.querySelectorAll('[data-s]').forEach(i => script[i.dataset.s] = i.value);
      script.opening = { main: el.querySelector('[data-o=main]').value, sub: el.querySelector('[data-o=sub]').value };
      const characters = p.characters.map((c, i) => { const box = el.querySelector(`[data-c="${i}"]`); const o = { id: c.id }; box.querySelectorAll('[data-k]').forEach(x => o[x.dataset.k] = x.type === 'checkbox' ? x.checked : x.value); return o; });
      return { action: 'save', script, title: script.title, characters };
    };
    $('#save').onclick = () => act(collect(), 'Kaydedildi');
    $('#regen').onclick = async () => { const fb = $('#fb').value.trim(); if (!fb) return toast('Ne değişsin, yazın', true); act({ action: 'regenerate', feedback: fb }, 'Claude yeniden yazıyor…'); };
    el.querySelectorAll('[data-cref]').forEach(inp => inp.onchange = async () => { const f = inp.files[0]; if (!f) return;
      try { toast('Referans yükleniyor…'); const r = await api('/upload', { method: 'POST', body: f, headers: { 'Content-Type': f.type || 'image/jpeg' } }); await act({ action: 'charref', id: inp.dataset.cref, path: r.path }, 'Referans eklendi; karakter görseli bir sonraki adımda buna göre çizilecek'); } catch (e) { toast(e.message, true); } });
    el.querySelectorAll('[data-crx]').forEach(b => b.onclick = () => act({ action: 'charref', id: b.dataset.crx, path: null }, 'Referans kaldırıldı'));
    const monoOrig = $('#mono') ? $('#mono').value : null;
    if ($('#mono')) {
      $('#mono').oninput = () => { const t = $('#mono').value; const w = t.split(/\s+/).filter(Boolean).length; $('#mono').title = `${w} kelime ≈ ${Math.round(w / 1.95)} sn`; };
      $('#monoSave').onclick = () => act({ action: 'monologue', text: $('#mono').value }, 'Anlatım kaydedildi');
      $('#monoSpeak').onclick = () => { if (!p.narration_url || confirm('Anlatım yeniden seslendirilecek (ElevenLabs kredisi harcar). Devam edilsin mi?')) act({ action: 'speakmono', text: $('#mono').value, speed: $('#monoSpeed').value, pause_len: $('#monoPause').value, pause_mode: $('#monoPmode').value, pace: $('#monoPace').checked }, 'Anlatım seslendiriliyor (1–3 dk)…'); };
      let VL = [];
      api('/voices').then(v => { VL = v; const cur = p.opts.narrator_voice || ''; const G = { male: 'erkek', female: 'kadın' }; $('#mvSel').innerHTML = `<option value="" ${!cur ? 'selected' : ''}>— Ayarlardaki varsayılan / anlatıcı türündeki ses —</option>` + v.map(x => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}${x.labels.gender ? ' · ' + esc(G[x.labels.gender] || x.labels.gender) : ''}${x.labels.accent ? ' · ' + esc(x.labels.accent) : ''}</option>`).join(''); }).catch(() => {});
      $('#mvPrev').onclick = () => { const v = VL.find(x => x.id === $('#mvSel').value); if (!v || !v.preview) return toast('Listeden bir ses seçin', true); const a = $('#mvAudio'); a.src = v.preview; a.play(); };
      $('#mvSave').onclick = () => act({ action: 'voices', narrator: $('#mvSel').value }, 'Anlatıcı sesi seçildi');
    }
    bindApprove(async () => { await api(`/projects/${p.id}/action`, { method: 'POST', body: collect() }); if ($('#mono') && $('#mono').value !== monoOrig) await api(`/projects/${p.id}/action`, { method: 'POST', body: { action: 'monologue', text: $('#mono').value } }); });
    const fcGo = $('#fcGo'); if (fcGo) fcGo.onclick = () => act({ action: 'factcheck' }, 'Doğrulama ajanı başladı (3–8 dk)');
    const fcFix = $('#fcFix'); if (fcFix) fcFix.onclick = () => { if (confirm('Claude senaryoyu yalnız bu bulgulara göre düzeltecek. Devam edilsin mi?')) act({ action: 'factfix' }, 'Claude düzeltmeleri işliyor…'); };
    portreAjani(p, el, collect);
    mekanAjani(p, el, collect);
  },

  chars(p, el) {
    const list = (p.characters || []);
    el.innerHTML = `<p class="mute">Bu görseller sahnelerde karakterlerin her seferinde aynı görünmesi için referans olarak kullanılır. Beğenmediğinizi tarifini düzeltip yeniden üretin.</p>
    <div class="grid">${list.map(c => `<div class="card media"><div class="vis">${c.image ? `<img src="${esc(c.image)}" loading="lazy">` : `<div class="ph">${c.status === 'working' ? '<div class="spin" style="margin:auto"></div>' : c.ref ? 'Görsel yok' : 'Referans görseli istenmedi'}</div>`}</div>
      <div class="bd"><h3>${esc(c.name)}</h3><div class="mute small">${esc(c.role)}</div>${c.error ? `<div class="err">${esc(c.error)}</div>` : ''}${c.note ? `<div class="dim small">${esc(c.note)}</div>` : ''}
      ${c.ref ? `<details style="margin-top:8px"><summary>Düzelt / yeniden üret</summary><textarea rows="2" data-fix="${esc(c.id)}" placeholder="Ne değişsin? Türkçe yazın. Örn: gözlüğü çıkar, saçı daha kısa olsun, bayraklar Türk bayrağı olsun"></textarea><div class="row tight" style="margin-top:6px"><button class="small gold" data-fixgo="${esc(c.id)}" ${working() ? 'disabled' : ''}>Düzelt</button><button class="small" data-redo="${esc(c.id)}" ${working() ? 'disabled' : ''}>Baştan yeniden üret</button></div><details style="margin-top:6px"><summary class="dim small">Teknik tarif (İngilizce, isteğe bağlı)</summary><textarea rows="4" data-look="${esc(c.id)}">${esc(c.look_en)}</textarea></details></details>` : ''}</div></div>`).join('')}</div>
    ${bar(itemErrors(p) ? `<button onclick="act({action:'retry'})">Eksikleri tamamla</button>` : '')}`;
    el.querySelectorAll('[data-fixgo]').forEach(b => b.onclick = () => { const t = el.querySelector(`[data-fix="${b.dataset.fixgo}"]`).value.trim(); if (!t) return alert('Önce ne değişeceğini yazın.'); act({ action: 'redo', kind: 'char', id: b.dataset.fixgo, fix: t }, 'Düzeltiliyor…'); });
    el.querySelectorAll('[data-redo]').forEach(b => b.onclick = () => act({ action: 'redo', kind: 'char', id: b.dataset.redo, look_en: el.querySelector(`[data-look="${b.dataset.redo}"]`).value }, 'Yeniden üretiliyor…'));
    bindApprove(() => { const miss = list.filter(c => c.ref && !c.image); return !miss.length || confirm(`${miss.length} karakterin görseli yok (${miss.map(c => c.name).join(', ')}). Sahneler bu yüzler olmadan çizilir ve sonra düzeltmek kredi harcar. Yine de devam edilsin mi?`); });
  },

  board(p, el) {
    const sc = p.scenes || [];
    if (!sc.length) { el.innerHTML = working() ? '<div class="card mute">Claude sahne planını hazırlıyor…</div>' : ''; return; }
    const total = Math.round(sc.reduce((a, s) => a + s.sec, 0));
    const chars = p.characters || [];
    const rec = !!(p.opts && p.opts.source_audio);
    const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    el.innerHTML = `<p class="mute">${sc.length} sahne · ${rec ? `ses kaydı ${total} sn; her sahnenin süresi kayıttaki söze göre ayarlandı` : `yaklaşık ${total} sn ham görüntü`}. ${p.opts.ready ? 'Hazır senaryo: görüntü üretilmez; sonraki adımda her plana kendi klibinizi ya da görselinizi yüklersiniz.' : 'Her sahnede önce ilk kare fotoğraf olarak, sonra kısa video üretilir.'} Metinleri doğrudan düzenleyebilirsiniz.</p>
    ${p.narration_url ? `<div class="card" style="margin-bottom:12px"><b>Anlatım (tek parça)</b> <span class="dim small">Sahneler bu sesin sözlerine göre kesildi. Metni ya da sesi değiştirmek için Senaryo aşamasına dönün.</span><audio controls src="${esc(p.narration_url)}" style="width:100%;margin-top:6px"></audio></div>` : ''}
    ${reviewBox(p)}<details class="card" style="margin-bottom:12px${p.opts.ready ? ';display:none' : ''}"><summary><b>Mekân ajanı</b> — dönem gravürü ya da tablosundan mekân ekle, sonra sahnelerde "Mekân"ı seç</summary><div id="mekanAjani"></div></details>
    <div class="stack">${sc.map((s, i) => `<div class="card sc" data-i="${i}"><div class="num">${s.n}</div><div>
      ${s.period_note ? `<div class="dim small" style="margin-bottom:6px">🧵 Kostüm ajanı düzeltti: ${esc(s.period_note)}</div>` : ''}
      <div class="row"><div style="flex:3"><label>Ne oluyor</label><input data-k="what" value="${esc(s.what)}"></div>${rec ? `<div style="flex:1;min-width:110px"><label>Kayıtta</label><div class="small" style="padding:9px 0">${mmss(s.t0 || 0)}–${mmss((s.t0 || 0) + s.sec)} · ${s.sec.toFixed(1)} sn</div></div>` : `<div style="flex:1;min-width:110px"><label>Süre</label><select data-k="sec">${[...new Set([3, 4, 5, 6, 8, 10, 12, 15, +s.sec])].sort((a, b) => a - b).map(v => `<option value="${v}" ${s.sec == v ? 'selected' : ''}>${v} sn</option>`).join('')}</select></div>`}</div>
      ${rec ? `<div class="small" style="margin:6px 0;padding:8px 10px;border-left:3px solid var(--gold);background:rgba(255,255,255,.03)">🎙 “${esc(s.narration || '')}”</div>` : `<label class="switch" style="margin-top:6px"><input type="checkbox" data-k="card" ${s.card ? 'checked' : ''}> Siyah kart (görüntü yok, yalnızca ekran yazısı)</label>`}
      ${p.opts && p.opts.motion !== 'kamera' ? `<label class="switch"><input type="checkbox" data-k="still" ${s.still ? 'checked' : ''}> Durağan kare (video üretme, kamera kaydırması yeterli)</label>` : ''}
      ${((p.opts && p.opts.places) || []).length ? `<div><label>Mekân</label><select data-k="place"><option value="">— yapay zekâ oluştursun —</option>${p.opts.places.map(m => `<option value="${esc(m.id)}" ${s.place === m.id ? 'selected' : ''}>${esc(m.id)} · ${esc(m.name)}</option>`).join('')}</select></div>` : ''}
      <div class="row"><div><label>Zaman / yer damgası <span class="dim">(sol üstte daktilo; ör. 15 HAZİRAN 1826 · ŞAFAK, alt satırda yer)</span></label><textarea data-k="stamp" rows="${Math.max(1, (s.stamp || '').split('\n').length)}" placeholder="(yok)">${esc(s.stamp || '')}</textarea></div></div>
      <div class="row"><div><label>Ekran yazısı <span class="dim">(her satır ayrı satırda görünür)</span></label><textarea data-k="overlay" rows="${Math.max(1, (s.overlay || '').split('\n').length)}" placeholder="(yok)">${esc(s.overlay)}</textarea></div>${p.opts.narration ? `<div style="flex:2"><label>Söz</label><input data-k="narration" value="${esc(s.narration)}" placeholder="(sessiz plan)"></div><div style="flex:1;min-width:130px"><label>Kim söylüyor</label><select data-k="speaker">${speakerOpts(p, s.speaker)}</select></div>` : ''}</div>
      <div><label>Ses efekti <span class="dim">(İngilizce; boşsa yok)</span></label><input data-k="sfx_en" value="${esc(s.sfx_en || '')}" placeholder="ör. grandfather clock ticking in a silent hall"></div>
      <div class="small mute" style="margin-top:8px">Karakterler: ${chars.map(c => `<label style="display:inline-flex;gap:4px;margin:0 10px 0 0;color:var(--ink)"><input type="checkbox" style="width:auto" data-ch="${esc(c.id)}" ${s.chars.includes(c.id) ? 'checked' : ''}>${esc(c.name)}</label>`).join('') || '—'}</div>
      <details><summary>Görsel ve hareket tarifi (İngilizce)</summary><label>Plan</label><input data-k="shot" value="${esc(s.shot)}"><label>İlk kare</label><textarea data-k="image_en" rows="4">${esc(s.image_en)}</textarea><label>Hareket</label><textarea data-k="motion_en" rows="2">${esc(s.motion_en)}</textarea></details>
    </div></div>`).join('')}</div>
    <div class="card" style="margin-top:14px${p.opts.ready ? ';display:none' : ''}"><h3>Claude'a düzeltme yaptır</h3><textarea id="fb" rows="2" placeholder="Örnek: Daha fazla yakın plan olsun; 5. sahneyi çıkar; sona bayrak dalgalanan bir kapanış ekle."></textarea><div style="margin-top:8px"><button id="regen" ${working() ? 'disabled' : ''}>Düzeltmeyle yeniden yaz</button></div></div>
    <p class="dim small"${p.opts.ready ? ' hidden' : ''}>Video üretimi tahmini maliyeti: ≈ $${p.video_estimate.toFixed(2)} (${esc(p.video_model.split('/').slice(1, 3).join(' '))}). Görseller sahne başı ≈ $0,08.</p>
    ${bar(`<button id="save" ${working() ? 'disabled' : ''}>Değişiklikleri kaydet</button>`)}`;
    const collect = () => ({ action: 'save', scenes: sc.map((s, i) => { const box = el.querySelector(`[data-i="${i}"]`); const o = { n: s.n }; box.querySelectorAll('[data-k]').forEach(x => o[x.dataset.k] = x.type === 'checkbox' ? x.checked : x.dataset.k === 'sec' ? +x.value : x.value); o.chars = [...box.querySelectorAll('[data-ch]')].filter(x => x.checked).map(x => x.dataset.ch); return o; }) });
    $('#save').onclick = () => act(collect(), 'Kaydedildi');
    $('#regen').onclick = () => { const fb = $('#fb').value.trim(); if (!fb) return toast('Ne değişsin, yazın', true); act({ action: 'regenerate', feedback: fb }, 'Claude planı yeniden yazıyor…'); };
    bindLex(p);
    { const d = el.querySelector('#mekanAjani').closest('details'); d.addEventListener('toggle', () => { if (d.open && !d.dataset.done) { d.dataset.done = 1; mekanAjani(p, el, collect); } }); }
    bindApprove(async () => { await api(`/projects/${p.id}/action`, { method: 'POST', body: collect() }); });
  },

  frames(p, el) {
    const rd = !!p.opts.ready;
    el.innerHTML = `<p class="mute">${rd ? 'Her plana kendi klibinizi (MP4) ya da görselinizi yükleyin. Klip planın süresine göre kesilir; anlatım klipten uzunsa son kare bekletilir. Görsel durağan kare olarak kamera kaydırmasıyla gösterilir.' : 'Her sahnenin ilk karesi. Videolar bu karelerden üretilecek; beğenmediğinizi tarifini düzeltip yeniden üretin ya da kendi görselinizi/klibinizi yükleyin.'}</p>
    <div class="grid">${(p.scenes || []).map(s => `<div class="card media"><div class="vis"><span class="n">${s.n}</span>${s.card ? `<div class="ph" style="background:#000;color:#fff;text-align:center;padding:10px">${esc(s.overlay || 'Siyah kart')}</div>` : s.video && s.upload === 'video' ? `<video src="${esc(s.video)}" controls muted loop playsinline preload="metadata"></video>` : s.image ? `<img src="${esc(s.image)}" loading="lazy">` : `<div class="ph">${s.status === 'working' ? '<div class="spin" style="margin:auto"></div>' : rd ? 'Klip ya da görsel yükleyin' : 'Bekliyor'}</div>`}</div>
      <div class="bd"><div class="small">${rd ? `<b>${s.sec} sn</b> · ` : ''}${esc(s.what)}</div>${(p.opts && p.opts.source_audio) || rd ? (s.narration ? `<div class="small" style="margin-top:4px;color:var(--gold)">🎙 “${esc(s.narration)}”</div>` : '') : ''}${s.overlay ? `<div class="dim small">Yazı: ${esc(s.overlay)}</div>` : ''}${s.error ? `<div class="err">${esc(s.error)}</div>` : ''}
      ${mediaUp(s)}
      <details style="margin-top:8px${rd ? ';display:none' : ''}"><summary>Düzelt / yeniden üret</summary><textarea rows="2" data-fix="${s.n}" placeholder="Ne değişsin? Türkçe yazın. Örn: gözlüğü çıkar, saçı daha kısa olsun, bayraklar Türk bayrağı olsun"></textarea><div class="row tight" style="margin-top:6px"><button class="small gold" data-fixgo="${s.n}" ${working() ? 'disabled' : ''}>Düzelt</button><button class="small" data-redo="${s.n}" ${working() ? 'disabled' : ''}>Baştan yeniden üret</button></div><details style="margin-top:6px"><summary class="dim small">Teknik tarif (İngilizce, isteğe bağlı)</summary><textarea rows="5" data-pr="${s.n}">${esc(s.image_en)}</textarea></details></details></div></div>`).join('')}</div>
    ${bar(itemErrors(p) ? `<button onclick="act({action:'retry'})">Eksikleri tamamla</button>` : '')}`;
    el.querySelectorAll('[data-fixgo]').forEach(b => b.onclick = () => { const t = el.querySelector(`[data-fix="${b.dataset.fixgo}"]`).value.trim(); if (!t) return alert('Önce ne değişeceğini yazın.'); act({ action: 'redo', kind: 'frame', id: +b.dataset.fixgo, fix: t }, 'Düzeltiliyor…'); });
    el.querySelectorAll('[data-redo]').forEach(b => b.onclick = () => act({ action: 'redo', kind: 'frame', id: +b.dataset.redo, prompt: el.querySelector(`[data-pr="${b.dataset.redo}"]`).value }, 'Yeniden üretiliyor…'));
    bindMediaUp(p, el);
    bindApprove(() => { const miss = (p.scenes || []).filter(s => !s.card && !s.image && !s.video); if (rd && miss.length) { toast(`${miss.length} plana henüz klip ya da görsel yüklenmedi (plan ${miss.slice(0, 8).map(s => s.n).join(', ')})`, true); return false; } return !miss.length || confirm(`${miss.length} sahnenin karesi yok (sahne ${miss.slice(0, 8).map(s => s.n).join(', ')}${miss.length > 8 ? '…' : ''}). Bu sahnelerin videosu üretilemez. Yine de devam edilsin mi?`); });
  },

  audio(p, el) {
    const a = p.audio || {};
    el.innerHTML = `<div class="card stack"><h2>Müzik</h2>
      ${a.music ? `<audio controls src="${esc(a.music)}"></audio><div class="dim small">${a.uploaded ? 'Yüklediğiniz müzik' : 'ElevenLabs ile bestelendi'}</div>` : a.skipped ? '<div class="mute">Müziksiz devam edilecek.</div>' : a.error ? `<div class="err">${esc(a.error)}</div>` : '<div class="mute">Müzik henüz yok.</div>'}
      <details><summary>Müzik tarifini değiştir ve yeniden besteleyin</summary><textarea id="mp" rows="3">${esc(p.script && p.script.music)}</textarea><button class="small" id="remusic" style="margin-top:6px" ${working() ? 'disabled' : ''}>Yeniden bestele</button></details>
      <div class="row tight"><label class="btn small" style="margin:0;color:var(--ink)">Kendi müziğimi yükle<input type="file" id="up" accept="audio/*" hidden></label><button class="small" id="nomusic" ${working() ? 'disabled' : ''}>Müziksiz devam</button></div></div>
    ${(p.scenes || []).some(s => s.sfx_en) ? `<h2 style="margin-top:20px">Ses efektleri</h2><div class="stack">${(p.scenes || []).filter(s => s.sfx_en).map(s => `<div class="card sc"><div class="num">${s.n}</div><div><div class="dim small">${esc(s.sfx_en)}</div>${s.sfx ? `<audio controls src="${esc(s.sfx)}"></audio>` : s.sfx_error ? `<div class="err">${esc(s.sfx_error)}</div>` : '<div class="dim small">Henüz yok</div>'}
      <details><summary>Tarifi düzelt / yeniden üret</summary><input data-fxp="${s.n}" value="${esc(s.sfx_en)}"><button class="small" data-fx="${s.n}" style="margin-top:6px" ${working() ? 'disabled' : ''}>Yeniden üret</button></details></div></div>`).join('')}</div>` : ''}
    ${p.narration_url ? `<div class="card" style="margin-top:20px"><b>Anlatım (tek parça)</b><audio controls src="${esc(p.narration_url)}" style="width:100%;margin-top:6px"></audio></div>` : ''}
    ${p.opts.narration && !p.opts.voice_first ? `<div class="card" style="margin-top:20px" id="voiceBox"><b>Sesler</b> <span class="dim small">Anlatıcıyı ve konuşan karakterleri bu filmde başka seslerle deneyin. Yalnız sesi değişen planlar yeniden seslendirilir.</span>
      ${speakersOf(p).map(sp => `<div style="margin-top:10px"><div class="small"><b>${esc(sp.name)}</b> <span class="dim">· ${sp.lines} plan</span></div><div class="row tight" style="flex-wrap:wrap;gap:8px;margin-top:4px"><select data-vsel="${esc(sp.id)}" data-cur="${esc(sp.cur)}" style="flex:1;min-width:200px"><option value="${esc(sp.cur)}">${sp.cur ? 'Bu filme seçilen ses' : esc(sp.def)}</option></select><button class="small" type="button" data-vprev="${esc(sp.id)}">▶ Örnek</button></div></div>`).join('')}
      <div class="row tight" style="margin-top:12px"><button class="small gold" id="voicesGo" type="button">Değişen sesleri uygula ve yeniden seslendir</button></div>
      <audio id="narrAudio" style="display:none"></audio></div>
    <h2 style="margin-top:20px">Seslendirme</h2><div class="stack">${(p.scenes || []).filter(s => s.narration).map(s => `<div class="card sc"><div class="num">${s.n}</div><div><div class="dim small">${esc(speakerName(p, s.speaker))}</div><div class="small">${esc(s.narration)}</div>${s.voice ? `<audio controls src="${esc(s.voice)}"></audio><div class="dim small">${s.voice_sec} sn${s.sec === 10 ? ' · sahne 10 sn' : ''}</div>` : s.status === 'working' ? '<div class="spin"></div>' : ''}${s.error ? `<div class="err">${esc(s.error)}</div>` : ''}
      <details><summary>Metni düzelt / yeniden seslendir</summary><textarea rows="2" data-pr="${s.n}">${esc(s.narration)}</textarea><button class="small" data-redo="${s.n}" style="margin-top:6px" ${working() ? 'disabled' : ''}>Yeniden seslendir</button></details></div></div>`).join('')}</div>` : ''}
    ${p.opts.ready ? '' : `<p class="dim small" style="margin-top:16px">Sıradaki adım video klip üretimi: tahmini ≈ $${p.video_estimate.toFixed(2)} (fal.ai bakiyenizden düşer).</p>`}
    ${bar(itemErrors(p) ? `<button onclick="act({action:'retry'})">Eksikleri tamamla</button>` : '', p.opts.ready ? 'Onayla ve kurguya geç →' : 'Onayla ve videoları üret →')}`;
    $('#remusic').onclick = () => act({ action: 'music', prompt: $('#mp').value }, 'Müzik yeniden besteleniyor…');
    $('#nomusic').onclick = () => act({ action: 'nomusic' }, 'Müziksiz devam edilecek');
    $('#up').onchange = async e => { const f = e.target.files[0]; if (!f) return; toast('Yükleniyor…'); const r = await fetch(`/api/sinema/projects/${p.id}/music`, { method: 'POST', headers: { 'Content-Type': f.type || 'audio/mpeg' }, body: f }); if (r.ok) { toast('Müzik yüklendi'); projectView(p.id, true); } else toast('Yüklenemedi', true); };
    el.querySelectorAll('[data-redo]').forEach(b => b.onclick = () => act({ action: 'redo', kind: 'voice', id: +b.dataset.redo, prompt: el.querySelector(`[data-pr="${b.dataset.redo}"]`).value }, 'Yeniden seslendiriliyor…'));
    el.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => act({ action: 'redo', kind: 'sfx', id: +b.dataset.fx, prompt: el.querySelector(`[data-fxp="${b.dataset.fx}"]`).value }, 'Ses efekti yeniden üretiliyor…'));
    if ($('#voiceBox')) {
      let VL = []; const sels = [...document.querySelectorAll('[data-vsel]')];
      const defs = Object.fromEntries(speakersOf(p).map(sp => [sp.id, sp.def]));
      api('/voices').then(v => {
        VL = v; const G = { male: 'erkek', female: 'kadın' };
        sels.forEach(sel => { const cur = sel.dataset.cur; sel.innerHTML = `<option value="" ${!cur ? 'selected' : ''}>— ${esc(defs[sel.dataset.vsel])} —</option>` + v.map(x => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}${x.labels.gender ? ' · ' + esc(G[x.labels.gender] || x.labels.gender) : ''}${x.labels.accent ? ' · ' + esc(x.labels.accent) : ''}</option>`).join(''); });
      }).catch(e => toast(e.message, true));
      document.querySelectorAll('[data-vprev]').forEach(b => b.onclick = () => { const sel = sels.find(x => x.dataset.vsel === b.dataset.vprev); const v = VL.find(x => x.id === sel.value); const a = $('#narrAudio'); if (!v || !v.preview) return toast('Önce listeden bir ses seçin (varsayılan sesin örneği burada yok)', true); a.src = v.preview; a.play(); });
      $('#voicesGo').onclick = () => {
        const ch = sels.filter(s => s.value !== s.dataset.cur); if (!ch.length) return toast('Hiçbir ses değişmedi');
        const body = { action: 'voices', chars: {} }; ch.forEach(s => { if (s.dataset.vsel === 'anlatici') body.narrator = s.value; else body.chars[s.dataset.vsel] = s.value; });
        if (confirm(`${ch.map(s => speakersOf(p).find(x => x.id === s.dataset.vsel).name).join(', ')} için seçilen seslerle ilgili planlar yeniden seslendirilecek (ElevenLabs kredisi harcar). Devam edilsin mi?`)) act(body, 'Yeniden seslendiriliyor…');
      };
    }
    bindApprove(() => p.opts.ready || confirm(`Video klipler üretilecek (tahmini ≈ $${p.video_estimate.toFixed(2)}). Devam edilsin mi?`));
  },

  videos(p, el) {
    const lipTodo = (p.scenes || []).filter(s => s.video && !s.still && !s.card && !s.lipsync && speaksUI(s));
    el.innerHTML = `<p class="mute">Her sahnenin videosu. Bozuk görünen (yüz bozulması, garip hareket) klibi hareket tarifini sadeleştirip yeniden üretin.</p>
    ${lipTodo.length ? `<div class="card" style="margin-bottom:12px"><b>Dudak senkronu</b> <span class="dim small">— karakterin konuştuğu ${lipTodo.length} sahnede ağız hareketi sese göre yeniden işlenir (≈ $${(lipTodo.length * 0.07).toFixed(2)}).</span><div style="margin-top:8px"><button class="small gold" id="lipgo" ${working() ? 'disabled' : ''}>Konuşan sahnelere uygula</button></div></div>` : ''}
    <div class="grid">${(p.scenes || []).map(s => `<div class="card media"><div class="vis"><span class="n">${s.n}</span>${s.card ? `<div class="ph" style="background:#000;color:#fff;text-align:center;padding:10px">${esc(s.overlay || 'Siyah kart')}</div>` : s.still && !s.video ? `<div style="position:relative"><img src="${esc(s.image || '')}" style="width:100%;display:block"><span class="dim small" style="position:absolute;left:6px;bottom:6px;background:#000a;padding:2px 6px;border-radius:6px">Durağan kare</span></div>` : s.video ? `<video src="${esc(s.video)}" controls muted loop playsinline preload="metadata" poster="${esc(s.image || '')}"></video>` : s.image ? `<img src="${esc(s.image)}" style="opacity:.45">${s.status === 'working' ? '<div class="spin" style="position:absolute"></div>' : ''}` : '<div class="ph">Kare yok</div>'}</div>
      <div class="bd"><div class="small">${esc(s.what)}</div>${s.error ? `<div class="err">${esc(s.error)}</div>` : ''}${s.lipsync ? '<div class="dim small">🗣 Dudak senkronlu</div>' : ''}${s.lip_note ? `<div class="dim small">⚠ ${esc(s.lip_note)}</div>` : ''}
      ${mediaUp(s)}
      <details style="margin-top:6px"><summary>Hareketi düzelt / yeniden üret</summary><textarea rows="3" data-pr="${s.n}">${esc(s.motion_en)}</textarea><button class="small" data-redo="${s.n}" style="margin-top:6px" ${working() ? 'disabled' : ''}>Yeniden üret</button></details></div></div>`).join('')}</div>
    ${bar(itemErrors(p) ? `<button onclick="act({action:'retry'})">Eksikleri tamamla</button>` : '', 'Onayla ve kurguya geç →')}`;
    el.querySelectorAll('video').forEach(v => { v.onmouseenter = () => v.play().catch(() => {}); v.onmouseleave = () => v.pause(); });
    bindMediaUp(p, el);
    const lg = $('#lipgo'); if (lg) lg.onclick = () => act({ action: 'lipsync' }, 'Dudak senkronu başlatıldı');
    el.querySelectorAll('[data-redo]').forEach(b => b.onclick = () => act({ action: 'redo', kind: 'video', id: +b.dataset.redo, prompt: el.querySelector(`[data-pr="${b.dataset.redo}"]`).value }, 'Yeniden üretiliyor…'));
    bindApprove();
  },

  edit(p, el) {
    el.innerHTML = `<div class="card mute">Klipler birleştiriliyor; ekran yazıları, geçişler, anlatım ve müzik ekleniyor. Bu adım GitHub Actions'ta birkaç dakika sürer.</div>`;
  },

  done(p, el) {
    const f = p.final || {};
    el.innerHTML = f.url ? `<div class="final stack"><video src="${esc(f.url)}" controls playsinline></video>
      <div class="row tight"><a class="btn gold" href="${esc(f.url)}" download="${esc((p.title || 'video').replace(/[^\wığüşöçİĞÜŞÖÇ -]/g, ''))}.mp4" target="_blank">⬇ MP4 indir</a>
      <span class="dim small">${f.sec ? f.sec + ' sn · ' : ''}${f.mb ? f.mb + ' MB' : ''}</span>
      <select id="aspectSel" style="width:auto" title="Format">${[['16:9', 'Yatay 16:9'], ['1:1', 'Kare 1:1'], ['9:16', 'Dikey 9:16']].map(([v, t]) => `<option value="${v}" ${(p.opts.aspect || '1:1') === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <button class="small" id="reedit">Kurguyu yeniden yap</button>
      ${!f.cleaned && (p.scenes || []).some(s => s.video && !s.still && !s.card && !s.lipsync && speaksUI(s)) ? '<button class="small" id="lipfix">Dudak senkronu uygula</button>' : ''}
      ${f.cleaned ? '' : '<button class="small" id="clean">Ara dosyaları sil (depolama aç)</button>'}</div>
      ${subsBox(p)}
      <p class="dim small">Bir sahneyi değiştirmek için yukarıdaki aşama çizgisinden ilgili aşamaya dönün; onayladığınızda yalnızca değişen kısımlar yeniden üretilir.</p>
      ${f.cleaned ? '' : `<details class="card"><summary style="font-size:15px;color:var(--ink)"><b>Ekran yazılarını düzelt</b> <span class="dim">— yeni üretim yapmadan, yalnızca kurgu yeniden yapılır (ücretsiz)</span></summary>
        <div class="stack" style="margin-top:12px">${(p.scenes || []).map(s => `<div class="sc"><div class="num" style="font-size:18px">${s.n}</div><div><div class="dim small">${esc(s.what)}</div><textarea data-ov="${s.n}" rows="${Math.max(1, (s.overlay || '').split('\n').length)}" placeholder="(yazı yok)">${esc(s.overlay)}</textarea></div></div>`).join('')}</div>
        <div style="margin-top:12px"><button class="gold" id="ovsave">Kaydet ve kurguyu yeniden yap</button></div></details>`}</div>`
      : '<div class="card mute">Video bulunamadı.</div>';
    const lf = $('#lipfix'); if (lf) lf.onclick = () => act({ action: 'lipsync' }, 'Dudak senkronu başlatıldı — bitince “Onayla ve kurguya geç”e basın');
    el.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => act({ action: 'subtitles', lang: b.dataset.sub }, b.dataset.sub === 'tr' ? 'Türkçe altyazı hazırlanıyor…' : 'Altyazı çevriliyor (1–3 dk)…'));
    if (Object.values((p.final && p.final.subs) || {}).some(x => x.working)) pollTimer = setTimeout(() => location.hash === '#/p/' + p.id && projectView(p.id, true), 5000);
    const re = $('#reedit'); if (re) re.onclick = async () => { const as = $('#aspectSel'); if (as && as.value !== (p.opts.aspect || '1:1')) await api(`/projects/${p.id}/action`, { method: 'POST', body: { action: 'save', aspect: as.value } }); await api(`/projects/${p.id}/action`, { method: 'POST', body: { action: 'goto', stage: 'videos' } }); act({ action: 'approve' }, 'Kurgu yeniden başlatıldı'); };
    const ov = $('#ovsave'); if (ov) ov.onclick = async () => {
      const scenes = (p.scenes || []).map(s => ({ n: s.n, overlay: el.querySelector(`[data-ov="${s.n}"]`).value }));
      try {
        await api(`/projects/${p.id}/action`, { method: 'POST', body: { action: 'save', scenes } });
        await api(`/projects/${p.id}/action`, { method: 'POST', body: { action: 'goto', stage: 'videos' } });
        act({ action: 'approve' }, 'Yazılar kaydedildi, kurgu yeniden yapılıyor…');
      } catch (e) { toast(e.message, true); }
    };
    const cl = $('#clean'); if (cl) cl.onclick = async () => { if (!confirm('Klipler, sesler ve müzik silinecek (kareler ve son video kalır). Sonradan kurguyu yeniden yapmak için klipleri tekrar üretmek gerekir. Emin misiniz?')) return; const r = await api(`/projects/${p.id}/action`, { method: 'POST', body: { action: 'cleanup' } }); toast(r.ok ? `${r.removed} dosya silindi` : 'Silinemedi: ' + r.error, !r.ok); projectView(p.id, true); };
  },
};

/* ---------- sinema ayarları ---------- */
const GROUPS = [
  ['claude', 'Claude (senaryo, karakter, sahne planı)', 'Eğitim platformundaki gibi Claude aboneliğinizle GitHub Actions üzerinde çalışır.'],
  ['fal', 'fal.ai (görsel ve video)', 'Tek anahtarla Kling, Veo, Hailuo, Seedance ve görsel modelleri.'],
  ['eleven', 'ElevenLabs (anlatım ve müzik)', ''],
  ['kurgu', 'Kurgu', 'Son videonun görünümü.'],
];
const VOICE_TYPES = [['erkek', 'Erkek'], ['yasli_erkek', 'Yaşlı erkek'], ['kadin', 'Kadın'], ['yasli_kadin', 'Yaşlı kadın'], ['cocuk', 'Çocuk'], ['spiker', 'Spiker']];
function speakerName(p, sp) { if (!sp || sp === 'anlatici') return 'Anlatıcı'; if (sp === 'radyo') return 'Radyo / anons'; const c = (p.characters || []).find(c => c.id === sp); return c ? c.name : 'Anlatıcı'; }
function speakerOpts(p, cur) { return [['anlatici', 'Anlatıcı'], ['radyo', 'Radyo / anons'], ...(p.characters || []).map(c => [c.id, c.name])].map(([v, n]) => `<option value="${esc(v)}" ${(cur || 'anlatici') === v ? 'selected' : ''}>${esc(n)}</option>`).join(''); }
const TESTS = { fal: 'fal', eleven: 'eleven', claude: 'github' };
async function panelView() {
  app.innerHTML = '<div class="spin"></div>';
  const { fields, keys } = await api('/settings');
  const by = g => fields.filter(f => f.group === g);
  const fieldHtml = f => `<div><label>${esc(f.label)}</label>${f.k.startsWith('eleven_voice')
      ? `<div class="row tight" style="flex-wrap:nowrap"><select data-f="${f.k}" data-voice style="flex:1"><option value="${esc(f.value)}">${esc(f.value || (f.k === 'eleven_voice' ? '— platformun varsayılan sesi —' : '— anlatıcı sesi —'))}</option></select>${f.k === 'eleven_voice' ? '<button class="small" id="voices" type="button">Sesleri getir</button>' : ''}</div>`
      : f.options ? `<select data-f="${f.k}">${[...new Set([...f.options, f.value].filter(Boolean))].map(o => `<option ${o === f.value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : `<input data-f="${f.k}" value="${esc(f.value)}">`}${f.help ? `<div class="help">${esc(f.help)}</div>` : ''}</div>`;
  const key = (ok, name) => `<span class="conn"><span class="dot ${ok ? 'ok' : 'bad'}"></span>${ok ? `${name} tanımlı` : `<span class="err">${name} eksik</span>`}</span>`;
  app.innerHTML = `<h1>Sinema ayarları</h1><p class="mute">API anahtarları eğitim platformuyla ortaktır ve sunucudaki <code>.env</code> dosyasında durur; burada yalnızca modeller ve kurgu ayarları seçilir.</p>
  <div class="card row" style="gap:18px">${key(keys.fal, 'FAL_KEY')}${key(keys.eleven, 'ELEVENLABS_API_KEY')}${key(keys.github, 'GITHUB_TOKEN')}<span class="dim small">Depo: ${esc(keys.repo)}</span></div>
  <div class="card" style="margin-top:14px"><h3>Ücretsiz üretim</h3><div class="mute small">"Ücretsiz taslak" filmlerin görselleri için. <b>Cloudflare Workers AI</b>: <a target="_blank" href="https://dash.cloudflare.com/sign-up">ücretsiz hesap</a> → sağ üstte hesap menüsü → <b>Account ID</b>'yi kopyalayın; <a target="_blank" href="https://dash.cloudflare.com/profile/api-tokens">API Tokens</a> → Create Token → <b>Workers AI</b> şablonu. Günde yaklaşık 170 görsel bedava. Girilmezse ya da kota dolarsa <b>Pollinations</b> kullanılır (anahtarsız da çalışır, 15 sn'de bir görsel; <a target="_blank" href="https://enter.pollinations.ai">enter.pollinations.ai</a> anahtarı hızlandırır).<br>Durum: Cloudflare ${keys.cf ? '<b style="color:#3f9d5a">kayıtlı</b>' : 'girilmemiş'} · Pollinations anahtarı ${keys.poll ? '<b style="color:#3f9d5a">kayıtlı</b>' : 'yok (anahtarsız)'}</div>
    <div class="row tight" style="margin-top:10px;flex-wrap:wrap;gap:8px"><input id="cfacc" autocomplete="off" placeholder="Cloudflare Account ID" style="flex:1;min-width:200px"><input id="cftok" type="password" autocomplete="off" placeholder="Cloudflare API token" style="flex:1;min-width:200px"><input id="pollkey" type="password" autocomplete="off" placeholder="Pollinations anahtarı (isteğe bağlı)" style="flex:1;min-width:200px"><button class="small gold" id="savefree" type="button">Kaydet</button></div></div>
  <div class="card" style="margin-top:14px"><h3>fal.ai anahtarı</h3>
    <div class="mute small">${keys.fal ? `Kayıtlı (…${esc(keys.fal_tail)}). Değiştirmek için yenisini yapıştırın.` : '<span class="err">Girilmemiş.</span> <a target="_blank" href="https://fal.ai/dashboard/keys">fal.ai/dashboard/keys</a> sayfasında “Add key” → izin olarak <b>API</b> seçin → oluşan anahtarı buraya yapıştırın.'} Bu anahtar platformun tamamında (eğitim videolarının sinematik stili dahil) kullanılır.</div>
    <div class="row tight" style="margin-top:10px;flex-wrap:nowrap"><input id="falkey" type="password" autocomplete="off" placeholder="fal.ai anahtarı (ör. 1a2b3c…:4d5e6f…)" style="flex:1"><button class="gold small" id="savefal" type="button">Anahtarı kaydet</button></div></div>
  <div class="grid wide" style="margin-top:14px;align-items:start">${GROUPS.map(([g, name, desc]) => `<div class="card"><h2>${esc(name)}</h2>${desc ? `<div class="mute small">${esc(desc)}</div>` : ''}
    ${by(g).map(fieldHtml).join('')}
    ${TESTS[g] ? `<div class="row tight" style="margin-top:14px"><button class="small" data-test="${g}" type="button">Test et</button><span class="conn" id="t-${g}"><span class="dot"></span><span class="dim">Test edilmedi</span></span></div>` : ''}</div>`).join('')}</div>
  <div class="bar"><button class="gold" id="savep">Kaydet</button></div>`;
  const collect = () => { const o = {}; document.querySelectorAll('[data-f]').forEach(i => o[i.dataset.f] = i.value); return o; };
  $('#savefal').onclick = async () => {
    const v = $('#falkey').value.trim(); if (!v) return toast('Anahtarı yapıştırın', true);
    try { await api('/keys', { method: 'POST', body: { fal_key: v } }); const r = await api('/test/fal', { method: 'POST' }); toast(r.ok ? 'fal.ai anahtarı kaydedildi ve doğrulandı' : r.msg, !r.ok); panelView(); }
    catch (e) { toast(e.message, true); }
  };
  $('#savefree').onclick = async () => {
    const body = { cf_account: $('#cfacc').value.trim(), cf_token: $('#cftok').value.trim(), pollinations_key: $('#pollkey').value.trim() };
    if (!body.cf_account && !body.cf_token && !body.pollinations_key) return toast('Bilgileri yapıştırın', true);
    if (!!body.cf_account !== !!body.cf_token) return toast('Cloudflare için Account ID ve API token birlikte girilmeli', true);
    try { await api('/keys', { method: 'POST', body }); toast('Kaydedildi'); panelView(); } catch (e) { toast(e.message, true); }
  };
  $('#savep').onclick = async () => { try { await api('/settings', { method: 'POST', body: collect() }); toast('Kaydedildi'); panelView(); } catch (e) { toast(e.message, true); } };
  // Kütüphaneden ses bulma paneli (Anlatıcı sesi alanının altında)
  { const host = document.querySelector('[data-f=eleven_voice]'); const fld = host && host.closest('.row') ? host.closest('.row').parentElement : null;
    if (fld) fld.insertAdjacentHTML('afterend', `<div class="card" id="vlibBox" style="margin:8px 0;padding:12px"><div class="row tight" style="justify-content:space-between;align-items:center"><b>ElevenLabs kütüphanesinden ses bul</b><button class="small" type="button" id="vlibOpen">Türkçe sesleri göster</button></div>
      <div id="vlib" style="display:none;margin-top:10px"><div class="row tight" style="gap:6px;flex-wrap:wrap"><select id="vg"><option value="">Cinsiyet: hepsi</option><option value="male">Erkek</option><option value="female">Kadın</option></select><select id="va"><option value="">Yaş: hepsi</option><option value="young">Genç</option><option value="middle_aged">Orta yaş</option><option value="old">Yaşlı</option></select><input id="vq" placeholder="Ara (ör. anlatıcı, sıcak, genç)" style="flex:1;min-width:140px"><button class="small" type="button" id="vgo">Ara</button></div>
      <div class="dim small" style="margin:6px 0">▶ ile dinleyin, beğendiğinizi “Ekle” ile hesabınıza ekleyin; sonra yukarıdaki listelerden seçip Kaydet’e basın.</div><div id="vres" class="stack" style="max-height:420px;overflow:auto"></div></div></div>`); }
  const vSearch = async () => { const box = $('#vres'); box.innerHTML = '<div class="spin"></div>';
    try { const qs = new URLSearchParams({ lang: 'tr', gender: $('#vg').value, age: $('#va').value, q: $('#vq').value.trim() });
      const L = await api('/voices/library?' + qs);
      const AGE = { young: 'genç', middle_aged: 'orta yaş', old: 'yaşlı' }, G = { male: 'erkek', female: 'kadın' };
      box.innerHTML = L.length ? L.map((v, i) => `<div class="card" style="padding:8px 10px"><div class="row tight" style="justify-content:space-between;align-items:center;gap:8px"><div style="flex:1;min-width:0"><b>${esc(v.name)}</b> <span class="dim small">${[G[v.gender], AGE[v.age], v.accent, v.descriptive, v.use_case].filter(Boolean).map(esc).join(' · ')}</span>${v.description ? `<div class="dim small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(v.description)}</div>` : ''}</div><button class="small" type="button" data-vadd="${i}">Ekle</button></div>${v.preview ? `<audio controls preload="none" src="${esc(v.preview)}" style="width:100%;height:32px;margin-top:6px"></audio>` : ''}</div>`).join('') : '<div class="dim">Sonuç yok; filtreleri değiştirin.</div>';
      box.querySelectorAll('[data-vadd]').forEach(b => b.onclick = async () => { const v = L[+b.dataset.vadd]; b.disabled = true;
        try { await api('/voices/add', { method: 'POST', body: { owner: v.owner, voice_id: v.voice_id, name: v.name } }); toast(`${v.name} hesabınıza eklendi; listelerden seçebilirsiniz`); b.textContent = 'Eklendi'; $('#voices').click(); }
        catch (e) { toast(e.message, true); b.disabled = false; } });
    } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; } };
  if ($('#vlibOpen')) { $('#vlibOpen').onclick = () => { $('#vlib').style.display = 'block'; $('#vlibOpen').style.display = 'none'; vSearch(); }; $('#vgo').onclick = vSearch; $('#vq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); vSearch(); } }; }
  $('#voices').onclick = async () => {
    try {
      const v = await api('/voices');
      document.querySelectorAll('[data-voice]').forEach(sel => { const cur = sel.value;
        sel.innerHTML = `<option value="">${sel.dataset.f === 'eleven_voice' ? '— platformun varsayılan sesi —' : '— anlatıcı sesi —'}</option>` + v.map(x => `<option value="${esc(x.id)}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}${x.labels.gender ? ' · ' + esc(x.labels.gender) : ''}${x.labels.age ? ' · ' + esc(x.labels.age) : ''}${x.labels.accent ? ' · ' + esc(x.labels.accent) : ''}</option>`).join(''); });
      toast(v.length + ' ses getirildi; seçip Kaydet’e basın');
    } catch (e) { toast(e.message, true); }
  };
  document.querySelectorAll('[data-test]').forEach(b => b.onclick = async () => {
    const g = b.dataset.test, out = $('#t-' + g);
    const show = (ok, msg) => out.innerHTML = `<span class="dot ${ok === null ? '' : ok ? 'ok' : 'bad'}"></span><span class="${ok === false ? 'err' : ok ? '' : 'dim'}">${esc(msg)}</span>`;
    show(null, 'Test ediliyor…'); b.disabled = true;
    try { await api('/settings', { method: 'POST', body: collect() }); const r = await api('/test/' + TESTS[g], { method: 'POST' }); show(r.ok, r.msg); }
    catch (e) { show(false, e.message); }
    b.disabled = false;
  });
}

render();
