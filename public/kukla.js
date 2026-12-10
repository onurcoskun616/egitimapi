// Kukla Stüdyosu: Podcast konuşmacılarına kodla çizilen (kukla) karakter tasarlama — canlı önizleme, referans görselden üretme.
// Karakterler Podcast ayarlarında saklanır; Podcast bölümünde "Kukla animasyonu" video tarzı seçilince bu karakterler konuşur.
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const K = window.KuklaChar;
let HEADS = {}, KAFAPOLL = 0;
let LIB = { items: [], jobs: [] }, LIBPOLL = 0, FULL = true;
let S = null, CUR = 0, SPEC = null, DIRTY = false, BG = 'atolye', TALK = true, RAF = 0, REFPOLL = 0;

async function api(path, opts = {}) {
  const r = await fetch('/api/podcast' + path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) }, body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) { location.href = '/#/giris'; throw new Error('Yönetici girişi gerekli'); }
  if (!r.ok) throw new Error(j.error || 'Hata ' + r.status);
  return j;
}
function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => t.hidden = true, bad ? 6000 : 2800); }

const SKINS = ['#fde0c5', '#f3cda6', '#e9b98d', '#d9a77c', '#c68b5e', '#a8714a', '#7d4f32', '#5a3825'];
const HAIRS = ['#2a211c', '#4b3426', '#6b3e26', '#a0522d', '#c8a25a', '#e3c77d', '#9a9ea4', '#d9d9d9', '#b03a2e'];
const CLOTH = ['#2f4f7f', '#e67e22', '#c0392b', '#27ae60', '#8e44ad', '#16a085', '#34495e', '#f1c40f', '#ecf0f1', '#2b2835', '#7f8c8d', '#d35400'];
const GROUPS = [
  ['Beden', [['age', 'Yaş'], ['build', 'Yapı'], ['height', 'Boy']]],
  ['Yüz', [['skin', 'Ten rengi', SKINS], ['head', 'Kafa biçimi'], ['eyes', 'Gözler'], ['eye_color', 'Göz rengi', ['#2b2835', '#5a3825', '#3b6ea5', '#3e8e5c']], ['brows', 'Kaşlar'], ['cheeks', 'Yanak allığı'], ['mole', 'Ben']]],
  ['Saç', [['hair', 'Saç modeli'], ['hair_color', 'Saç rengi', HAIRS]]],
  ['Yüz detayları', [['mustache', 'Bıyık'], ['beard', 'Sakal'], ['glasses', 'Gözlük'], ['glasses_color', 'Gözlük rengi', ['#2b2835', '#8e6b3a', '#c0392b', '#2e86de']]]],
  ['Başlık', [['hat', 'Tür'], ['hat_color', 'Renk', CLOTH]]],
  ['Kıyafet', [['outfit', 'Tür'], ['top_color', 'Üst / ana renk', CLOTH], ['bottom_color', 'Pantolon / alt renk', CLOTH], ['accent_color', 'İkinci renk (yaka, kravat, önlük)', CLOTH], ['shoes_color', 'Ayakkabı', ['#2b2835', '#5d4037', '#7f8c8d', '#ecf0f1', '#c0392b']]]],
];

function field([k, label, sw]) {
  const v = SPEC[k];
  if (K.OPTIONS[k]) return `<div><label>${label}</label><select data-k="${k}">${Object.entries(K.OPTIONS[k]).map(([a, b]) => `<option value="${a}" ${a === v ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></div>`;
  if (k === 'height') return `<div><label>${label}</label><input type="range" data-k="height" min="0.85" max="1.12" step="0.01" value="${v}"></div>`;
  if (typeof K.DEFAULT[k] === 'boolean') return `<div><label>${label}</label><label class="switch" style="margin:4px 0"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}> ${v ? 'Var' : 'Yok'}</label></div>`;
  return `<div><label>${label}</label><div class="col"><input type="color" data-k="${k}" value="${v}"><div class="sw">${(sw || []).map(c => `<span data-sw="${k}" data-c="${c}" style="background:${c}" title="${c}"></span>`).join('')}</div></div></div>`;
}

function frame(t) {
  // canlı önizleme: konuşma (ağız şekilleri sırayla), göz kırpma, jest
  const mouths = ['X', 'B', 'C', 'D', 'C', 'E', 'B', 'F', 'A', 'G', 'C', 'H', 'B', 'X'];
  const talking = TALK && (t % 6) < 4.2;
  const m = talking ? mouths[Math.floor(t * 9) % mouths.length] : 'X';
  const bl = (t % 3.7) < 0.14 ? Math.sin(Math.PI * (t % 3.7) / 0.14) : 0;
  const g = talking ? 0.6 + 0.4 * Math.sin(t * 2) : 0;
  const st = { mouth: m, blink: bl, look: [talking && Math.sin(t * 0.7) > 0.5 ? 0 : 0.9, 0.1], tilt: 2 * Math.sin(t * 1.3) + (talking ? 2.5 * Math.sin(t * 2.6) : 0), nod: 2.5 * Math.sin(t * 2), brow: talking ? 0.4 : 0.15, breath: 0.5 + 0.5 * Math.sin(t * 1.6), armL: [15, 6], armR: talking ? [16 + g * 36, 8 + g * 130] : [15, 6] };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${BG === 'yok' ? '-420 -1000 840 1040' : FULL ? '0 0 1920 1080' : '480 350 1060 662'}" preserveAspectRatio="xMidYMid meet">${BG === 'yok' ? '<rect x="-420" y="-1000" width="840" height="1040" fill="#3a4a6b"/>' : /^lib:/.test(BG) ? `<image href="${esc((LIB.items.find(x => 'lib:' + x.id === BG) || {}).url || '')}" width="1920" height="1080" preserveAspectRatio="xMidYMid slice"/>` : K.background(BG)}<g transform="${BG === 'yok' ? '' : FULL ? 'translate(960 1010) scale(0.78)' : 'translate(1010 1010) scale(0.78)'}">${K.svg(SPEC, st, 1, { headUrl: SPEC.photo_head ? HEADS[SPEC.photo_head.path] : null, uid: 'p' })}</g></svg>`;
}
let LAST = 0;
function loop(ts) { const v = $('#view'); if (v && ts - LAST > 45) { LAST = ts; v.innerHTML = frame(ts / 1000); } RAF = requestAnimationFrame(loop); }

async function load() {
  const j = await api('/settings'); S = j.settings;
  LIB = await api('/kukla/lib').catch(() => ({ items: [], jobs: [] }));
  HEADS = await api('/kukla/heads').catch(() => ({}));
  const m = location.hash.match(/h=(\d+)/); if (m && S.hosts[+m[1]]) CUR = +m[1];
  pick(CUR);
}
function pick(i) {
  if (DIRTY && !confirm('Kaydedilmemiş değişiklikler var. Yine de geçilsin mi?')) return;
  CUR = i; history.replaceState(null, '', '#h=' + i);
  const h = S.hosts[i]; SPEC = K.clean(h.kukla || K.sample(i)); DIRTY = false; draw();
}
function draw() {
  cancelAnimationFrame(RAF); clearInterval(REFPOLL);
  const h = S.hosts[CUR];
  app.innerHTML = `
    <h1 style="margin-bottom:2px">Kukla karakterleri</h1>
    <p class="mute">Podcast konuşmacılarınıza çizgi film karakteri tasarlayın. Podcast bölümünde video tarzı olarak <b>Kukla animasyonu</b>nu seçtiğinizde bu karakterler kendi sesleriyle, dudakları sese uyarak konuşur. Tamamen kodla çizilir; ücretsizdir.</p>
    <div class="hosts">${S.hosts.map((x, k) => x.hidden ? '' : `<span class="chip ${k === CUR ? 'on' : ''}" data-h="${k}"><span class="dot" style="background:${esc(x.color || '#e0a458')}"></span>${esc(x.name)}${x.kukla ? ' ✓' : ''}</span>`).join('')}</div>
    <div class="ed">
      <div class="stage card">
        <div class="view" id="view"></div>
        <div class="row tight" style="margin-top:10px;gap:10px;align-items:center">
          <select id="bg" style="max-width:220px">${Object.entries({ ...K.BGS, ...Object.fromEntries(LIB.items.map(x => ['lib:' + x.id, '★ ' + x.name])), yok: 'Arka plansız' }).map(([k, n]) => `<option value="${k}" ${k === BG ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
          <label class="switch" style="margin:0"><input type="checkbox" id="talk" ${TALK ? 'checked' : ''}> Konuşturarak göster</label>
          <label class="switch" style="margin:0" title="Videodaki geniş açı gibi tüm kareyi göster"><input type="checkbox" id="full" ${FULL ? 'checked' : ''}> Tam kare</label>
        </div>
        <div class="acts">
          <button class="gold" id="save">💾 ${esc(h.name)} için kaydet</button>
          <button id="rand">🎲 Rastgele</button>
          <button id="reset">↺ Kayıtlı hâline dön</button>
          ${h.kukla ? '<button class="small danger" id="del">Karakteri sil</button>' : ''}
        </div>
        <p class="small dim" id="dirty" style="margin-top:6px">${h.kukla ? '' : 'Bu konuşmacının kayıtlı karakteri yok; gördüğünüz örnek karakterdir.'}</p>
      </div>
      <div>
        <div class="refbox" style="border-style:solid">
          <b>🗿 Kafa</b>
          <div class="row tight" style="gap:14px;margin:6px 0">
            <label style="display:flex;gap:6px;align-items:center;margin:0;cursor:pointer"><input type="radio" name="hm" value="cizim" ${SPEC.head_mode !== 'foto' ? 'checked' : ''} style="width:auto"> Çizim kafa</label>
            <label style="display:flex;gap:6px;align-items:center;margin:0;cursor:pointer"><input type="radio" name="hm" value="foto" ${SPEC.head_mode === 'foto' ? 'checked' : ''} style="width:auto"> Gerçek fotoğraf kafa (Koca Kafalar tarzı)</label>
          </div>
          ${SPEC.head_mode === 'foto' ? `<p class="small mute" style="margin:4px 0 8px">Gerçek yüz fotoğrafı büyük kafa olarak çizgi gövdenin üstüne oturur; konuşurken çene sese göre açılıp kapanır, göz kırpar. Fotoğraftan saç ve yüz otomatik ayrılır (GitHub Actions, ücretsiz, 1–3 dk). En iyi sonuç: önden, yüzü net, ağzı kapalı, sade arka planlı fotoğraf. Fotoğraf yalnızca bu iş için kullanılır, sonra silinir; yalnızca izni olan kişilerin fotoğrafını kullanın (öğrenciler için veli onayı).</p>
            <input type="file" id="kafaf" accept="image/*" hidden><button class="small gold" id="kafabtn">📷 Fotoğraftan kafa yap</button> <span class="small" id="kafast">${SPEC.photo_head ? '✓ Kafa hazır' : 'Henüz fotoğraf yüklenmedi; önizlemede çizim kafa görünür.'}</span>
            <p class="small dim" style="margin:6px 0 0">Gerçek kafada saç, gözlük, şapka, bıyık gibi çizim ayarları kullanılmaz; gövde ve kıyafet ayarları geçerlidir.</p>` : ''}
        </div>
        <div class="refbox">
          <b>📷 Referans görselden üret</b>
          <p class="small mute" style="margin:4px 0 8px">Bir fotoğraf ya da çizim yükleyin; Claude görsele bakıp saç, yüz detayları, kıyafet ve renkleri bu çizim tarzına aktarır (1–3 dk, aboneliğinizden). Sonra istediğiniz ayrıntıyı aşağıdan düzeltirsiniz. Fotoğraf yalnızca bu iş için kullanılır ve sonra silinir. Gerçek kişilerin fotoğraflarını yalnızca izinleriyle, öğrencilerinkini veli onayıyla kullanın.</p>
          <input type="file" id="ref" accept="image/*" hidden><button class="small" id="refbtn">Görsel seç</button> <span class="small" id="refst"></span>
        </div>
        ${GROUPS.map(([t, fs]) => `<div class="grp"><h3>${t}</h3><div class="fields">${fs.map(field).join('')}</div></div>`).join('')}
      </div>
    </div>
    <h2 style="margin-top:28px">Arka plan kütüphanesi</h2>
    <p class="mute">Hazır mekânlara ek olarak kanalınıza özel arka planlar: bir kez üretilir, sonra bütün bölümlerde kullanılır. Podcast videosunda "Senaryoya göre değişsin" seçiliyse Claude bunları da seçer; uygun mekân yoksa (izin verdiyseniz) yenisini kendisi ürettirip buraya ekler.</p>
    <div class="card" style="margin-bottom:14px">
      <div class="row" style="gap:12px;align-items:flex-end;flex-wrap:wrap">
        <div style="min-width:200px;flex:1"><label class="small dim">Mekân adı</label><input id="lname" placeholder="Örn: Togg fabrikası montaj hattı"></div>
        <div style="min-width:260px;flex:2"><label class="small dim">Tarif (Türkçe, ne görünsün)</label><input id="ldesc" placeholder="Örn: beyaz robot kollar, yarı bitmiş araç gövdeleri, mavi ışıklı geniş hol"></div>
        <div><label class="small dim">Üretim</label><select id="lq"><option value="ucretsiz">Ücretsiz (Cloudflare / Pollinations)</option>${LIB.fal ? '<option value="fal">Kaliteli (fal.ai, ≈ 0,08 $)</option>' : ''}</select></div>
        <button class="gold" id="lgo">Üret</button>
        <input type="file" id="lfile" accept="image/*" hidden><button id="lup" title="Adı yazıp kendi görselinizi ekleyin">Kendi görselimi ekle</button>
      </div>
      <p class="small dim" style="margin:8px 0 0">Üretim 1–3 dk sürer (Claude tarifi görsel diline çevirir, sonra görsel çizilir). Görsel, karakterlerle uyumlu düz çizgi film tarzında, insansız ve yazısız üretilir.</p>
      <div id="ljobs"></div>
    </div>
    <div id="lgrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px">${LIB.items.length ? LIB.items.slice().reverse().map(x => `<div class="card" style="padding:8px"><img src="${esc(x.url)}" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block;cursor:pointer" data-lprev="${esc(x.id)}" title="Önizlemede göster"><div style="display:flex;justify-content:space-between;gap:6px;margin-top:6px;align-items:flex-start"><div><b style="font-size:13px">${esc(x.name)}</b><div class="small dim">${esc(x.desc || '')}</div><div class="small dim">${x.src === 'fal' ? 'fal.ai' : x.src === 'yukleme' ? 'yüklenen' : 'ücretsiz'}</div></div><button class="small danger" data-ldel="${esc(x.id)}" title="Sil">✕</button></div></div>`).join('') : '<p class="small dim">Henüz özel arka plan yok.</p>'}</div>`;
  document.querySelectorAll('[data-h]').forEach(c => c.onclick = () => pick(+c.dataset.h));
  const mark = () => { DIRTY = true; $('#dirty').textContent = 'Kaydedilmemiş değişiklik var.'; };
  app.querySelectorAll('[data-k]').forEach(el => el.oninput = el.onchange = () => {
    const k = el.dataset.k; SPEC[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : el.value;
    if (el.type === 'checkbox') el.parentNode.lastChild.textContent = el.checked ? ' Var' : ' Yok';
    if (k === 'outfit' && SPEC.outfit === 'takim' && SPEC.bottom_color === K.DEFAULT.bottom_color) { SPEC.bottom_color = SPEC.top_color; }
    SPEC = K.clean(SPEC); mark();
  });
  app.querySelectorAll('[data-sw]').forEach(el => el.onclick = () => { SPEC[el.dataset.sw] = el.dataset.c; const inp = app.querySelector(`input[data-k="${el.dataset.sw}"]`); if (inp) inp.value = el.dataset.c; mark(); });
  $('#bg').onchange = e => { BG = e.target.value; };
  $('#talk').onchange = e => { TALK = e.target.checked; };
  $('#full').onchange = e => { FULL = e.target.checked; };
  $('#save').onclick = async () => { try { const r = await api('/kukla', { method: 'POST', body: { host: CUR, spec: SPEC } }); S.hosts[CUR].kukla = r.spec; DIRTY = false; toast('Kaydedildi'); draw(); } catch (e) { toast(e.message, true); } };
  $('#rand').onclick = () => {
    const r = a => a[Math.floor(Math.random() * a.length)], ks = o => Object.keys(K.OPTIONS[o]);
    SPEC = K.clean({ ...SPEC, skin: r(SKINS), hair: r(ks('hair')), hair_color: r(HAIRS), eyes: r(ks('eyes')), mustache: Math.random() < 0.3 ? r(['ince', 'kalin', 'pala']) : 'yok', beard: Math.random() < 0.25 ? r(['kirli', 'kisa', 'uzun']) : 'yok', glasses: Math.random() < 0.3 ? r(['yuvarlak', 'kare']) : 'yok', hat: Math.random() < 0.35 ? r(ks('hat')) : 'yok', hat_color: r(CLOTH), outfit: r(ks('outfit')), top_color: r(CLOTH), bottom_color: r(CLOTH), accent_color: r(CLOTH), build: r(ks('build')) });
    DIRTY = true; draw();
  };
  $('#reset').onclick = () => { DIRTY = false; pick(CUR); };
  if ($('#del')) $('#del').onclick = async () => { if (!confirm(`${h.name} için kayıtlı karakter silinsin mi?`)) return; try { await api('/kukla', { method: 'POST', body: { host: CUR, spec: null } }); S.hosts[CUR].kukla = null; DIRTY = false; pick(CUR); } catch (e) { toast(e.message, true); } };
  $('#refbtn').onclick = () => $('#ref').click();
  $('#ref').onchange = () => {
    const f = $('#ref').files[0]; if (!f) return; if (f.size > 6e6) return toast('Görsel en fazla 6 MB olmalı', true);
    const rd = new FileReader(); rd.onload = async () => { try { await api('/kukla/ref', { method: 'POST', body: { host: CUR, data: rd.result } }); refPoll(); } catch (e) { toast(e.message, true); } }; rd.readAsDataURL(f);
  };
  const libReload = async () => { LIB = await api('/kukla/lib').catch(() => LIB); const keep = DIRTY; draw(); DIRTY = keep; };
  const showJobs = () => { const el = $('#ljobs'); if (!el) return; const js = (LIB.jobs || []).filter(j => j.status !== 'done' || Date.now() - j.started < 60000); el.innerHTML = js.map(j => `<div class="small" style="margin-top:6px">${j.status === 'working' ? '⏳' : j.status === 'done' ? '✓' : '⚠'} ${esc(j.name)}${j.status === 'error' ? ': ' + esc(j.error) : j.status === 'working' ? ' üretiliyor…' : ' eklendi'}</div>`).join(''); };
  showJobs();
  clearInterval(LIBPOLL);
  if ((LIB.jobs || []).some(j => j.status === 'working')) LIBPOLL = setInterval(async () => { const before = (LIB.jobs || []).filter(j => j.status === 'working').length; LIB = await api('/kukla/lib').catch(() => LIB); const now_ = (LIB.jobs || []).filter(j => j.status === 'working').length; if (now_ < before) libReload(); else showJobs(); }, 6000);
  $('#lgo').onclick = async () => { const name = $('#lname').value.trim(); if (!name) return toast('Mekân adı yazın', true); try { await api('/kukla/lib', { method: 'POST', body: { name, desc: $('#ldesc').value, quality: $('#lq').value } }); toast('Üretim başladı (1–3 dk)'); libReload(); } catch (e) { toast(e.message, true); } };
  $('#lup').onclick = () => { if (!$('#lname').value.trim()) return toast('Önce mekân adını yazın', true); $('#lfile').click(); };
  $('#lfile').onchange = () => { const f = $('#lfile').files[0]; if (!f) return; if (f.size > 9e6) return toast('Görsel en fazla 9 MB olmalı', true); const rd = new FileReader(); rd.onload = async () => { try { await api('/kukla/lib', { method: 'POST', body: { name: $('#lname').value.trim(), desc: $('#ldesc').value, data: rd.result } }); toast('Eklendi'); libReload(); } catch (e) { toast(e.message, true); } }; rd.readAsDataURL(f); };
  app.querySelectorAll('[data-ldel]').forEach(b => b.onclick = async () => { if (!confirm('Bu arka plan kütüphaneden silinsin mi? (Daha önce yapılmış videolar etkilenmez)')) return; try { await api('/kukla/lib', { method: 'POST', body: { remove: b.dataset.ldel } }); libReload(); } catch (e) { toast(e.message, true); } });
  app.querySelectorAll('[data-lprev]').forEach(im => im.onclick = () => { BG = 'lib:' + im.dataset.lprev; $('#bg').value = BG; window.scrollTo({ top: 0, behavior: 'smooth' }); });
  if (DIRTY) $('#dirty').textContent = 'Kaydedilmemiş değişiklik var.';
  refPoll(true);
  app.querySelectorAll('input[name=hm]').forEach(r => r.onchange = () => { SPEC.head_mode = r.value; DIRTY = true; draw(); });
  if ($('#kafabtn')) $('#kafabtn').onclick = () => $('#kafaf').click();
  if ($('#kafaf')) $('#kafaf').onchange = () => {
    const f = $('#kafaf').files[0]; if (!f) return; if (f.size > 9e6) return toast('Fotoğraf en fazla 9 MB olmalı', true);
    const rd = new FileReader(); rd.onload = async () => { try { await api('/kukla/kafa', { method: 'POST', body: { host: CUR, data: rd.result } }); kafaPoll(); } catch (e) { toast(e.message, true); } }; rd.readAsDataURL(f);
  };
  kafaPoll(true);
  RAF = requestAnimationFrame(loop);
}
function kafaPoll(quiet) {
  clearInterval(KAFAPOLL);
  const tick = async () => {
    let r; try { r = await api('/kukla/kafa/' + CUR); } catch { return; }
    const el = $('#kafast');
    if (r.status === 'working') { if (el) el.innerHTML = '<span class="spin" style="display:inline-block;width:12px;height:12px;vertical-align:middle"></span> Fotoğraf işleniyor (1–3 dk)…'; if ($('#kafabtn')) $('#kafabtn').disabled = true; return; }
    clearInterval(KAFAPOLL); if ($('#kafabtn')) $('#kafabtn').disabled = false;
    if (r.status === 'done' && !quiet && r.head) { HEADS[r.head.path] = r.url; SPEC = K.clean({ ...SPEC, head_mode: 'foto', photo_head: r.head, skin: r.head.skin || SPEC.skin }); DIRTY = true; draw(); toast('Kafa hazır — beğendiyseniz kaydedin'); }
    else if (r.status === 'error' && el) el.textContent = '⚠ ' + r.error;
  };
  KAFAPOLL = setInterval(() => { quiet = false; tick(); }, 5000); tick();
}
function refPoll(quiet) {
  clearInterval(REFPOLL);
  const tick = async () => {
    let r; try { r = await api('/kukla/ref/' + CUR); } catch { return; }
    const el = $('#refst'); if (!el) return clearInterval(REFPOLL);
    if (r.status === 'working') { el.innerHTML = '<span class="spin" style="display:inline-block;width:12px;height:12px;vertical-align:middle"></span> Claude görsele bakıyor (1–3 dk)…'; $('#refbtn').disabled = true; return; }
    clearInterval(REFPOLL); $('#refbtn').disabled = false;
    if (r.status === 'done' && !quiet && r.spec) { SPEC = K.clean(r.spec); DIRTY = true; draw(); $('#refst').textContent = '✓ Uygulandı' + (r.note ? ': ' + r.note : '') + ' Beğenmediğiniz ayrıntıyı düzeltip kaydedin.'; }
    else if (r.status === 'error') el.textContent = '⚠ ' + r.error;
  };
  REFPOLL = setInterval(() => { quiet = false; tick(); }, 5000); tick();
}

(async () => {
  const me = await fetch('/api/me').then(r => r.ok ? r.json() : {}).catch(() => ({}));
  if (!me.user || me.user.role !== 'admin') { location.href = '/#/giris'; return; }
  $('#top').hidden = false;
  try { await load(); } catch (e) { app.innerHTML = `<div class="card err">${esc(e.message)}</div>`; }
})();
