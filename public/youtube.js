// YouTube Stüdyosu arayüzü (yalnızca yönetici, bağımlılıksız)
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => n == null ? '—' : (+n).toLocaleString('tr-TR');
const short = n => n == null ? '—' : n >= 1e6 ? (n / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' Mn' : n >= 1e4 ? Math.round(n / 1e3).toLocaleString('tr-TR') + ' B' : num(n);
let pollTimer = null, ME_OK = false;
async function api(p, opts = {}) {
  const r = await fetch('/api/youtube' + p, { ...opts, headers: { 'Content-Type': 'application/json' }, body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) { location.href = '/#/giris'; throw new Error('Yönetici girişi gerekli'); }
  if (!r.ok) throw new Error(j.error || 'Hata ' + r.status);
  return j;
}
function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(t._t); t._t = setTimeout(() => t.hidden = true, bad ? 7000 : 3000); }
window.addEventListener('hashchange', render);
const LANGS = { tr: '🇹🇷 Türkçe (Türkiye)', en: '🌍 İngilizce (küresel)', es: '🇪🇸 İspanyolca (İspanya + Latin Amerika)', pt: '🇧🇷 Portekizce (Brezilya + Portekiz)', de: '🇩🇪 Almanca', fr: '🇫🇷 Fransızca' };
const DAYW = { tr: 'GÜN', en: 'DAY', es: 'DÍA', pt: 'DIA', de: 'TAG', fr: 'JOUR' };
const THEMES = { kirmizi: ['Kırmızı', '#ff2d2d'], turuncu: ['Turuncu', '#ff8a1f'], mavi: ['Mavi', '#2d8cff'], yesil: ['Yeşil', '#22c55e'], mor: ['Mor', '#a855f7'], sari: ['Sarı', '#facc15'] };
const TYPES = { gorsel: '🖼️ Görsel', sayi: 'Büyük rakam', baslik: 'Başlık', vurgu: 'Vurgulu cümle', kart: 'Kart', adimlar: 'Adımlar', madde: 'Numaralı madde', grafik: 'Mini grafik', liste: 'Onay listesi', ikonlar: 'İkon kartları', cta: 'Kapanış çağrısı', mek: '⚙️ 3D adım', terminal: 'Terminal', dalga: 'Ses dalgası', paket: 'Paket', pencere: '🪟 Uygulama penceresi', istem: '⌨️ İstek kutusu', secici: 'Seçim listesi', dosyalar: 'Dosya listesi', site: '🌐 Site önizlemesi', cubuk: 'İlerleme çubuğu', fis: '🧾 Fiş', takvim: '📅 Takvim', zaman: 'Ay hapları', karsilastir: '= Karşılaştırma', profil: '👤 Profil + DM kapanışı' };
const GEST = { isaret: 'İşaret eder', el_salla: 'El sallar', eller_belde: 'Eller belde', dusunme: 'Düşünür', el_agizda: 'Eli ağzında', omuz_silk: 'Omuz silker', sevinc: 'Sevinir', yumruk: 'Yumruk', tutma: 'Gösterir', yok: 'Jest yok' };
const EXPR = { mutlu: 'Mutlu', normal: 'Normal', gururlu: 'Gururlu', saskin: 'Şaşkın', kizgin: 'Kızgın', korkmus: 'Korkmuş', uzgun: 'Üzgün', terli: 'Terli', utangac: 'Utangaç', kizarmis: 'Kıpkırmızı' };
const CEV = { evet: ['✅', 'Evet'], kismen: ['🟡', 'Kısmen'], hayir: ['❌', 'Hayır'] };
const KARAR = { uygun: ['#22c55e', 'Uygun'], riskli: ['#d39b22', 'Riskli'], uygun_degil: ['#c0392b', 'Uygun değil'] };

async function render() {
  clearTimeout(pollTimer);
  const h = location.hash || '#/';
  if (!ME_OK) { const me = await fetch('/api/me').then(r => r.ok ? r.json() : {}).catch(() => ({})); if (!me.user || me.user.role !== 'admin') { location.href = '/#/giris'; return; } ME_OK = true; $('#top').hidden = false; }
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', (a.dataset.nav === 'list' && h === '#/') || (a.dataset.nav === 'new' && h === '#/yeni') || (a.dataset.nav === 'set' && h.startsWith('#/ayarlar'))));
  try {
    if (h === '#/yeni') return await newView();
    if (h.startsWith('#/ayarlar')) return await keysView();
    let m;
    if ((m = h.match(/^#\/k\/([\w-]+)(?:\/(\w+))?/))) return await channelView(m[1], m[2] || 'bolumler');
    if ((m = h.match(/^#\/b\/([\w-]+)/))) return await episodeView(m[1]);
    return await listView();
  } catch (e) { app.innerHTML = `<div class="card err">${esc(e.message)}</div>`; }
}

/* ---------- kanal listesi ---------- */
async function listView() {
  const rows = await api('/channels');
  app.innerHTML = `<div class="row" style="align-items:flex-end;margin-bottom:14px"><div><h1>YouTube kanalları</h1><p class="mute">Niş seç, günlük seri planla, "hareketli yazı + konuşan avatar" tarzında dikey videoları üret, kanal istatistiklerini izle.</p></div><a class="btn gold" href="#/yeni">+ Yeni kanal</a></div>
    ${rows.length ? `<div class="grid wide">${rows.map(r => `<a class="card proj" href="#/k/${r.id}" style="padding:16px">
      <div style="font-size:30px">${r.stats && r.stats.thumb ? `<img src="${esc(r.stats.thumb)}" style="width:44px;height:44px;border-radius:50%">` : '▶️'}</div>
      <h3 style="margin-top:6px">${esc(r.name)}</h3><p class="small mute" style="margin:4px 0">${esc((r.data && r.data.nis) || '')}</p>
      <div class="row tight small mute">${r.status === 'working' ? '<span class="badge working">Çalışıyor…</span>' : ''}${r.data && r.data.series ? `<span>📺 ${esc(r.data.series)}</span>` : ''}<span>${r.episodes} bölüm${r.last_day ? ' · son Gün ' + r.last_day : ''}</span>${r.stats ? `<span>👥 ${short(r.stats.subs)} · 👁 ${short(r.stats.views)}</span>` : ''}</div></a>`).join('')}</div>`
    : `<div class="card empty"><div style="font-size:42px">▶️</div><h2>Henüz kanal yok</h2><p class="mute">Kanalın adını ve nişini yazın; Claude nişi araştırsın (izlenen kanallar, talep, 30 video fikri), sonra günlük seriye başlayın.</p><a class="btn gold" href="#/yeni">+ İlk kanalı ekle</a></div>`}`;
  if (rows.some(r => r.status === 'working')) pollTimer = setTimeout(render, 6000);
}

/* ---------- kanal formu (yeni + ayarlar) ---------- */
function channelForm(d, hosts, name) {
  d = d || {};
  return `<label>Kanal adı</label><input id="c_name" value="${esc(name || '')}" placeholder="Örn: Usta Ne Der?">
    <label>Video tarzı</label><select id="c_style">${[['motion', '📊 Bilgi: hareketli yazı + görseller + konuşan avatar'], ['skec', '🎭 Skeç: kukla karakterler, dış söz ↔ iç ses, komedi'], ['yer', '📍 Yer tanıtımı: kendi çekimlerin + harita + sarı başlıklar'], ['mek3d', '⚙️ 3D Mekanizma: parça parça kurulan 3D makine anlatımı'], ['masal', '📖 Kıssa / çizgi film: Claude karakterleri ve mekânları kendisi çizer'], ['haber', '📰 Haber: çekim ve fotoğraf arasında konuşmayla eşleşen harita, tablo ve grafikler + altyazı'], ['teknik', '🔩 Teknik atölye: metal görünümlü 3D parçalar, kuvvet akışı ve gerçek gerilme hesabı'], ['yapi', '🏗️ Büyük yapılar ve makineler: köprü, tünel, baraj, gemi… 3D dünyada nasıl yapılır / nasıl çalışır'], ['film', '🎬 Sinematik kısa film: Claude filmi baştan sona kendisi çizer, canlandırır ve besteler'], ['kurgu', '✂️ Kendi çekimim: Claude konuşmayı dinler, gereksizleri keser, altyazı ekler']].map(([k, n]) => `<option value="${k}" ${(d.style || 'motion') === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <div id="c_skec" ${(d.style || 'motion') === 'skec' ? '' : 'hidden'} class="card" style="margin-top:8px;padding:12px">
      <label style="margin-top:0">Skeç oyuncuları <span class="small mute">(ilk işaretlenen ana karakter/anlatıcı; en fazla 5)</span></label>
      <div style="display:flex;flex-wrap:wrap;gap:8px 16px">${hosts.map(h => `<label style="display:flex;gap:6px;align-items:center;margin:0;font-weight:400"><input type="checkbox" data-cast="${h.i}" style="width:auto" ${(d.cast || []).includes(h.i) ? 'checked' : ''}> ${esc(h.name)}${h.kukla ? '' : ' <span class="small mute">(kukla yok)</span>'}${h.voice ? '' : ' <span class="small mute">· ses yok</span>'}</label>`).join('')}</div>
      <label>Altyazı</label><select id="c_cap"><option value="kelime" ${(d.capstyle || 'kelime') === 'kelime' ? 'selected' : ''}>Kelime kelime, ortada büyük (konuşan etiketiyle)</option><option value="cumle" ${d.capstyle === 'cumle' ? 'selected' : ''}>Cümle (2 satır)</option></select>
      <p class="help" style="margin:6px 0 0">Skeçte her bölüm tek bir "ya şöyle olsaydı?" fikrini 4–5 günlük durumda işler: karakter bir şey söyler, iç sesi tersini düşünür (ağız kapalı, düşünce balonu, yankılı ses), sonda ters köşe. Karakterleri ve seslerini Podcast → Sunucular ile <a href="/kukla">Kukla Stüdyosu</a>'nda ayarlarsınız; İngilizce kanal için İngilizce ElevenLabs sesleri seçin.</p></div>
 <div id="c_kurgu" ${d.style === 'kurgu' ? '' : 'hidden'} class="card" style="margin-top:8px;padding:12px"><p class="help" style="margin:0">Telefonla ya da kamerayla çektiğiniz anlatımlı videoları yüklersiniz. Konuşmalar kelime kelime yazıya dökülür (ElevenLabs Scribe); Claude "eee, ımm"ları, tekrar çekimleri, yarım cümleleri ve boşlukları çıkaran bir kurgu planı yapar. Onayladığınızda video GitHub Actions'ta kesilir: 30 ms ses yumuşatma, renk düzeltme, ses seviyesi eşitleme, 2 kelimelik büyük altyazı ve başlıklı kapak. Avatar ve seslendirme kullanılmaz.</p>
      <label>Çıktı biçimi</label><select id="c_kformat"><option value="dikey" ${d.kurgu_format !== 'yatay' ? 'selected' : ''}>Dikey 9:16 (Shorts, Reels)</option><option value="yatay" ${d.kurgu_format === 'yatay' ? 'selected' : ''}>Yatay 16:9 (YouTube)</option></select>
      <label>Görüntü sığmazsa</label><select id="c_ksig"><option value="bulanik" ${d.kurgu_sigdir !== 'kirp' ? 'selected' : ''}>Tamamı görünsün, kenarlar bulanık dolsun</option><option value="kirp" ${d.kurgu_sigdir === 'kirp' ? 'selected' : ''}>Ortadan kırp (ekranı doldursun)</option></select>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="c_krenk" style="width:auto" ${d.kurgu_renk !== false ? 'checked' : ''}> Renk ve netlik düzeltmesi</label></div>
    <div id="c_haber" ${d.style === 'haber' ? '' : 'hidden'} class="card" style="margin-top:8px;padding:12px"><p class="help" style="margin:0">Haberi konu, metin, ses kaydı ya da konuştuğunuz bir video olarak verirsiniz. Claude bilgileri doğrular; rakam, sıralama, oran, yer ve tarih geçen yerlere hareketli grafik koyar, diğer yerlerde çekimlerinizi ya da lisanslı fotoğrafları gösterir. Altyazı videonun tamamında akar. Haber müziği ücretsizdir.</p>
      <label>Renkler</label><select id="c_hpal">${[['gece', 'Gece mavisi + kırmızı'], ['antrasit', 'Antrasit + kehribar'], ['petrol', 'Petrol yeşili + mercan'], ['acik', 'Açık zemin + mavi'], ['mor', 'Koyu mor + limon']].map(([v, l]) => `<option value="${v}" ${(d.haber_palet || 'gece') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="c_hrenkon" style="width:auto" ${d.haber_renk ? 'checked' : ''}> Vurgu rengi olarak kendi rengimi kullan <input type="color" id="c_hrenk" value="${esc(d.haber_renk || '#e11d48')}" style="width:54px;height:34px;padding:2px"></label>
      <label>Videoda görünen kanal adı <span class="small mute">(boşsa kanal adı)</span></label><input id="c_had" value="${esc(d.haber_ad || '')}" maxlength="40">
      <label>Kanal logosu <span class="small mute">(isteğe bağlı; saydam PNG en iyisi. Yoksa baş harflerden rozet çizilir)</span></label><input type="file" id="c_hlogof" accept="image/png,image/jpeg,image/webp"><input type="hidden" id="c_hlogo" value="${esc(d.haber_logo || '')}"><div class="small mute" id="c_hlogom">${d.haber_logo ? '✓ Logo yüklü <button class="small" type="button" id="c_hlogox">Kaldır</button>' : ''}</div>
      <label>Kapanış yazısı <span class="small mute">(iki satır, | ile ayırın)</span></label><input id="c_hkap" value="${esc(d.haber_kapanis || '')}" placeholder="Takip et, | gündemi kaçırma.">
      <label>Yatay çekimler</label><select id="c_hsig"><option value="kirp" ${d.haber_sigdir !== 'bulanik' ? 'selected' : ''}>Kırp, ekranı doldur</option><option value="bulanik" ${d.haber_sigdir === 'bulanik' ? 'selected' : ''}>Tamamını göster, kenarları bulanıkla</option></select>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="c_htakip" style="width:auto" ${d.haber_takip !== false ? 'checked' : ''}> Videonun içinde kısa "Takip et" çubuğu göster</label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="c_hmuz" style="width:auto" ${d.music !== false ? 'checked' : ''}> Haber müziği çalsın (konuşurken kısılır)</label></div>
    <div id="c_film" ${d.style === 'film' ? '' : 'hidden'} class="card" style="margin-top:8px;padding:12px"><p class="help" style="margin:0">Bir cümlelik konudan sözsüz, müzikli bir kısa film. Claude planları kurar, karakterleri ve mekânları çizer, hareketi ve müziği yazar; kareleri açıp bakarak düzeltir. Onaydan önce her plandan kareleri görürsünüz. Seslendirme yapılmaz, ElevenLabs kredisi harcanmaz. Bir film Claude kotanızdan diğer türlere göre belirgin biçimde fazla kullanır ve 30–100 dakika sürebilir.</p>
      <label>Video biçimi</label><select id="c_fformat"><option value="yatay" ${d.film_format !== 'dikey' ? 'selected' : ''}>Yatay 16:9 (YouTube)</option><option value="dikey" ${d.film_format === 'dikey' ? 'selected' : ''}>Dikey 9:16 (Shorts, Reels, TikTok)</option></select>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="c_fbant" style="width:auto" ${d.film_bant !== false ? 'checked' : ''}> Yatay videoda sinema bantları (2.39:1)</label>
      <label>Görünüm tarifi <span class="small mute">(isteğe bağlı)</span></label><input id="c_fgor" value="${esc(d.film_gorunum || '')}" placeholder="Örn: sisli orman, sıcak ışık; ya da gece şehri, neon yansımalar"></div>
    <div id="c_masal" ${d.style === 'masal' ? '' : 'hidden'} class="card" style="margin-top:8px;padding:12px"><p class="help" style="margin:0">Konudan ya da verdiğiniz hikâye metninden Claude senaryoyu yazar, sonra karakterleri (insan, dört ayaklı hayvan, kuş), mekânları ve sahne sahne yerleşimi kendisi çizer; çizdiklerini görüntü olarak açıp kontrol eder ve düzeltir. Aynı çizim her sahnede kullanıldığı için karakterler tutarlıdır. Onaydan önce karakter sayfalarını ve sahne taslaklarını burada görürsünüz. Video: dikey 9:16, sarı vurgulu altyazı, kapanış kartı, ElevenLabs fon müziği. Avatar ve görsel tarz bu kanalda kullanılmaz.</p>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="c_music" style="width:auto" ${d.music !== false ? 'checked' : ''}> Fon müziği (ElevenLabs Music; konuşurken kısılır)</label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="c_sfx" style="width:auto" ${d.sfx !== false ? 'checked' : ''}> Ses efektleri (kükreme, alkış, rüzgâr… ElevenLabs)</label>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="c_qc" style="width:auto" ${d.qc !== false ? 'checked' : ''}> Video bitince Claude kareleri kontrol etsin</label>
      <label>Görünüm</label><select id="c_mgor"><option value="sinematik" ${d.masal_gorunum !== 'cizgi' ? 'selected' : ''}>🎞 Sinematik — kontursuz, ışık-gölgeli, sisli derinlik, ışık huzmeleri, alan derinliği bulanıklığı</option><option value="cizgi" ${d.masal_gorunum === 'cizgi' ? 'selected' : ''}>✏️ Çizgi film — konturlu, düz renkli</option></select>
      <label>Anlatım</label><select id="c_manl"><option value="anlatici" ${d.masal_anlatim !== 'anlatimsiz' ? 'selected' : ''}>🎙 Anlatıcılı — seslendirme + vurgulu altyazı + kıssadan hisse</option><option value="anlatimsiz" ${d.masal_anlatim === 'anlatimsiz' ? 'selected' : ''}>🎬 Anlatıcısız kısa film — yalnız görüntü, müzik ve efekt; başlık kartı ve tek kapanış cümlesi</option></select>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="c_mbant" style="width:auto" ${d.masal_bant !== false ? 'checked' : ''}> Yatay videoda sinema bantları (2.39:1)</label>
      <label>Video biçimi</label><select id="c_mformat"><option value="dikey" ${d.masal_format !== 'yatay' ? 'selected' : ''}>Dikey 9:16 (Shorts, Reels, TikTok)</option><option value="yatay" ${d.masal_format === 'yatay' ? 'selected' : ''}>Yatay 16:9 (YouTube video)</option></select>
      ${(d.masal_kutuphane || []).length ? `<label>Kanalın kayıtlı karakterleri <span class="small mute">(her bölümde aynı çizimle kullanılır)</span></label><div class="row tight" style="flex-wrap:wrap;gap:6px">${d.masal_kutuphane.map(k => `<span class="chip" style="background:#2a2420;border-radius:16px;padding:4px 10px">${esc(k.ad || k.id)}${k.ses ? ' 🔊' : ''} <a href="#" data-unsave="${esc(k.id)}" title="Kütüphaneden çıkar" style="color:#f87171;text-decoration:none">×</a></span>`).join('')}</div>` : '<p class="help">Bir bölümde beğendiğiniz karakteri "⭐ Kanala kaydet" ile kaydedin; sonraki bölümlerde aynı çizimle ve sesle gelir.</p>'}</div>
    <div id="c_teknik" ${d.style === 'teknik' ? '' : 'hidden'} class="card" style="margin-top:8px;padding:12px"><p class="help" style="margin:0">Atölyede öğretilen bir teknik bilgi, 3D metal parçalarla anlatılır: şaşırtan bir açılış, yanlış çözüm, kuvvetin izlediği yol, gerilme haritası, doğru çözüm ve uyarı. Gerilme rakamlarını Claude yazmaz; bilgisayar hesaplar. Üstte iki satırlık başlık, altta kesintisiz altyazı akar.</p>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px">Başlıktaki vurgu rengi <input type="color" id="c_trenk" value="${esc(d.teknik_renk || '#ff9a1f')}" style="width:54px;padding:2px"></label></div>
    <div id="c_yapi" ${d.style === 'yapi' ? '' : 'hidden'} class="card" style="margin-top:8px;padding:12px"><p class="help" style="margin:0">Büyük bir yapının ya da makinenin nasıl yapıldığı, 3D bir dünyada merak uyandıran bir hikâye olarak anlatılır: deniz ve toprak kesiti, şantiye, işçiler, vinçler, tüneller. Claude konuyu kaynaklardan araştırır, sahneyi kurar, kareleri çizdirip bakarak düzeltir; siz onaylayınca seslendirilir. Hazırlık 40–110 dakika sürebilir, çizim ücretsizdir. En iyi sonuç için konuyu soru gibi yazın: “Denizin dibine tünel nasıl yapılır?”</p></div>
    <div id="c_mek" ${d.style === 'mek3d' ? '' : 'hidden'} class="card" style="margin-top:8px;padding:12px"><p class="help" style="margin:0">Açık gri zeminde, kesit görünüşlü 3D bir makine parça parça kurulur: her yeni parça bir sorunu çözer, sonra bütün düzenek çalışır (tur sayacı, zamanlar, ateşleme sırası). Claude anlatımı ve her adımda hangi parçanın geleceğini, kamerayı ve efekti yazar; video GitHub'da ücretsiz çizilir. Hazır ayrıntılı düzenekler: ${window.MEK3D ? Object.values(MEK3D.RIGS).map(r => r.ikon + ' ' + r.ad).join(', ') : ''}; başka her konuda Claude konuya özel düzeneği kendisi tasarlar. Avatar ve görsel tarz bu kanalda kullanılmaz.</p></div>
    <div id="c_yer" ${d.style === 'yer' ? '' : 'hidden'} class="card" style="margin-top:8px;padding:12px">
      <p class="help" style="margin:0 0 8px">Her bölümde kendi kliplerinizi (drone, telefon) yüklersiniz. Claude klip karelerine bakıp hangi cümlede hangi çekimin görüneceğini seçer, yeri web'de araştırıp anlatımı yazar; ElevenLabs okur. Videoda çekimlerin üstüne sarı başlıklar, konum etiketleri, sayaçlar, listeler ve OpenStreetMap verisiyle animasyonlu haritalar (konum, rota + km, ilçe ve komşuları) çizilir. Avatar ve görsel tarz bu kanalda kullanılmaz.</p>
      <label style="margin-top:0">Haritanın ülkesi</label><input id="c_country" value="${esc(d.country || 'Türkiye')}" placeholder="Türkiye"></div>
    <label>Görsel tarz <span class="small mute">(kodla çizilir, ek maliyet yok · seçili: <b id="tz_ad">${esc(tzName(d.tarz))}</b>)</span></label>
    <input type="hidden" id="c_tarz" value="${esc(d.tarz || 'varsayilan')}">
    <div id="tzgrid" style="max-height:440px;overflow:auto;border:1px solid var(--line);border-radius:12px;padding:10px">${d.tarz_ozel ? `<div class="small mute" style="margin:6px 2px">Özel</div><button type="button" class="tz" data-tz="ozel" style="width:104px;padding:4px;border-radius:10px;border:2px solid ${d.tarz === 'ozel' ? 'var(--gold,#e8b04b)' : 'transparent'};background:var(--card2,#1b1b20);color:inherit;cursor:pointer"><div style="aspect-ratio:9/16;border-radius:7px;background:${esc(d.tarz_ozel.bg || '#111')};display:flex;flex-direction:column;justify-content:center;align-items:center;gap:6px"><b style="color:${esc(d.tarz_ozel.fg || '#fff')};font-family:'${esc(d.tarz_ozel.font || 'Poppins')}'">Aa</b><span style="width:40px;height:8px;border-radius:4px;background:${esc(d.tarz_ozel.A || '#f33')}"></span></div><div class="small" style="margin-top:4px">Örnekten</div></button>` : ''}${window.TARZLAR ? TARZLAR.GRUPLAR.map(([g, gn]) => `<div class="small mute" style="margin:6px 2px">${gn}</div><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px">${TARZLAR.STYLES.filter(x => x.grup === g).map(x => `<button type="button" class="tz" data-tz="${x.id}" data-kukla="${x.kukla ? 1 : 0}" title="${esc(x.aciklama)}" style="display:flex;flex-direction:column;align-items:stretch;width:100%;padding:4px;border-radius:10px;font-weight:400;color:inherit;border:2px solid ${(d.tarz || 'varsayilan') === x.id ? 'var(--gold,#e8b04b)' : 'transparent'};background:var(--card2,#1b1b20);text-align:center;cursor:pointer"><img src="/tarz/${x.id}.jpg?v=1" alt="" loading="lazy" style="width:100%;aspect-ratio:9/16;object-fit:cover;border-radius:7px;display:block"><div class="small" style="margin-top:4px;line-height:1.2">${esc(x.ad)}</div></button>`).join('')}</div>`).join('') : ''}</div>
    <p class="help" id="tz_help" style="margin:6px 0 0">${esc(tzDesc(d.tarz))}</p>
    ${name ? ornekCard(d) : ''}
    <label>Niş / konu</label><textarea id="c_nis" rows="2" placeholder="Örn: Otomobil bakımı ve arızaları — sürücülerin parasını kurtaran kısa ipuçları">${esc(d.nis)}</textarea>
    <div class="two" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px">
      <div><label>Kanalın dili ve pazarı</label><select id="c_lang">${Object.entries(LANGS).map(([k, n]) => `<option value="${k}" ${(d.lang || 'tr') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>Hedef izleyici</label><input id="c_aud" value="${esc(d.audience)}" placeholder="Örn: 25–45 yaş araç sahipleri"></div>
      <div><label>Seri adı (GÜN N rozeti)</label><input id="c_series" value="${esc(d.series)}" placeholder="Örn: 30 günde araba ustası"></div>
      <div><label>Kanal @kullanıcı adı (videoda köşede)</label><input id="c_handle" value="${esc(d.handle)}" placeholder="@kanaladi"></div>
      <div><label>YouTube kanalı (istatistik için)</label><input id="c_yt" value="${esc(d.yt_channel)}" placeholder="@kanaladi ya da UC… kimliği"></div>
      <div style="grid-column:1/-1"><label>Anlatıcı sesi</label><div style="display:flex;gap:8px;align-items:center"><select id="c_voice" data-cur="${esc(d.voice_id || '')}" style="flex:1;min-width:0"><option value="">Avatarın kendi sesi</option>${d.voice_id ? `<option value="${esc(d.voice_id)}" selected>Seçili ses</option>` : ''}</select><button type="button" id="c_vplay" class="small" style="white-space:nowrap">▶ Dinle</button></div>
        <input id="c_voiceid" hidden placeholder="ElevenLabs ses kimliğini yapıştırın" style="margin-top:8px"><p class="help" id="c_vnote" style="margin:6px 0 0">Avatardan bağımsızdır: ElevenLabs hesabınızdaki bütün sesler listelenir.</p></div>
      <div><label>Avatar (videoda görünen kukla karakter)</label><select id="c_host">${hosts.map(h => `<option value="${h.i}" ${+d.host === h.i ? 'selected' : ''}>${esc(h.name)}${h.kukla ? '' : ' (kukla yok)'}${h.voice ? '' : ' · ses yok'}</option>`).join('')}</select></div>
      <div><label>Vurgu rengi</label><select id="c_theme">${Object.entries(THEMES).map(([k, [n]]) => `<option value="${k}" ${(d.theme || 'kirmizi') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>Yoruma yazılacak kelime (kapanış)</label><input id="c_cta" value="${esc(d.cta_word)}" placeholder="Örn: USTA"></div>
      <div><label>Kapanış çağrısı</label><input id="c_ctat" value="${esc(d.cta_text)}" placeholder="Örn: Ücretsiz bakım listesi biyografimde"></div>
      <div><label>Seride toplam bölüm (rozette GÜN 2/10)</label><input id="c_total" type="number" min="0" max="365" value="${esc(d.series_total || '')}" placeholder="boş: yalnız GÜN 2"></div>
      <div><label>Seslendirme temposu</label><select id="c_tempo">${[['sikı', 'Sıkı: uzun boşluklar kısaltılır (önerilen)'], ['hizli', 'Hızlı: boşluklar kısaltılır + konuşma %7 hızlanır'], ['dogal', 'Doğal: ses olduğu gibi']].map(([k, n]) => `<option value="${k}" ${(d.tempo || 'sikı') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <label class="switch" style="grid-column:1/-1"><input type="checkbox" id="c_pill" ${d.cta_pill ? 'checked' : ''}> Videoda sürekli "Yorumlara <kelime> yaz" rozeti göster (yukarıdaki yorum kelimesiyle)</label>
      <div><label>Görseller</label><select id="c_vis">${[['ucretsiz', 'Gerçek fotoğraf (Commons) + ücretsiz çizim'], ['fal', 'Gerçek fotoğraf + fal.ai çizim (daha kaliteli, ücretli)'], ['yok', 'Görsel kullanma']].map(([k, n]) => `<option value="${k}" ${(d.visuals || 'ucretsiz') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>Varsayılan süre (sn)</label><input id="c_sec" type="number" min="15" max="180" value="${esc(d.seconds || 45)}"></div>
    </div>
    <label>Kendi bilgilerin ve rakamların (isteğe bağlı)</label><textarea id="c_facts" rows="3" placeholder="Videolarda kesin bilgi olarak geçebilecek, size ait gerçek bilgiler: deneyim, ürün, kazanç, fiyat… Burada yazmayan rakamı Claude uydurmaz.">${esc(d.facts)}</textarea>
    <label>Notlar</label><textarea id="c_notes" rows="2" placeholder="Üslup, yasak konular, sık kullanılacak ifadeler…">${esc(d.notes)}</textarea>
    <p class="help">Dil seçildiğinde Claude senaryoyu, başlığı, açıklamayı ve ekran yazılarını o dilde yazar; ElevenLabs o dilde okur; rakip kanallar ve talep o dilin pazarında araştırılır. Avatarın sesi o dili iyi konuşan bir ElevenLabs sesi olmalı ("Anlatıcı sesi" listesinden seçebilirsiniz). Niş raporunun açıklamaları ve bu panel Türkçe kalır.</p>
    <label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="c_avatar" style="width:auto" ${d.avatar === false ? '' : 'checked'}> Videoda konuşan avatar görünsün</label>
    <label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="c_yon" style="width:auto;margin-top:4px" ${d.yonetmen !== false ? 'checked' : ''}> <span>🎬 <b>Yönetmen modu</b> <span class="small mute">— önce yönetir, sonra çizer: hareket yavaş başlar, yavaş durur, girişte geri çekilip yerine oturur; ışık göze odak noktasını gösterir (kenarlar kararır); kamera gerekçeli yaklaşır, vurgu kelimesinde yakınlaşır; sahne girişlerine whoosh, pop, darbe, tik sesleri (ücretsiz, kodla üretilir). Kıssa videolarında karakter fırlamadan önce geri çekilir, durunca gövdesi sallanır, konuşanın üstü aydınlanır.</span></span></label>
    <label>Son görüntü işlemi</label><select id="c_bitis"><option value="" ${!d.bitis ? 'selected' : ''}>Otomatik (tarzına göre)</option><option value="hafif" ${d.bitis === 'hafif' ? 'selected' : ''}>Hafif — biraz kontrast, çok hafif gren ve kenar kararması</option><option value="sinematik" ${d.bitis === 'sinematik' ? 'selected' : ''}>Sinematik — film renk tonu, gren, belirgin kenar kararması</option><option value="yok" ${d.bitis === 'yok' ? 'selected' : ''}>Yok</option></select>
    <label>Sahne geçişi <span class="small mute">(anlatımlı/teknoloji videolarında)</span></label><select id="c_gecis">${[['yumusak', 'Yumuşak (soluklaşma)'], ['kaydir', 'Kaydırma'], ['zoom', 'Yakınlaşma'], ['flas', 'Beyaz flaş'], ['glitch', 'Glitch (bozulma)'], ['karisik', 'Karışık (her sahne farklı)']].map(([v, l]) => `<option value="${v}" ${(d.gecis || 'yumusak') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="c_abone" style="width:auto" ${d.abone ? 'checked' : ''}> Videonun ortasında "Abone ol" hatırlatması (imleç tıklar, zil çalar)</label>
    <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="c_ilerleme" style="width:auto" ${d.ilerleme ? 'checked' : ''}> Üstte ilerleme çubuğu</label>
    <label>Bölüm başına harcama sınırı ($) <span class="small mute">(ElevenLabs ses, müzik, efekt, döküm ve görsellerin tahmini toplamı bunu aşarsa üretim durur ve onayınızı ister; 0 = sınırsız)</span></label><input id="c_butce" type="number" min="0" max="1000" step="0.5" value="${d.butce_usd === undefined || d.butce_usd === null ? 3 : d.butce_usd}" style="width:140px">`;
}
const formData = () => ({ name: $('#c_name').value, data: { series_total: $('#c_total') ? +$('#c_total').value || 0 : undefined, tempo: $('#c_tempo') ? $('#c_tempo').value : undefined, cta_pill: $('#c_pill') ? $('#c_pill').checked : undefined, tarz: $('#c_tarz') ? $('#c_tarz').value : undefined, country: $('#c_country') ? $('#c_country').value : undefined, style: $('#c_style').value, capstyle: $('#c_cap').value, cast: [...document.querySelectorAll('[data-cast]')].filter(x => x.checked).map(x => +x.dataset.cast), visuals: $('#c_vis').value, lang: $('#c_lang').value, nis: $('#c_nis').value, audience: $('#c_aud').value, series: $('#c_series').value, handle: $('#c_handle').value, yt_channel: $('#c_yt').value, host: +$('#c_host').value, theme: $('#c_theme').value, cta_word: $('#c_cta').value, cta_text: $('#c_ctat').value, seconds: +$('#c_sec').value, voice_id: $('#c_voice').value === '__kimlik' ? $('#c_voiceid').value.trim() : $('#c_voice').value, facts: $('#c_facts').value, notes: $('#c_notes').value, avatar: $('#c_avatar').checked, butce_usd: $('#c_butce') ? +$('#c_butce').value : undefined, yonetmen: $('#c_yon') ? $('#c_yon').checked : undefined, bitis: $('#c_bitis') ? $('#c_bitis').value : undefined, gecis: $('#c_gecis') ? $('#c_gecis').value : undefined, abone: $('#c_abone') ? $('#c_abone').checked : undefined, ilerleme: $('#c_ilerleme') ? $('#c_ilerleme').checked : undefined, music: $('#c_style').value === 'haber' ? $('#c_hmuz').checked : $('#c_music') ? $('#c_music').checked : undefined, sfx: $('#c_sfx') ? $('#c_sfx').checked : undefined, qc: $('#c_qc') ? $('#c_qc').checked : undefined, masal_format: $('#c_mformat') ? $('#c_mformat').value : undefined, masal_gorunum: $('#c_mgor') ? $('#c_mgor').value : undefined, masal_anlatim: $('#c_manl') ? $('#c_manl').value : undefined, masal_bant: $('#c_mbant') ? $('#c_mbant').checked : undefined, ...($('#c_style').value === 'haber' ? { haber_palet: $('#c_hpal').value, haber_renk: $('#c_hrenkon').checked ? $('#c_hrenk').value : '', haber_ad: $('#c_had').value, haber_logo: $('#c_hlogo').value, haber_kapanis: $('#c_hkap').value, haber_sigdir: $('#c_hsig').value, haber_takip: $('#c_htakip').checked } : {}), teknik_renk: $('#c_style').value === 'teknik' && $('#c_trenk') ? $('#c_trenk').value : undefined, film_format: $('#c_fformat') ? $('#c_fformat').value : undefined, film_bant: $('#c_fbant') ? $('#c_fbant').checked : undefined, film_gorunum: $('#c_fgor') ? $('#c_fgor').value : undefined, kurgu_format: $('#c_kformat') ? $('#c_kformat').value : undefined, kurgu_sigdir: $('#c_ksig') ? $('#c_ksig').value : undefined, kurgu_renk: $('#c_krenk') ? $('#c_krenk').checked : undefined } });
const tzName = id => id === 'ozel' ? 'Özel (örnek videodan)' : (window.TARZLAR && (TARZLAR.BY[id] || TARZLAR.BY.varsayilan).ad) || 'Varsayılan';
// örnek videodan tarz: yükle → Claude kareleri ve konuşmayı inceler → renk, yazı, zemin, geçiş ve anlatım üslubu
function ornekCard(d) {
  const o = d.ornek, T = (o && o.tarz) || {}, chip = c => c ? `<span title="${esc(c)}" style="display:inline-block;width:26px;height:26px;border-radius:6px;background:${esc(c)};border:1px solid #555;vertical-align:middle"></span>` : '';
  return `<div class="card" style="margin-top:10px;padding:12px"><b>🎨 Örnek videodan tarz çıkar</b><p class="help" style="margin:4px 0 8px">Beğendiğiniz bir videoyu yükleyin; Claude karelerine ve konuşmasına bakıp renk paletini, yazı karakterini, zemin desenini, altyazı biçimini, sahne geçişini ve anlatım üslubunu çıkarır. Logo, karakter ya da metin kopyalanmaz; yalnız genel tarz alınır. Örnek video incelendikten sonra silinir.</p>
    <input type="file" id="orn_file" accept="video/*,.mp4,.mov,.m4v,.webm"> <button class="small" id="orn_go" type="button">İncelet</button>
    ${o ? `<div style="margin-top:10px">${o.grid_url ? `<img src="${esc(o.grid_url)}" style="width:100%;max-width:520px;border-radius:8px;display:block;margin-bottom:8px">` : ''}<p class="small" style="margin:0 0 6px">${esc(o.ozet)}</p>
      <div class="row tight" style="gap:6px;align-items:center;flex-wrap:wrap">${[T.bg, T.fg, T.A, T.panel, T.capEmph].filter(Boolean).map(chip).join('')}<span class="small mute">${esc([T.font, T.zemin && T.zemin.tip, T.doku, T.post, o.gecis, o.tempo ? 'tempo: ' + o.tempo : ''].filter(Boolean).join(' · '))}</span></div>
      ${o.uslup ? `<details style="margin-top:6px"><summary class="small">Anlatım üslubu</summary><pre class="small" style="white-space:pre-wrap;margin:6px 0">${esc(o.uslup)}</pre></details>` : ''}
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="orn_uslup" style="width:auto" checked> Anlatım üslubunu da kanal notlarına ekle</label>
      <button class="gold small" id="orn_apply" type="button" style="margin-top:6px">Bu tarzı kanala uygula</button>${d.tarz === 'ozel' ? ' <span class="small" style="color:#22c55e">✓ Kanal bu özel tarzı kullanıyor</span>' : ''}</div>` : ''}</div>`;
}
const tzDesc = id => { if (id === 'ozel') return 'Örnek videodan çıkarılan renk, yazı ve zemin; bilgi (hareketli yazı) ve skeç videolarında kullanılır.'; const x = window.TARZLAR && (TARZLAR.BY[id] || TARZLAR.BY.varsayilan); return x ? x.aciklama + (x.kukla ? ' · Skeç (kukla) videolarında da kullanılabilir.' : ' · Yalnız bilgi (hareketli yazı) videolarında; skeçte varsayılan görünüm kullanılır.') : ''; };
// anlatıcı sesi: ElevenLabs hesabındaki sesler; boş = avatarın sesi
let CVLIST = null, CVAUD = null;
async function sesDoldur() {
  const sel = $('#c_voice'); if (!sel) return; const kut = $('#c_voiceid'), not = $('#c_vnote'), cur = sel.dataset.cur || '', bul = () => (CVLIST || []).find(v => v.voice_id === sel.value);
  sel.onchange = () => { if (CVAUD) CVAUD.pause(); kut.hidden = sel.value !== '__kimlik'; const v = bul(); not.textContent = sel.value === '__kimlik' ? 'Listede olmayan bir sesin kimliğini yapıştırın.' : sel.value ? (v && v.labels ? v.name + ' · ' + v.labels : 'Seçili ses') : 'Avatarın Podcast → Sunucular sayfasındaki sesi kullanılır.'; };
  $('#c_vplay').onclick = () => { const v = bul(); if (CVAUD) CVAUD.pause(); if (!v || !v.preview) { not.textContent = sel.value ? 'Bu sesin dinleme örneği yok.' : 'Dinlemek için listeden bir ses seçin.'; return; } CVAUD = new Audio(v.preview); CVAUD.play().catch(() => { not.textContent = 'Örnek çalınamadı.'; }); };
  try {
    if (!CVLIST || !CVLIST.length) { const j = await fetch('/api/voices').then(r => r.json()); CVLIST = j.voices || []; if (j.error) { not.textContent = j.error; } }
    if (!document.body.contains(sel)) return; const secili = sel.value, V = CVLIST, mine = V.filter(v => ['cloned', 'generated', 'professional'].includes(v.category)), rest = V.filter(v => !mine.includes(v));
    const grp = (t, l) => l.length ? `<optgroup label="${t}">${l.map(v => `<option value="${esc(v.voice_id)}">${esc(v.name)}${v.labels ? ' · ' + esc(v.labels) : ''}</option>`).join('')}</optgroup>` : '';
    sel.innerHTML = `<option value="">Avatarın kendi sesi</option>${cur && !V.some(v => v.voice_id === cur) ? `<option value="${esc(cur)}">Seçili ses (${esc(cur.slice(0, 6))}…)</option>` : ''}${grp('Kendi seslerim', mine)}${grp('Hazır sesler', rest)}<option value="__kimlik">Ses kimliği gir…</option>`; sel.value = secili;
  } catch (e) { not.textContent = 'Ses listesi alınamadı: ' + e.message; }
}
function bindStyle() {
  sesDoldur();
  const s = $('#c_style'); const dim = () => document.querySelectorAll('.tz').forEach(b => { b.style.opacity = s && s.value === 'skec' && b.dataset.kukla !== '1' ? 0.35 : 1; });
  if (s) s.onchange = () => { $('#c_skec').hidden = s.value !== 'skec'; if ($('#c_yer')) $('#c_yer').hidden = s.value !== 'yer'; if ($('#c_mek')) $('#c_mek').hidden = s.value !== 'mek3d'; if ($('#c_masal')) $('#c_masal').hidden = s.value !== 'masal'; if ($('#c_kurgu')) $('#c_kurgu').hidden = s.value !== 'kurgu'; if ($('#c_film')) $('#c_film').hidden = s.value !== 'film'; if ($('#c_haber')) $('#c_haber').hidden = s.value !== 'haber'; if ($('#c_teknik')) $('#c_teknik').hidden = s.value !== 'teknik'; if ($('#c_yapi')) $('#c_yapi').hidden = s.value !== 'yapi'; dim(); };
  const lf = $('#c_hlogof'); if (lf) lf.onchange = async () => { if (!lf.files.length) return; const m = $('#c_hlogom'); m.textContent = 'Yükleniyor…'; try { const r = await uploadClips([lf.files[0]], () => {}); $('#c_hlogo').value = r[0].path; m.textContent = '✓ Logo yüklendi; kaydetmeyi unutmayın'; } catch (e) { m.textContent = ''; toast(e.message, true); } };
  const lx = $('#c_hlogox'); if (lx) lx.onclick = () => { $('#c_hlogo').value = ''; $('#c_hlogom').textContent = 'Logo kaldırılacak; kaydedin'; };
  document.querySelectorAll('.tz').forEach(b => b.onclick = () => { $('#c_tarz').value = b.dataset.tz; document.querySelectorAll('.tz').forEach(x => x.style.borderColor = x === b ? 'var(--gold,#e8b04b)' : 'transparent'); $('#tz_ad').textContent = tzName(b.dataset.tz); $('#tz_help').textContent = tzDesc(b.dataset.tz); });
  dim();
}
async function newView() {
  const meta = await api('/meta');
  app.innerHTML = `<h1>Yeni kanal</h1><div class="card">${channelForm({}, meta.hosts, '')}
    <label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="c_plan" style="width:auto" checked> Claude nişi hemen araştırsın (web araması: izlenen kanallar, talep, 3 soru testi, 30 video fikri)</label>
    <div class="row tight" style="margin-top:14px"><button class="gold" id="go">Kanalı oluştur</button></div>
    <p class="help">Avatarı ve sesini <a href="/kukla">Kukla Stüdyosu</a> ile Podcast → Sunucular sayfasında ayarlarsınız; fotoğraftan kafa da kullanılabilir.</p></div>`;
  bindStyle();
  $('#go').onclick = async () => { const f = formData(); $('#go').disabled = true; try { const r = await api('/channels', { method: 'POST', body: { name: f.name, ...f.data, plan: $('#c_plan').checked } }); location.hash = `#/k/${r.id}/${$('#c_plan').checked ? 'plan' : 'bolumler'}`; } catch (e) { toast(e.message, true); $('#go').disabled = false; } };
}

/* ---------- kanal sayfası ---------- */
async function channelView(id, tab) {
  const ch = await api('/channels/' + id); const d = ch.data || {};
  const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
  if (qs.get('baglandi')) toast('Google hesabı bağlandı; istatistikler alınıyor');
  if (qs.get('hata')) toast('Google bağlantısı: ' + qs.get('hata'), true);
  const working = ch.status === 'working';
  const T = [['bolumler', '📺 Seri ve bölümler'], ['plan', '🧭 Niş planı'], ['istatistik', '📊 İstatistik'], ['ayarlar', '⚙️ Kanal ayarları']];
  let body = '';
  if (tab === 'bolumler') body = episodesTab(ch); else if (tab === 'plan') body = planTab(ch); else if (tab === 'istatistik') body = statsTab(ch); else body = `<div class="card">${channelForm(d, ch.hosts, ch.name)}<div class="row tight" style="margin-top:14px"><button class="gold" id="csave">Kaydet</button></div></div>
    <details class="card" style="margin-top:14px"><summary class="small">Kanalı sil</summary><p class="small">Kanal, tüm bölümleri, ses ve video dosyalarıyla kalıcı olarak silinir; geri alınamaz. Onaylamak için kanal adını aynen yazın.</p><input id="cdelname" placeholder="${esc(ch.name)}"><button class="danger small" id="cdel" style="margin-top:8px">Kalıcı olarak sil</button></details>`;
  app.innerHTML = `<div class="row" style="align-items:flex-end"><div><a class="small mute" href="#/">← Kanallar</a><h1 style="margin:4px 0">${esc(ch.name)}</h1><p class="mute" style="margin:0">${esc(d.nis || '')}${d.lang && d.lang !== 'tr' ? ` · ${LANGS[d.lang] || d.lang}` : ''}</p></div></div>
    ${working ? `<div class="card" style="margin:12px 0"><div class="spin" style="display:inline-block;width:16px;height:16px;vertical-align:middle"></div> <span class="small">${esc(ch.progress || 'Çalışıyor…')}</span></div>` : ''}
    ${ch.status === 'error' ? `<div class="card err" style="margin:12px 0">${esc(ch.error)}</div>` : ''}
    <div class="tabs">${T.map(([k, n]) => `<a href="#/k/${id}/${k}" class="${k === tab ? 'on' : ''}">${n}</a>`).join('')}</div>${body}`;
  bindChannel(ch, tab);
  if (working || ch.episodes.some(e => e.status === 'working')) pollTimer = setTimeout(render, 6000);
}
function episodesTab(ch) {
  const d = ch.data || {}, ideas = (ch.plan && ch.plan.fikirler) || [];
  return `<div class="card" style="margin-bottom:14px"><h3 style="margin-top:0">${d.series ? `<span class="day">${DAYW[d.lang] || 'GÜN'} ${ch.next_day}</span> ${esc(d.series)}` : 'Yeni bölüm'}</h3>
      <label>${d.style === 'haber' ? 'Haberin konusu' : d.style === 'yapi' ? 'Yapı ya da makine' : d.style === 'teknik' ? 'Teknik konu' : d.style === 'skec' ? 'Skeç fikri ("ya şöyle olsaydı?")' : d.style === 'yer' ? 'Yer (ve varsa bakış açısı)' : d.style === 'film' ? 'Filmin konusu' : d.style === 'masal' ? 'Hikâyenin konusu / dersi' : d.style === 'kurgu' ? 'Video ne anlatıyor? (isteğe bağlı)' : 'Bölüm konusu'}</label><textarea id="e_topic" rows="2" placeholder="${d.style === 'haber' ? 'Örn: Türkiye\'nin elektrikli araç satışlarında yeni sıralama' : d.style === 'yapi' ? 'Örn: Denizin altına tünel nasıl yapılır? / Gökdelenin tepesindeki vinç oraya nasıl çıkar?' : d.style === 'teknik' ? 'Örn: Bijonlar neden çapraz sıkılır? / Rot başı boşluğu nasıl anlaşılır?' : d.style === 'skec' ? 'Örn: What if you could hear everyone\'s thoughts for one day?' : d.style === 'film' ? 'Örn: Bir ceylan ormanda kendisini kovalayan aslandan kaçıyor' : d.style === 'yer' ? 'Örn: Gideros Koyu, Cide (Kastamonu) — denizden saklı koy' : 'Örn: Lastik basıncını yanlış ölçmenin 3 bedeli'}"></textarea>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px">
        <div><label>Açılış önerin (isteğe bağlı)</label><input id="e_hook" placeholder="İlk cümle; Claude güçlendirir"></div>
        <div><label>Süre (sn)</label><input id="e_sec" type="number" min="15" max="180" value="${esc(d.seconds || 45)}"></div>
        <div><label>Gün numarası</label><input id="e_day" type="number" min="1" value="${ch.next_day}"></div></div>
      ${d.style === 'kurgu' ? `<label>Çekimleriniz <span class="small mute">(anlatımlı videolar, sırayla; her biri 1 GB'a kadar)</span></label>
      <input type="file" id="e_clips" accept="video/*,.mov,.mp4,.m4v" multiple><div id="e_clist" class="small" style="margin-top:6px"></div>
      <label>Hedef süre (sn) <span class="small mute">(boş = yalnız gereksizleri kes)</span></label><input id="e_hedef" type="number" min="0" max="1800" placeholder="örn. 60">` : ''}
      ${d.style === 'haber' ? `<label>Haber metni ya da bağlantısı <span class="small mute">(isteğe bağlı; Claude bilgileri buradan alır, kendi cümleleriyle yazar)</span></label><textarea id="e_metin" rows="5" placeholder="Metni ya da haberin adresini yapıştırın"></textarea>
      <label>…ya da ses kaydı <span class="small mute">(isteğe bağlı)</span></label><input type="file" id="e_ses" accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.opus">
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="e_kendi" style="width:auto" checked> Kayıttaki sesim aynen kalsın <span class="small mute">(işareti kaldırırsanız bilgiler alınır, ElevenLabs okur)</span></label>
      <label>…ya da konuştuğunuz video <span class="small mute">(en çok 3 dk; sesiniz ve görüntünüz kalır, bilgi geçen yerlere grafik girer)</span></label><input type="file" id="e_ana" accept="video/*,.mov,.mp4,.m4v">
      <label>Ek çekimler <span class="small mute">(isteğe bağlı; kendi çektiğiniz ya da kullanma hakkınız olan videolar. Yoksa lisanslı fotoğraf bulunur)</span></label>
      <input type="file" id="e_clips" accept="video/*,.mov,.mp4,.m4v" multiple><div id="e_clist" class="small" style="margin-top:6px"></div>` : ''}
      ${d.style === 'yer' ? `<label>Klipler <span class="small mute">(drone/telefon videoları; 3–20 klip, her biri 1 GB'a kadar; telefondan 1080p dışa aktarmanız yeterli)</span></label>
      <input type="file" id="e_clips" accept="video/*,.mov,.mp4,.m4v" multiple><div id="e_clist" class="small" style="margin-top:6px"></div>` : ''}
      ${d.style === 'masal' ? `<label>Hikâye metni <span class="small mute">(isteğe bağlı — yazarsanız kelimesi kelimesine okunur; Claude yalnızca sahnelere böler, karakterleri ve mekânları çıkarır)</span></label><textarea id="e_metin" rows="5" placeholder="Örn: Bir gün bir sirk sahibi ormanda bir kurt yakalamış…"></textarea>
      <label>…ya da ses kaydı <span class="small mute">(isteğe bağlı — hikâyeyi anlattığınız kayıt; yazıya dökülür ve kelimesi kelimesine kullanılır)</span></label><input type="file" id="e_ses" accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.opus,.webm">
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="e_kendi" style="width:auto"> Kayıttaki sesim anlatım olarak kalsın (ElevenLabs seslendirmesi yerine)</label>` : ''}
      <label>Notlar</label><textarea id="e_notes" rows="2" placeholder="Bu bölüme özel istek, kullanılacak rakam ya da kaynak"></textarea>
      <label style="display:${d.style === 'film' ? 'none' : 'flex'};gap:8px;align-items:center"><input type="checkbox" id="e_web" style="width:auto" checked> Claude bilgileri web aramasıyla doğrulasın</label>
      <div class="row tight" style="margin-top:10px"><button class="gold" id="e_go">${d.style === 'haber' ? '📰 Claude haberi hazırlasın' : d.style === 'yapi' ? '🏗️ Claude 3D videoyu hazırlasın' : d.style === 'teknik' ? '🔩 Claude teknik videoyu hazırlasın' : d.style === 'skec' ? '🎭 Claude skeçi yazsın' : d.style === 'film' ? '🎬 Claude filmi yapsın' : d.style === 'masal' ? '📖 Claude hikâyeyi yazsın ve çizsin' : 'Claude senaryoyu yazsın'}</button></div>
      ${ideas.length ? `<details style="margin-top:12px"><summary class="small">💡 Niş planındaki fikirlerden seç (${ideas.length})</summary>${ideas.map((x, i) => `<div class="idea"><div><b>${esc(x.baslik)}</b><div class="small mute">"${esc(x.hook)}"${x.tur ? ' · ' + esc(x.tur) : ''}</div></div><button class="small" data-idea="${i}">Seç</button></div>`).join('')}</details>` : ''}
    </div>
    ${ch.episodes.length ? ch.episodes.map(e => `<a class="ep" href="#/b/${e.id}">${e.cover ? `<img src="${esc(e.cover)}">` : '<div class="ph">🎬</div>'}<div><div>${e.day ? `<span class="day">${DAYW[d.lang] || 'GÜN'} ${e.day}</span> ` : ''}<b>${esc(e.title || e.topic)}</b></div>
      <div class="small mute" style="margin-top:4px">${e.status === 'working' ? `⏳ ${esc(e.progress || e.stage_name)}` : e.status === 'error' ? '⚠️ Hata: ' + esc((e.error || '').slice(0, 120)) : esc(e.stage_name)} · ${new Date(e.created_at).toLocaleDateString('tr-TR')}</div></div><span class="small mute">›</span></a>`).join('') : '<p class="mute">Henüz bölüm yok.</p>'}`;
}
function planTab(ch) {
  const p = ch.plan;
  if (!p) return `<div class="card empty"><h2>Niş henüz araştırılmadı</h2><p class="mute">Claude web'de bu nişteki izlenen kanalları ve talebi araştırır, "100 video çıkar mı · izlenen kanal var mı · yüz göstermeden olur mu" testini yapar, seri ve 30 video fikri önerir (3–8 dk, abonelik kotanızdan).</p><button class="gold" id="cplan" ${ch.status === 'working' ? 'disabled' : ''}>🧭 Claude nişi araştırsın</button></div>`;
  const K = KARAR[p.karar] || KARAR.riskli;
  return `<div class="card" style="margin-bottom:14px"><div class="row" style="align-items:center"><h2 style="margin:0">Niş değerlendirmesi <span style="background:${K[0]};color:#fff;border-radius:8px;padding:2px 10px;font-size:14px;vertical-align:middle">${K[1]}</span></h2><button class="small" id="cplan" ${ch.status === 'working' ? 'disabled' : ''}>🔁 Yeniden araştır</button></div>
      <p>${esc(p.ozet)}</p>
      <div class="q3">${(p.sorular || []).map((x, i) => `<div><span style="font-size:22px">${(CEV[x.cevap] || CEV.kismen)[0]}</span><span><b>${String(i + 1).padStart(2, '0')} · ${esc(x.soru)}</b> — ${(CEV[x.cevap] || CEV.kismen)[1]}<br><span class="small mute">${esc(x.gerekce)}</span></span></div>`).join('')}</div>
      ${p.izleyici ? `<p class="small" style="margin-top:12px"><b>İzleyici:</b> ${esc(p.izleyici)}</p>` : ''}${p.para ? `<p class="small"><b>Para kazanma:</b> ${esc(p.para)}</p>` : ''}
      ${(p.riskler || []).length ? `<div class="warn small"><b>Riskler:</b><ul style="margin:4px 0 0 18px;padding:0">${p.riskler.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
      ${p.seri ? `<p class="small" style="margin-top:10px">📺 <b>Seri önerisi:</b> ${esc(p.seri.ad)} (${p.seri.gun} gün) — ${esc(p.seri.aciklama)}</p>` : ''}</div>
    ${(p.kanallar || []).length ? `<div class="card" style="margin-bottom:14px"><h3 style="margin-top:0">Bu nişte izlenen kanallar</h3>${p.kanallar.map(k => `<p class="small" style="margin:6px 0">${k.url ? `<a href="${esc(k.url)}" target="_blank" rel="noopener">${esc(k.ad)}</a>` : esc(k.ad)} — ${esc(k.not)}</p>`).join('')}</div>` : ''}
    <div class="card" style="margin-bottom:14px"><h3 style="margin-top:0">💡 ${p.fikirler.length} video fikri</h3>${p.fikirler.map((x, i) => `<div class="idea"><div><b>${esc(x.baslik)}</b><div class="small mute">"${esc(x.hook)}"${x.tur ? ' · ' + esc(x.tur) : ''}</div></div><button class="small" data-idea="${i}">Bölüm yap</button></div>`).join('')}</div>
    ${(p.check || []).length ? `<div class="warn small" style="margin-bottom:10px"><b>Kontrol edin:</b><ul style="margin:4px 0 0 18px;padding:0">${p.check.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
    ${(p.sources || []).length ? `<details class="card"><summary class="small">Kaynaklar (${p.sources.length})</summary>${p.sources.map(s => `<p class="small" style="margin:4px 0"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></p>`).join('')}</details>` : ''}`;
}
function spark(vals, w = 300, h = 60, col = '#ff2d2d') {
  if (!vals.length) return ''; const mn = Math.min(...vals), mx = Math.max(...vals), r = mx - mn || 1;
  const pts = vals.map((v, i) => `${(i / Math.max(1, vals.length - 1) * w).toFixed(1)},${(h - 4 - (v - mn) / r * (h - 8)).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/></svg>`;
}
function statsTab(ch) {
  const s = ch.stats, k = ch.keys, hist = ch.history || [];
  const conn = `<div class="card" style="margin-bottom:14px"><div class="row tight" style="flex-wrap:wrap;gap:8px">
      <button class="gold small" id="cstats" ${ch.status === 'working' ? 'disabled' : ''}>🔄 İstatistikleri güncelle</button>
      ${k.client ? (k.linked ? '<span class="small" style="color:#22c55e">● Google hesabı bağlı (izlenme süresi, abone, gelir)</span> <button class="small" id="cunlink">Bağlantıyı kaldır</button>' : `<a class="btn small" href="/api/youtube/oauth/start?ch=${ch.id}">🔗 Google hesabıyla bağla (gelir ve izlenme süresi)</a>`) : '<span class="small mute">Gelir ve izlenme süresi için <a href="#/ayarlar">Bağlantılar</a>\'dan Google istemcisini ekleyin.</span>'}
      ${!k.api && !k.linked ? '<span class="small" style="color:#d39b22">Önce <a href="#/ayarlar">Bağlantılar</a>\'dan YouTube Data API anahtarı girin.</span>' : ''}</div>
      <p class="help" style="margin:8px 0 0">Kanal ayarlarında YouTube kanalının @kullanıcı adını ya da UC… kimliğini yazın. Sayılar günde bir kez kendiliğinden kaydedilir; trend grafiği zamanla dolar.</p></div>`;
  if (!s) return conn + '<p class="mute">Henüz istatistik alınmadı.</p>';
  const daily = s.daily || [], sum = f => daily.reduce((a, r) => a + (+r[f] || 0), 0);
  return conn + `<div class="row tight" style="align-items:center;margin-bottom:10px">${s.thumb ? `<img src="${esc(s.thumb)}" style="width:40px;height:40px;border-radius:50%">` : ''}<b>${esc(s.title)}</b><span class="small mute">${esc(s.handle)} · ${new Date(s.at).toLocaleString('tr-TR')}</span></div>
    <div class="kpis"><div class="kpi"><span>Abone</span><b>${s.hidden_subs ? 'gizli' : num(s.subs)}</b>${hist.length > 1 ? spark(hist.map(h => h.subs), 200, 34) : ''}</div><div class="kpi"><span>Toplam izlenme</span><b>${num(s.views)}</b>${hist.length > 1 ? spark(hist.map(h => h.views), 200, 34, '#38bdf8') : ''}</div><div class="kpi"><span>Video</span><b>${num(s.videos_n)}</b></div>
      ${daily.length ? `<div class="kpi"><span>Son 28 gün izlenme</span><b>${num(sum('views'))}</b></div><div class="kpi"><span>Son 28 gün izlenme süresi</span><b>${num(Math.round(sum('estimatedMinutesWatched') / 60))} sa</b></div><div class="kpi"><span>Son 28 gün net abone</span><b>${num(sum('subscribersGained') - sum('subscribersLost'))}</b></div>${s.money ? `<div class="kpi"><span>Son 28 gün tahmini gelir</span><b>${sum('estimatedRevenue').toLocaleString('tr-TR', { maximumFractionDigits: 2 })} $</b></div>` : ''}` : ''}</div>
    ${daily.length ? `<div class="card" style="margin-bottom:14px"><span class="small mute">Günlük izlenme (son 28 gün)</span>${spark(daily.map(r => +r.views || 0), 600, 90)}${s.money ? `<span class="small mute">Günlük tahmini gelir</span>${spark(daily.map(r => +r.estimatedRevenue || 0), 600, 60, '#22c55e')}` : ''}</div>` : ''}
    <div class="card"><h3 style="margin-top:0">Son videolar</h3><div style="overflow-x:auto"><table class="vt"><tr><th>Video</th><th>Tarih</th><th>Süre</th><th class="n">İzlenme</th><th class="n">Beğeni</th><th class="n">Yorum</th></tr>
      ${(s.videos || []).map(v => `<tr><td><a href="https://www.youtube.com/watch?v=${esc(v.id)}" target="_blank" rel="noopener">${esc(v.title)}</a></td><td>${new Date(v.at).toLocaleDateString('tr-TR')}</td><td>${v.sec <= 180 ? v.sec + ' sn' : Math.round(v.sec / 60) + ' dk'}</td><td class="n">${num(v.views)}</td><td class="n">${num(v.likes)}</td><td class="n">${num(v.comments)}</td></tr>`).join('')}</table></div></div>`;
}
function bindChannel(ch, tab) {
  const on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; };
  const act = async (b, msg) => { try { await api('/channels/' + ch.id, { method: 'POST', body: b }); if (msg) toast(msg); render(); } catch (e) { toast(e.message, true); } };
  bindStyle();
  on('#csave', () => { const f = formData(); act({ action: 'save', name: f.name, data: f.data }, 'Kaydedildi'); });
  document.querySelectorAll('[data-unsave]').forEach(x => x.onclick = e => { e.preventDefault(); if (confirm('Bu karakter kanal kütüphanesinden çıkarılsın mı? (Önceki bölümler etkilenmez)')) act({ action: 'unsavechar', id: x.dataset.unsave }, 'Çıkarıldı'); });
  on('#cdel', () => act({ action: 'delete', confirm: $('#cdelname').value }).then(() => { if (!$('#cdel')) location.hash = '#/'; }));
  on('#cplan', () => act({ action: 'plan' }, 'Claude nişi araştırıyor'));
  on('#orn_go', async () => { const fl = $('#orn_file'); if (!fl || !fl.files.length) return toast('Önce bir video seçin', true);
    try { toast('Örnek video yükleniyor…'); const up = await uploadClips([fl.files[0]], () => {}); await act({ action: 'ornek', video: up[0].path }, 'Claude örnek videoyu inceliyor (2–5 dk)'); } catch (e) { toast(e.message, true); } });
  on('#orn_apply', () => act({ action: 'ornek_uygula', uslup: $('#orn_uslup') ? $('#orn_uslup').checked : true }, 'Özel tarz kanala uygulandı'));
  on('#cstats', () => act({ action: 'stats' }));
  on('#cunlink', () => act({ action: 'unlink' }, 'Bağlantı kaldırıldı'));
  const ideas = (ch.plan && ch.plan.fikirler) || [];
  document.querySelectorAll('[data-idea]').forEach(b => b.onclick = () => { const x = ideas[+b.dataset.idea]; if (tab !== 'bolumler') { sessionStorage.setItem('yt_idea', JSON.stringify(x)); location.hash = `#/k/${ch.id}/bolumler`; return; } $('#e_topic').value = x.baslik; $('#e_hook').value = x.hook || ''; $('#e_topic').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  if (tab === 'bolumler') { const d = ch.data || {};
    try { const x = JSON.parse(sessionStorage.getItem('yt_idea') || 'null'); if (x) { $('#e_topic').value = x.baslik; $('#e_hook').value = x.hook || ''; sessionStorage.removeItem('yt_idea'); } } catch {}
    const fl = $('#e_clips'); if (fl) fl.onchange = () => { $('#e_clist').innerHTML = [...fl.files].map((x, i) => `<div id="cl${i}">🎬 ${esc(x.name)} · ${(x.size / 1048576).toFixed(0)} MB <span class="mute"></span></div>`).join(''); };
    on('#e_go', async () => { $('#e_go').disabled = true; try {
      let clips;
      let ses_kaydi; const sf = $('#e_ses'); if (sf && sf.files.length) { toast('Ses kaydı yükleniyor…'); ses_kaydi = (await uploadClips([sf.files[0]], () => {}))[0].path; }
      let ana_video; const af = $('#e_ana'); if (af && af.files.length) { if (ses_kaydi) throw new Error('Ses kaydı ve konuştuğunuz videodan yalnız birini seçin'); toast('Video yükleniyor…'); ana_video = (await uploadClips([af.files[0]], () => {}))[0]; }
      if (fl && (fl.files.length || d.style !== 'haber')) { if (!fl.files.length) throw new Error('Önce klipleri seçin'); clips = await uploadClips([...fl.files], (i, m) => { const el = document.querySelector(`#cl${i} span`); if (el) el.textContent = m; }); }
      const r = await api('/episodes', { method: 'POST', body: { ana_video, channel_id: ch.id, topic: $('#e_topic').value, hook: $('#e_hook').value, seconds: +$('#e_sec').value, day: +$('#e_day').value, notes: $('#e_notes').value, web: $('#e_web').checked, clips, metin: $('#e_metin') ? $('#e_metin').value : undefined, ses_kaydi, kendi_ses: $('#e_kendi') ? $('#e_kendi').checked : false, hedef_sn: $('#e_hedef') ? +$('#e_hedef').value || 0 : undefined } }); location.hash = '#/b/' + r.id; } catch (e) { toast(e.message, true); $('#e_go').disabled = false; } });
  }
}

/* ---------- bölüm sayfası ---------- */
const FIELDS = { gorsel: [['title', 'Başlık (*vurgu*)'], ['points', 'Etiketler (satır satır, en fazla 3)']], sayi: [['value', 'Rakam'], ['top', 'Üst yazı'], ['label', 'Alt etiket']], baslik: [['ust', 'Üst satır'], ['ana', 'Başlık']], vurgu: [['text', 'Cümle (*vurgu*)']], kart: [['icon', 'İkon'], ['title', 'Başlık'], ['sub', 'Alt başlık'], ['foot', 'Küçük yazı'], ['alt', 'Kart altı']],
  adimlar: [['title', 'Başlık'], ['items', 'Adımlar (satır satır)'], ['active', 'Kaçıncıya kadar yansın']], madde: [['no', 'No'], ['title', 'Başlık'], ['visual', 'Görsel'], ['value', 'Izgara sayısı'], ['items', 'Öğeler (etiket | ikon/trend)'], ['verdict', 'X kartı yazısı']],
  grafik: [['items', 'Grafikler (etiket | up/down/flat)'], ['verdict', 'X kartı yazısı']], liste: [['title', 'Başlık'], ['items', 'Maddeler (satır satır)'], ['sonuc', 'Sonuç']], ikonlar: [['title', 'Başlık'], ['items', 'Kartlar (etiket | ikon)']], terminal: [['cmd', 'Komut (> ile başlar)'], ['lines', 'Satırlar (✓, satır satır)']], dalga: [['title', 'Üst etiket'], ['etiket', 'Sonuç yazısı'], ['once', 'Önce'], ['sonra', 'Sonra'], ['kes', 'Damga']], paket: [['title', 'Kutu adı'], ['kelime', 'Yorum kelimesi'], ['alt', 'Açıklama']], cta: [['ust', 'Üst'], ['kelime', 'Yorum kelimesi'], ['alt', 'Kart yazısı'], ['son', 'Son satır']],
  pencere: [['title', 'Pencere adı'], ['items', 'Görevler (satır satır)'], ['etiket', 'Üst etiket'], ['ikinci_title', '2. pencere adı (kıyas)'], ['ikinci_items', '2. pencere görevleri']], istem: [['soru', 'Üst başlık'], ['yazi', 'Yazılan istek'], ['ipucu', 'Boş kutu yazısı'], ['rozet', 'Küçük etiket'], ['etiket', 'Alt vurgu etiketi']],
  secici: [['title', 'Başlık'], ['items', 'Seçenekler (satır satır)'], ['secilen', 'Seçilen']], dosyalar: [['title', 'Başlık'], ['items', 'Dosyalar (satır satır)']], site: [['ad', 'Site adı'], ['baslik', 'Büyük yazı'], ['buton', 'Düğme'], ['urunler', 'Ürünler (satır satır, en fazla 3)']],
  cubuk: [['items', 'Çubuklar (etiket | değer | açıklama | kirmizi)']], fis: [['title', 'Başlık'], ['items', 'Satırlar (ad | tutar)'], ['toplam', 'Toplam']], takvim: [['ust', 'Üst bant'], ['ana', 'Ana yazı'], ['alt', 'Alt yazı']],
  zaman: [['title', 'Başlık'], ['items', 'Haplar (satır satır)'], ['aktif', 'Kaç tanesi yansın'], ['alt', 'Alt yazı']], karsilastir: [['sol', 'Sol'], ['sag', 'Sağ'], ['isaret', 'İşaret (= ≠ > <)'], ['yazi', 'Sonuç yazısı']], profil: [['title', 'Verilen şey'], ['kelime', 'Yorum kelimesi'], ['alt', 'Profil açıklaması'], ['link', 'DM bağlantı adı']] };
const LISTF = ['ikinci_items', 'urunler'];
const isTrend = s => s.type === 'grafik' || (s.type === 'madde' && /^(trend|carpi)/.test(s.visual || ''));
const itemsText = s => (s.items || []).map(x => s.type === 'cubuk' ? [x.label, x.value, x.alt, x.renk === 'kirmizi' ? 'kirmizi' : ''].filter(v => v !== '' && v != null).join(' | ') : s.type === 'fis' ? [x.label, x.value].join(' | ') : typeof x === 'string' ? x : [x.label, isTrend(s) ? x.trend : x.icon].filter(Boolean).join(' | ')).join('\n');
function mekRow(s, i, working) {   // 3D mekanizma adımı
  const dis = working ? 'disabled' : '', DZ = window.MEKDZ, O = (window.MEK3D && MEK3D.ORTAK) || { hareket: {}, isaret: {} };
  const R = DZ ? (() => { const parcalar = {}, kameralar = { genel: 'genel', on: 'önden', ust: 'üstten', yan: 'yandan', uzak: 'uzaktan', arka: 'arkadan' }; (DZ.parcalar || []).forEach(p => { parcalar[p.id] = p.etiket || p.id; kameralar['yakin:' + p.id] = 'yakın: ' + (p.etiket || p.id); }); return { parcalar, kameralar, efekt: { yok: '' }, alanlar: { etiket: 'bool' } }; })() : (window.MEK3D && MEK3D.RIGS[window.MEKRIG || 'motor']) || { parcalar: {}, kameralar: {}, efekt: {} };
  const sel = (f, obj, cur, empty) => `<select data-f="${f}" ${dis} style="width:auto">${empty ? `<option value="">${empty}</option>` : ''}${Object.keys(obj).map(k => `<option value="${k}" ${k === cur ? 'selected' : ''} title="${esc(obj[k])}">${k}</option>`).join('')}</select>`;
  const parts = Object.keys(R.parcalar).join(', ');
  return `<div class="scn" data-i="${i}" data-type="mek"><div class="no">${i + 1}</div><div>
    <textarea data-f="say" rows="2" ${dis} title="Anlatıcının söyleyeceği">${esc(s.say)}</textarea>
    <div class="flds"><div style="grid-column:1/-1"><label>Eklenecek parçalar <span class="small mute">(virgülle: ${esc(parts)})</span></label><input data-f="parca_ekle" value="${esc((s.parca_ekle || []).join(', '))}" ${dis}></div>
      <div><label>Kaldırılacak</label><input data-f="parca_cikar" value="${esc((s.parca_cikar || []).join(', '))}" ${dis}></div>
      <div><label>Üst başlık</label><input data-f="baslik" value="${esc(s.baslik || '')}" ${dis} placeholder="BUJİ"></div>
      <div><label>Altyazıda kırmızı kelime</label><input data-f="vurgu_kelime" value="${esc((s.vurgu_kelime || []).join(', '))}" ${dis}></div>
      ${DZ ? `<div style="grid-column:1/-1"><label>Çalışan hareketler <span class="small mute">(virgülle: ${esc((DZ.hareketler || []).map(h => h.id).join(', '))})</span></label><input data-f="aktif" value="${esc((s.aktif || []).join(', '))}" ${dis}></div>` : ''}</div>
    <div class="sel3" style="flex-wrap:wrap">${sel('kamera', R.kameralar, s.kamera)}${sel('hareket', O.hareket, s.hareket)}${sel('efekt', R.efekt, s.efekt)}${sel('vurgu', R.parcalar, s.vurgu, 'vurgu yok')}${sel('isaret', O.isaret, s.isaret, 'işaret yok')}
      <select data-f="baslik_renk" ${dis} style="width:auto"><option value="sari">sarı başlık</option><option value="kirmizi" ${s.baslik_renk === 'kirmizi' ? 'selected' : ''}>kırmızı başlık</option></select>
      ${Object.entries(R.alanlar || {}).map(([k, ty]) => ty === 'bool' ? `<label style="display:flex;gap:4px;align-items:center;margin:0;font-weight:400"><input type="checkbox" data-f="${k}" data-ty="bool" ${s[k] ? 'checked' : ''} ${dis} style="width:auto"> ${k.replace(/_/g, ' ')}</label>`
        : Array.isArray(ty) ? `<select data-f="${k}" data-ty="list" ${dis} style="width:auto"><option value="">${k}: —</option>${ty.map(x => `<option value="${x}" ${String(s[k]) === String(x) ? 'selected' : ''}>${k}: ${x}</option>`).join('')}</select>`
        : `<input data-f="${k}" data-ty="${ty}" value="${esc(s[k] == null ? '' : s[k])}" placeholder="${k.replace(/_/g, ' ')}" ${dis} style="width:130px">`).join('')}</div>
  </div></div>`;
}
function sceneRow(s, i, working, icons, imgUrl) {
  if (s.type === 'mek') return mekRow(s, i, working);
  const dis = working ? 'disabled' : '';
  const hasImg = s.type === 'gorsel' || (s.type === 'madde' && s.visual === 'gorsel'), im = s.image || {};
  const imgBox = hasImg ? `<div style="grid-column:1/-1;display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-top:4px">
      ${imgUrl ? `<img src="${esc(imgUrl)}" style="width:150px;height:150px;object-fit:cover;border-radius:10px;border:1px solid var(--line)">` : '<div style="width:150px;height:150px;border-radius:10px;border:1px dashed var(--line);display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--mute);text-align:center;padding:8px">Görsel video oluşturulurken hazırlanır</div>'}
      <div style="flex:1;min-width:220px"><label>Görsel kaynağı</label><select data-f="img_src" ${dis}><option value="foto" ${im.src !== 'cizim' ? 'selected' : ''}>📷 Gerçek fotoğraf (Wikimedia Commons)</option><option value="cizim" ${im.src === 'cizim' ? 'selected' : ''}>✏️ Teknik çizim (yapay zekâ)</option></select>
        <label>Fotoğraf arama (İngilizce)</label><input data-f="img_q" value="${esc(im.q)}" ${dis} placeholder="turbocharger cutaway">
        <label>Çizim tarifi (İngilizce)</label><input data-f="img_prompt" value="${esc(im.prompt_en)}" ${dis} placeholder="cutaway illustration of…">
        ${im.credit ? `<div class="small mute" style="margin-top:4px">📷 <a href="${esc(im.credit.page)}" target="_blank" rel="noopener">${esc(im.credit.title)}</a> · ${esc(im.credit.author)} · ${esc(im.credit.license)}</div>` : im.kind === 'cizim' ? '<div class="small mute" style="margin-top:4px">✏️ Yapay zekâ çizimi</div>' : ''}
        ${working ? '' : `<button class="small" data-reimg="${i}" style="margin-top:6px">🔁 Bu görseli yeniden bul</button>`}</div></div>` : '';
  const fl = (FIELDS[s.type] || []).map(([k, n]) => LISTF.includes(k) ? `<div style="grid-column:1/-1"><label>${n}</label><textarea data-f="${k}" rows="3" ${dis}>${esc((s[k] || []).join('\n'))}</textarea></div>` : k === 'lines' ? `<div style="grid-column:1/-1"><label>${n}</label><textarea data-f="lines" rows="3" ${dis}>${esc((s.lines || []).join('\n'))}</textarea></div>` : k === 'points' ? `<div style="grid-column:1/-1"><label>${n}</label><textarea data-f="points" rows="3" ${dis}>${esc((s.points || []).join('\n'))}</textarea></div>` : k === 'items' ? `<div style="grid-column:1/-1"><label>${n}</label><textarea data-f="items" rows="${Math.max(2, (s.items || []).length)}" ${dis}>${esc(itemsText(s))}</textarea></div>`
    : k === 'icon' ? `<div><label>${n}</label><select data-f="icon" ${dis}>${icons.map(x => `<option ${x === s.icon ? 'selected' : ''}>${x}</option>`).join('')}</select></div>`
    : k === 'visual' ? `<div><label>${n}</label><input data-f="visual" value="${esc(s.visual)}" ${dis} title="izgara, trend_up, trend_down, carpi, ikonlar, tik, ikon:ad"></div>`
    : `<div><label>${n}</label><input data-f="${k}" value="${esc(s[k] == null ? '' : s[k])}" ${dis}></div>`).join('');
  return `<div class="scn" data-i="${i}" data-type="${s.type}"><div class="no">${i + 1}</div><div>
    <div class="small mute">${TYPES[s.type] || s.type}</div>
    <textarea data-f="say" rows="2" ${dis} title="Avatarın söyleyeceği">${esc(s.say)}</textarea>
    <div class="flds">${imgBox}${fl}<div><label>Altyazı vurgusu</label><input data-f="emph" value="${esc((s.emph || []).join(', '))}" ${dis}></div></div>
    <div class="sel3"><select data-f="gesture" ${dis}>${Object.entries(GEST).map(([k, n]) => `<option value="${k}" ${k === s.gesture ? 'selected' : ''}>${n}</option>`).join('')}</select><select data-f="expr" ${dis}>${Object.entries(EXPR).map(([k, n]) => `<option value="${k}" ${k === s.expr ? 'selected' : ''}>${n}</option>`).join('')}</select><select data-f="side" ${dis}><option value="sag" ${s.side !== 'sol' ? 'selected' : ''}>Avatar sağda</option><option value="sol" ${s.side === 'sol' ? 'selected' : ''}>Avatar solda</option></select></div>
  </div></div>`;
}
function collectScenes(orig) {
  return [...document.querySelectorAll('.scn')].map((r, i) => {
    const o = { ...orig[i] }; r.querySelectorAll('[data-f]').forEach(el => {
      const k = el.dataset.f, v = el.value;
      if (o.type === 'mek' && ['parca_ekle', 'parca_cikar', 'vurgu_kelime', 'aktif'].includes(k)) o[k] = v.split(',').map(x => x.trim()).filter(Boolean);
      else if (o.type === 'mek' && el.dataset.ty === 'bool') o[k] = el.checked;
      else if (o.type === 'mek' && el.dataset.ty === 'list') { if (v === '') delete o[k]; else o[k] = /^\d+$/.test(v) ? +v : v; }
      else if (o.type === 'mek' && el.dataset.ty === 'num') { if (v === '') delete o[k]; else o[k] = +v; }
      else if (k === 'emph') o.emph = v.split(',').map(x => x.trim()).filter(Boolean);
      else if (k === 'lines') o.lines = v.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 4);
      else if (k === 'points') o.points = v.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3);
      else if (k === 'img_src' || k === 'img_q' || k === 'img_prompt') { const key = { img_src: 'src', img_q: 'q', img_prompt: 'prompt_en' }[k]; o.image = { ...(o.image || {}) }; if ((o.image[key] || '') !== v) { o.image[key] = v; o.image.path = null; o.image.credit = null; o.image.kind = null; } }
      else if (LISTF.includes(k)) o[k] = v.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 4);
      else if (k === 'aktif') o.aktif = v === '' ? null : +v;
      else if (k === 'items' && o.type === 'cubuk') o.items = v.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 2).map(line => { const [a, b, c, e] = line.split('|').map(x => x.trim()); return { label: a, value: +b || 100, alt: c === 'kirmizi' ? '' : c || '', renk: [c, e].includes('kirmizi') ? 'kirmizi' : 'vurgu' }; });
      else if (k === 'items' && o.type === 'fis') o.items = v.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 5).map(line => { const [a, b] = line.split('|').map(x => x.trim()); return { label: a, value: b || '' }; });
      else if (k === 'items') o.items = v.split('\n').map(x => x.trim()).filter(Boolean).map(line => { if (['adimlar', 'liste', 'pencere', 'secici', 'dosyalar', 'zaman'].includes(o.type)) return line; const [a, b] = line.split('|').map(x => x.trim()); return o.type === 'grafik' || ['up', 'down', 'flat'].includes(b) ? { label: a, trend: b || 'up' } : { label: a, icon: b || 'soru', trend: 'up' }; });
      else if (k === 'value' && o.type === 'madde') o.value = +v || 10;
      else if (k === 'active') o.active = v === '' ? null : +v;
      else o[k] = v;
    });
    return o;
  });
}
async function uploadClips(files, onMsg) {   // klipler tarayıcıdan doğrudan depoya (sırayla, ilerlemeli)
  const out = [];
  for (const [i, x] of files.entries()) {
    const tg = await api('/clip/target', { method: 'POST', body: { name: x.name, size: x.size } });
    await new Promise((ok, no) => { const r = new XMLHttpRequest(); r.open('PUT', tg.url); r.setRequestHeader('Content-Type', x.type || 'video/mp4');
      r.upload.onprogress = e => { if (e.lengthComputable) onMsg(i, '· yükleniyor %' + Math.round(e.loaded / e.total * 100)); };
      r.onload = () => r.status < 300 ? ok() : no(new Error(x.name + ' yüklenemedi: HTTP ' + r.status)); r.onerror = () => no(new Error(x.name + ' yüklenemedi (bağlantı)')); r.send(x); });
    onMsg(i, '· ✓'); out.push({ path: tg.path, name: x.name, size: x.size });
  }
  return out;
}
const OVN = { yok: '— (yalnız çekim)', baslik: 'Sarı başlık', etiket: 'Konum etiketi', sayi: 'Sayaç', liste: 'Liste', harita: 'Harita', soru: 'Kapanış sorusu' };
function yerView(ep) {
  const sc = ep.script, working = ep.status === 'working', id = ep.id, d = ep.channel.data || {}, clips = (ep.yer && ep.yer.clips) || [];
  const steps = [['script', 'Senaryo'], ['review', 'Onay'], ['voice', 'Ses'], ['render', 'Video'], ['done', 'Hazır']]; const si = steps.findIndex(s => s[0] === ep.stage);
  const copt = cur => `<option value="">—</option>` + clips.filter(c => c.thumb_url).map(c => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${c.id}${c.sec ? ' · ' + c.sec.toFixed(0) + ' sn' : ''}</option>`).join('');
  const thumbOf = idc => { const c = clips.find(x => x.id === idc); return c && c.thumb_url ? `<img src="${esc(c.thumb_url)}" style="width:100%;border-radius:8px;display:block">` : ''; };
  const ovFields = (o, k) => { const m = o.map || {};
    return `<div class="row tight" style="gap:8px;flex-wrap:wrap;margin-top:6px"><select data-k="ovt" data-i="${k}" style="width:auto">${Object.entries(OVN).map(([v, n]) => `<option value="${v}" ${o.type === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
      ${['baslik', 'etiket', 'soru'].includes(o.type) ? `<input data-k="text" value="${esc(o.text || '')}" placeholder="Yazı" style="flex:1;min-width:160px"><input data-k="sub" value="${esc(o.sub || '')}" placeholder="Alt yazı (isteğe bağlı)" style="flex:1;min-width:160px">` : ''}
      ${o.type === 'sayi' ? `<input data-k="prefix" value="${esc(o.prefix || '')}" placeholder="~" style="width:50px"><input data-k="value" type="number" value="${esc(o.value)}" style="width:120px"><input data-k="unit" value="${esc(o.unit || '')}" placeholder="birim (KİŞİ, METRE)" style="width:150px"><input data-k="sub" value="${esc(o.sub || '')}" placeholder="alt yazı" style="flex:1;min-width:120px">` : ''}
      ${o.type === 'liste' ? `<textarea data-k="items" rows="3" style="flex:1;min-width:240px" placeholder="Her satır: Ad | küçük alt yazı">${esc((o.items || []).map(i => i.t + (i.s ? ' | ' + i.s : '')).join('\n'))}</textarea>` : ''}
      ${o.type === 'harita' ? `<select data-k="mk" style="width:auto">${[['ulke', 'Ülkede konum'], ['bolge', 'İlçe + komşuları'], ['rota', 'Karayolu rotası + km'], ['yol', 'Tarihî / tematik güzergâh']].map(([v, n]) => `<option value="${v}" ${m.kind === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <input data-k="mtitle" value="${esc(m.title || '')}" placeholder="Büyük başlık" style="width:150px"><input data-k="mplace" value="${esc(m.place || '')}" placeholder="Yer (ör. Gideros Koyu, Cide, Kastamonu)" style="flex:1;min-width:200px">
        <select data-k="mlevel" style="width:auto" title="Bölge haritasında: ilin/ilçenin bütün sınır komşuları otomatik çizilir">${[['il', 'İl + komşu iller'], ['ilce', 'İlçe + komşu ilçeler']].map(([v2, n]) => `<option value="${v2}" ${(m.level || 'il') === v2 ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <input data-k="mfrom" value="${esc(m.from || '')}" placeholder="Rota başı" style="width:150px"><input data-k="mnear" value="${esc((m.near || []).join(', '))}" placeholder="Komşular (otomatik bulunamazsa)" style="width:200px"><input data-k="msea" value="${esc(m.sea || '')}" placeholder="Deniz adı" style="width:120px"><input data-k="msub" value="${esc(m.sub || '')}" placeholder="Alt satır" style="width:180px">
        <input data-k="mpath" value="${esc((m.path || []).join(', '))}" placeholder="Güzergâh durakları, sırayla (ör. Tebriz, Erzurum, Bayburt, Trabzon)" style="flex:1;min-width:260px"><input data-k="mpname" value="${esc(m.path_name || '')}" placeholder="Güzergâh adı (İPEK YOLU)" style="width:170px">
        <input data-k="mpoints" value="${esc((m.points || []).join(', '))}" placeholder="Ayrıca işaretlenecek yerler (virgülle)" style="flex:1;min-width:220px"><input data-k="mcountries" value="${esc((m.countries || []).join(', '))}" placeholder="Komşu ülkeler (İran, Gürcistan)" style="width:200px">` : ''}</div>`; };
  app.innerHTML = `<a class="small mute" href="#/k/${ep.channel.id}/bolumler">← ${esc(ep.channel.name)}</a>
    <h1 style="margin:4px 0">${d.series && ep.day ? `<span class="day">${DAYW[d.lang] || 'GÜN'} ${ep.day}</span> ` : ''}📍 ${esc(ep.title || ep.topic)}</h1>
    <div class="row tight small mute" style="margin-bottom:10px">${steps.map((s, i) => `<span style="${i === si ? 'color:#fff;font-weight:700' : i < si ? 'color:#22c55e' : ''}">${i < si ? '✓ ' : ''}${s[1]}</span>`).join(' → ')}${ep.est_sec ? ` · ≈ ${ep.est_sec} sn` : ''}</div>
    ${working ? `<div class="card" style="margin-bottom:12px"><div class="spin" style="display:inline-block;width:16px;height:16px;vertical-align:middle"></div> <span class="small">${esc(ep.progress || ep.stage_name)}</span></div>` : ''}
    ${ep.status === 'error' ? `<div class="card err" style="margin-bottom:12px">${esc(ep.error)} <button class="small" id="retry">Tekrar dene</button></div>` : ''}
    ${ep.video_url ? `<div class="card vid9" style="margin-bottom:14px;display:flex;gap:16px;flex-wrap:wrap"><video src="${esc(ep.video_url)}" controls playsinline poster="${esc(ep.cover_url || '')}"></video>
      <div style="flex:1;min-width:240px"><a class="btn small gold" href="${esc(ep.video_url)}" download>⬇ Videoyu indir</a> ${ep.cover_url ? `<a class="btn small" href="${esc(ep.cover_url)}" download>⬇ Kapak</a>` : ''}
      ${sc ? `<label>YouTube başlığı</label><div class="copy"><input value="${esc(sc.title)}" readonly><button class="small" data-copy="${esc(sc.title)}">Kopyala</button></div>
      <label>Açıklama</label><div class="copy"><textarea rows="3" readonly>${esc(sc.description)}</textarea><button class="small" data-copy="${esc(sc.description + (sc.tags && sc.tags.length ? '\n\n' + sc.tags.map(t => '#' + t.replace(/\s+/g, '')).join(' ') : ''))}">Kopyala</button></div>` : ''}<p class="small mute">Harita verisi: © OpenStreetMap katkıcıları (açıklamaya eklemeniz önerilir).</p></div></div>` : ''}
    <details class="card" ${sc ? '' : 'open'} style="margin-bottom:12px"><summary class="small">🎬 Klipler (${clips.length})</summary>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:8px">${clips.map(c => `<div class="small">${c.thumb_url ? `<img src="${esc(c.thumb_url)}" style="width:100%;border-radius:8px">` : `<div class="mute" style="padding:20px;border:1px dashed var(--line);border-radius:8px;text-align:center">${c.bad ? esc(c.bad) : 'incelenecek'}</div>`}<b>${c.id}</b> ${esc(c.name || '')}${c.sec ? ' · ' + c.sec.toFixed(1) + ' sn' : ''}</div>`).join('')}</div>
      ${working ? '' : `<div class="row tight" style="margin-top:10px;gap:8px"><input type="file" id="addf" accept="video/*,.mov,.mp4,.m4v" multiple style="max-width:280px"><button class="small" id="addc">Klip ekle</button><span class="small mute" id="addm"></span></div><p class="help">Klip ekledikten sonra yeni çekimlerin kullanılması için "Claude'a düzelttir" ile senaryoyu yeniden yazdırın.</p>`}</details>
    ${sc ? `${window.HookUI && ep.hook ? HookUI.card(ep.hook, { first: sc.scenes[0].say, where: 'İlk sahne', unit: 'sahne', canUse: !working, canBoost: !working }) : ''}
      ${sc.geo_errors && sc.geo_errors.length ? `<div class="warn" style="margin:10px 0">Harita uyarıları: ${esc(sc.geo_errors.join(' · '))}. Yer bulunamadıysa adı "Yer, ilçe, il" biçiminde düzeltip yeniden üretin.</div>` : ''}
      <h2 style="margin-top:18px">Sahneler <span class="small mute">· ${sc.scenes.length}</span></h2>
      <div id="ys">${sc.scenes.map((x, k) => `<div class="card ys" data-i="${k}" style="padding:10px;margin-bottom:8px;display:grid;grid-template-columns:150px 1fr;gap:12px">
        <div>${x.ov.type === 'harita' ? '<div style="aspect-ratio:3/1;border-radius:8px;background:#0c1c33;display:flex;align-items:center;justify-content:center">🗺️</div>' : thumbOf(x.clip)}
          ${x.ov.type === 'harita' ? '' : `<div class="row tight" style="gap:4px;margin-top:4px"><select data-k="clip" style="width:auto;padding:4px">${copt(x.clip)}</select><input data-k="cin" type="number" step="0.5" min="0" value="${x.cin}" title="Klipte başlangıç saniyesi" style="width:64px;padding:4px"></div>`}</div>
        <div><textarea data-k="say" rows="2" ${working ? 'disabled' : ''}>${esc(x.say)}</textarea>
          <div class="row tight small" style="gap:6px"><span class="mute">Altyazı vurgusu:</span><input data-k="vurgu" value="${esc(x.vurgu || '')}" style="width:140px;padding:4px"></div>${ovFields(x.ov, k)}</div></div>`).join('')}</div>
      ${sc.check && sc.check.length ? `<div class="warn" style="margin:10px 0"><b>Kontrol edin:</b> ${esc(sc.check.join(' · '))}</div>` : ''}
      ${sc.sources && sc.sources.length ? `<details class="small" style="margin:8px 0"><summary>Kaynaklar (${sc.sources.length})</summary>${sc.sources.map(x => `<div><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || x.url)}</a></div>`).join('')}</details>` : ''}
      ${working ? '' : `<div class="card" style="margin:12px 0"><div class="row tight" style="flex-wrap:wrap;gap:8px"><button id="save">💾 Kaydet</button><button class="gold" id="produce">🎬 ${ep.video_url ? 'Videoyu yeniden üret' : 'Seslendir ve videoyu oluştur'}</button>${ep.voice ? '<button class="small" id="revoice">🔊 Yeniden seslendir</button>' : ''}</div>
        <label style="margin-top:12px">Claude'a düzelttir</label><textarea id="fb" rows="2" placeholder="Örn: Kanyon sahneleri daha uzun olsun; şelaleye bir sayaç ekle"></textarea><button class="small" id="rescript" style="margin-top:6px">Düzeltmeyle yeniden yaz</button></div>`}` : ''}
    <details class="card" style="margin-top:14px"><summary class="small">Bölüm ayarları</summary><label>Gün numarası</label><input id="dayn" type="number" min="1" value="${ep.day || 1}" style="width:120px"> <button class="small" id="dayb">Kaydet</button>
      <p class="small" style="margin-top:12px">Bölümü sil: klipler, ses ve video kalıcı olarak silinir.</p><button class="danger small" id="del">Bölümü sil</button></details>`;
  const act = async (b, msg) => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: b }); if (msg) toast(msg); render(); } catch (e) { toast(e.message, true); } };
  const on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; };
  const collect = () => ({ scenes: [...document.querySelectorAll('.ys')].map(r => { const g = k => r.querySelector(`[data-k=${k}]`); const v = k => g(k) ? g(k).value : '';
    const type = v('ovt') || 'yok', ov = { type };
    if (['baslik', 'etiket', 'soru'].includes(type)) Object.assign(ov, { text: v('text'), sub: v('sub') });
    if (type === 'sayi') Object.assign(ov, { prefix: v('prefix'), value: v('value'), unit: v('unit'), sub: v('sub') });
    if (type === 'liste') ov.items = v('items').split('\n').map(l => l.split('|')).filter(a => a[0].trim()).map(a => ({ t: a[0].trim(), s: (a[1] || '').trim() }));
    if (type === 'harita') ov.map = { kind: v('mk') || 'ulke', title: v('mtitle'), place: v('mplace'), from: v('mfrom'), to: v('mplace'), near: v('mnear').split(',').map(x => x.trim()).filter(Boolean), sea: v('msea'), sub: v('msub'), level: v('mlevel') || 'il', path: v('mpath').split(',').map(x => x.trim()).filter(Boolean), path_name: v('mpname'), points: v('mpoints').split(',').map(x => x.trim()).filter(Boolean), countries: v('mcountries').split(',').map(x => x.trim()).filter(Boolean) };
    return { say: v('say'), clip: v('clip') || null, cin: +v('cin') || 0, vurgu: v('vurgu'), ov }; }) });
  document.querySelectorAll('[data-k=ovt]').forEach(el => el.onchange = async () => { await act({ action: 'save', script: collect() }); });
  on('#save', () => act({ action: 'save', script: collect() }, 'Kaydedildi'));
  on('#produce', async () => { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'save', script: collect() } }).catch(() => {}); act({ action: 'produce' }); });
  on('#revoice', () => act({ action: 'revoice' })); on('#retry', () => act({ action: 'retry' }));
  on('#rescript', () => act({ action: 'rescript', feedback: $('#fb').value }));
  on('#addc', async () => { const f = $('#addf'); if (!f.files.length) return toast('Klip seçin', true); try { const cl = await uploadClips([...f.files], (i, m) => { $('#addm').textContent = `${i + 1}/${f.files.length} ${m}`; }); await act({ action: 'clips', clips: cl }, 'Klipler eklendi'); } catch (e) { toast(e.message, true); } });
  on('#dayb', () => act({ action: 'day', day: +$('#dayn').value }, 'Gün numarası kaydedildi'));
  on('#del', async () => { if (!confirm('Bu bölüm; klipleri, sesi ve videosuyla kalıcı olarak silinsin mi? Geri alınamaz.')) return; await act({ action: 'delete' }); location.hash = `#/k/${ep.channel.id}/bolumler`; });
  document.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Kopyalandı')));
  if (window.HookUI) HookUI.bind(document, { onUse: x => act({ action: 'hook', i: x }, 'Açılış değişti'), onBoost: () => act({ action: 'guclendir' }, 'Claude açılışı güçlendiriyor') });
  if (working) pollTimer = setTimeout(render, 5000);
}
function skecView(ep) {
  const k = ep.skec, working = ep.status === 'working', d = ep.channel.data || {}, id = ep.id;
  const steps = [['script', 'Skeç'], ['review', 'Onay'], ['voice', 'Ses'], ['render', 'Video'], ['done', 'Hazır']];
  const si = steps.findIndex(s => s[0] === ep.stage);
  const changed = k && ep.stage === 'done' && k.stage === 'review';
  app.innerHTML = `<a class="small mute" href="#/k/${ep.channel.id}/bolumler">← ${esc(ep.channel.name)}</a>
    <h1 style="margin:4px 0">${d.series && ep.day ? `<span class="day">${DAYW[d.lang] || 'GÜN'} ${ep.day}</span> ` : ''}🎭 ${esc((k && k.title) || ep.title || ep.topic)}</h1>
    <div class="row tight small mute" style="margin-bottom:10px">${steps.map((s, i) => `<span style="${i === si ? 'color:#fff;font-weight:700' : i < si ? 'color:#22c55e' : ''}">${i < si ? '✓ ' : ''}${s[1]}</span>`).join(' → ')}${k && k.est_min ? ` · ≈ ${Math.round(k.est_min * 60)} sn` : ''}</div>
    ${working ? `<div class="card" style="margin-bottom:12px"><div class="spin" style="display:inline-block;width:16px;height:16px;vertical-align:middle"></div> <span class="small">${esc(ep.progress || ep.stage_name)}</span></div>` : ''}
    ${ep.status === 'error' ? `<div class="card err" style="margin-bottom:12px">${esc(ep.error)} <button class="small" id="retry">Tekrar dene</button></div>` : ''}
    ${!k ? '<div class="card err">Bağlı skeç projesi bulunamadı (Podcast\'tan silinmiş olabilir).</div>' : ''}
    ${changed ? '<div class="warn" style="margin-bottom:12px">Senaryo video üretildikten sonra değişti; güncel hâli için videoyu yeniden üretin.</div>' : ''}
    ${ep.video_url ? `<div class="card vid9" style="margin-bottom:14px;display:flex;gap:16px;flex-wrap:wrap"><video src="${esc(ep.video_url)}" controls playsinline poster="${esc(ep.cover_url || '')}"></video>
      <div style="flex:1;min-width:240px"><a class="btn small gold" href="${esc(ep.video_url)}" download>⬇ Videoyu indir</a> ${ep.cover_url ? `<a class="btn small" href="${esc(ep.cover_url)}" download>⬇ Kapak</a>` : ''}
        ${k ? `<label>YouTube başlığı</label><div class="copy"><input value="${esc(k.title)}" readonly><button class="small" data-copy="${esc(k.title)}">Kopyala</button></div>
        ${k.meta && k.meta.description ? `<label>Açıklama</label><div class="copy"><textarea rows="3" readonly>${esc(k.meta.description)}</textarea><button class="small" data-copy="${esc(k.meta.description)}">Kopyala</button></div>` : ''}` : ''}</div></div>` : ''}
    ${k && k.lines.length ? `${window.HookUI && ep.hook ? HookUI.card(ep.hook, { first: k.lines[0].t, where: 'İlk satır', unit: 'satır', canUse: !working, canBoost: !working }) : ''}
      <h2 style="margin-top:18px">Skeç <span class="small mute">· ${k.lines.length} satır</span></h2>
      <div class="card" style="padding:10px 14px">${k.lines.map(l => `<div style="display:grid;grid-template-columns:120px 1fr;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)"><div class="small"><b>${esc(k.hosts[l.h] || '?')}</b>${l.tag ? `<div><span style="background:${l.ic ? '#cdbbff' : '#ffd84d'};color:#1a1530;border-radius:10px;padding:0 6px;font-size:11px;font-weight:700">${esc(l.tag)}</span></div>` : ''}</div>
        <div style="${l.ic ? 'font-style:italic;color:#c9b8ff' : ''}">${l.ic ? '💭 ' : ''}${esc(l.t)}${l.b ? ` <span class="small mute">(balon: ${esc(l.b)})</span>` : ''}</div></div>`).join('')}</div>
      ${working ? '' : `<div class="card" style="margin:12px 0"><div class="row tight" style="flex-wrap:wrap;gap:8px"><a class="btn" href="/podcast#/p/${esc(k.pod)}" target="_blank" rel="noopener">✏️ Satırları düzenle (iç ses, etiket, balon)</a><button class="gold" id="produce">🎬 ${ep.video_url ? 'Videoyu yeniden üret' : 'Seslendir ve videoyu oluştur'}</button>${ep.video_url ? '<button class="small" id="replan">🎥 Sahneleri yeniden planla</button>' : ''}${k.voiced ? '<button class="small" id="revoice">🔊 Yeniden seslendir</button>' : ''}<button class="small" id="sync">🔄 Yenile</button></div>
        <p class="help" style="margin:6px 0 0">Düzenleme Podcast editöründe açılır (yeni sekme); kaydedip buraya dönün ve "Yenile"ye basın. Video: Kukla → Hikâye, dikey, altyazı ${d.capstyle === 'cumle' ? 'cümle' : 'kelime kelime'}; arka planları Claude seçer. Her karakter kendi ElevenLabs sesiyle okunur.</p>
        <label style="margin-top:12px">Claude'a düzelttir</label><textarea id="fb" rows="2" placeholder="Örn: Sondaki ters köşe daha sert olsun; patronun iç sesi daha komik"></textarea><button class="small" id="rescript" style="margin-top:6px">Düzeltmeyle yeniden yaz</button></div>`}` : ''}
    <details class="card" style="margin-top:14px"><summary class="small">Bölüm ayarları</summary><label>Gün numarası</label><input id="dayn" type="number" min="1" value="${ep.day || 1}" style="width:120px"> <button class="small" id="dayb">Kaydet</button>
      <p class="small" style="margin-top:12px">Bölümü sil: skeç, ses ve video dosyaları (bağlı Podcast projesiyle birlikte) kalıcı olarak silinir.</p><button class="danger small" id="del">Bölümü sil</button></details>`;
  const act = async (b, msg) => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: b }); if (msg) toast(msg); render(); } catch (e) { toast(e.message, true); } };
  const on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; };
  on('#produce', () => act({ action: 'produce' })); on('#replan', () => act({ action: 'replan' })); on('#revoice', () => act({ action: 'revoice' }));
  on('#sync', () => act({ action: 'sync' }, 'Yenilendi')); on('#retry', () => act({ action: 'retry' }));
  on('#rescript', () => act({ action: 'rescript', feedback: $('#fb').value }));
  on('#dayb', () => act({ action: 'day', day: +$('#dayn').value }, 'Gün numarası kaydedildi'));
  on('#del', async () => { if (!confirm('Bu bölüm, sesi ve videosuyla kalıcı olarak silinsin mi? Geri alınamaz.')) return; await act({ action: 'delete' }); location.hash = `#/k/${ep.channel.id}/bolumler`; });
  document.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Kopyalandı')));
  if (window.HookUI) HookUI.bind(document, { onUse: x => act({ action: 'hook', i: x }, 'Açılış değişti'), onBoost: () => act({ action: 'guclendir' }, 'Claude açılışı güçlendiriyor') });
  if (working) pollTimer = setTimeout(render, 5000);
}
// harcama sınırı: onay bekleyen maliyet kartı + onay ekranında tahmini maliyet
async function episodeView(id) { LAST_EP = null; await episodeView0(id); const ep = LAST_EP; if (!ep || !location.hash.includes(id)) return;
  const T = ep.opts && ep.opts.butce_tahmin, M = ep.maliyet, box = document.createElement('div');
  if (T && ep.status === 'error') box.innerHTML = `<div class="card" style="margin:10px 0;border:1px solid #d39b22"><b>💰 Harcama onayı gerekiyor</b><p class="small" style="margin:6px 0">Tahmini maliyet <b>${T.usd.toFixed(2)} $</b> (≈ ${T.try} ₺); bu kanalın bölüm başına sınırı ${(+T.cap).toFixed(2)} $.</p><ul class="small" style="margin:0 0 8px 18px;padding:0">${(T.kalemler || []).map(k => `<li>${esc(k.ad)}: ${k.usd.toFixed(2)} $</li>`).join('')}</ul><button class="gold small" id="butceok">Onayla ve devam et</button> <span class="small mute">Sınırı kanal ayarlarından değiştirebilirsiniz.</span></div>`;
  else if (M && M.usd > 0 && ep.status !== 'working' && ['review', 'voice', 'render'].includes(ep.stage)) box.innerHTML = `<div class="small mute" style="margin:6px 0">💰 Üretimin tahmini maliyeti: ${M.usd.toFixed(2)} $ (≈ ${M.try} ₺) — ${(M.kalemler || []).map(k => esc(k.ad)).join(', ')}</div>`;
  const D = ep.video && ep.video.denetim;
  if (D && !ep.haber && !ep.film && !ep.masal && !ep.kurgu && ep.status !== 'working') box.innerHTML += `<div class="card" style="margin:10px 0"><b>🔍 Claude'un video kontrolü <span style="background:${D.puan >= 80 ? '#16a34a' : D.puan >= 60 ? '#d39b22' : '#dc2626'};color:#fff;border-radius:8px;padding:2px 10px;font-size:14px">${D.puan}/100</span></b><p class="small" style="margin:6px 0">${esc(D.ozet)}</p>${D.sorunlar.length ? `<ul class="small" style="margin:0 0 8px 18px;padding:0">${D.sorunlar.map(x => `<li><b>${x.sahne ? x.sahne + '. sahne' : 'Genel'}:</b> ${esc(x.sorun)}${x.oneri ? ` <span class="mute">→ ${esc(x.oneri)}</span>` : ''}</li>`).join('')}</ul><button class="gold small" id="qcfix2">✍️ Bu önerilerle senaryoyu düzelt</button>` : '<p class="small" style="color:#22c55e">Sorun bulunmadı.</p>'}</div>`;
  if (!box.innerHTML) return; const h = app.querySelector('h1'); if (h) h.after(box); else app.prepend(box);
  const qf = box.querySelector('#qcfix2'); if (qf) qf.onclick = async () => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'rescript', feedback: 'Bitmiş videonun kare kontrolünde bulunan sorunları düzelt:\n' + D.sorunlar.map(x => `- ${x.sahne ? x.sahne + '. sahne' : 'Genel'}: ${x.sorun}${x.oneri ? ' → ' + x.oneri : ''}`).join('\n') } }); toast('Claude senaryoyu düzeltiyor'); render(); } catch (e) { toast(e.message, true); } };
  const b = box.querySelector('#butceok'); if (b) b.onclick = async () => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'butceok' } }); toast('Onaylandı'); render(); } catch (e) { toast(e.message, true); } };
}
let LAST_EP = null;
async function episodeView0(id) {
  const ep = await api('/episodes/' + id); LAST_EP = ep; if (ep.opts && ep.opts.pod) return skecView(ep); if (ep.yer) return yerView(ep); if (ep.haber) return haberView(ep, id); if (ep.teknik || ep.yapi) return teknikView(ep, id); if (ep.film) return filmView(ep, id); if (ep.masal) return masalView(ep, id); if (ep.kurgu) return kurguView(ep, id);
  const sc = ep.script, working = ep.status === 'working', d = ep.channel.data || {}; window.MEKRIG = sc && sc.rig; window.MEKDZ = sc && sc.duzenek;
  const steps = [['script', 'Senaryo'], ['review', 'Onay'], ['voice', 'Ses'], ['render', 'Video'], ['done', 'Hazır']];
  const si = steps.findIndex(s => s[0] === ep.stage);
  app.innerHTML = `<a class="small mute" href="#/k/${ep.channel.id}/bolumler">← ${esc(ep.channel.name)}</a>
    <h1 style="margin:4px 0">${d.series && ep.day ? `<span class="day">${DAYW[d.lang] || 'GÜN'} ${ep.day}</span> ` : ''}${esc(ep.title || ep.topic)}</h1>
    <div class="row tight small mute" style="margin-bottom:10px">${steps.map((s, i) => `<span style="${i === si ? 'color:#fff;font-weight:700' : i < si ? 'color:#22c55e' : ''}">${i < si ? '✓ ' : ''}${s[1]}</span>`).join(' → ')}${ep.est_sec ? ` · ≈ ${ep.est_sec} sn` : ''}</div>
    ${working ? `<div class="card" style="margin-bottom:12px"><div class="spin" style="display:inline-block;width:16px;height:16px;vertical-align:middle"></div> <span class="small">${esc(ep.progress || ep.stage_name)}</span></div>` : ''}
    ${ep.status === 'error' ? `<div class="card err" style="margin-bottom:12px">${esc(ep.error)} <button class="small" id="retry">Tekrar dene</button></div>` : ''}
    ${ep.video_url ? `<div class="card vid9" style="margin-bottom:14px;display:flex;gap:16px;flex-wrap:wrap"><video src="${esc(ep.video_url)}" controls playsinline poster="${esc(ep.cover_url || '')}"></video>
      <div style="flex:1;min-width:240px"><a class="btn small gold" href="${esc(ep.video_url)}" download>⬇ Videoyu indir</a> ${ep.cover_url ? `<a class="btn small" href="${esc(ep.cover_url)}" download>⬇ Kapak</a>` : ''}
        ${sc ? `<label>YouTube başlığı</label><div class="copy"><input value="${esc(sc.title)}" readonly><button class="small" data-copy="${esc(sc.title)}">Kopyala</button></div>
        <label>Açıklama</label><div class="copy"><textarea rows="4" readonly>${esc(sc.description)}</textarea><button class="small" data-copy="${esc(sc.description)}">Kopyala</button></div>
        ${sc.tags.length ? `<label>Etiketler</label><div class="copy"><input value="${esc(sc.tags.join(', '))}" readonly><button class="small" data-copy="${esc(sc.tags.join(', '))}">Kopyala</button></div>` : ''}
        ${sc.pinned ? `<label>Sabit yorum</label><div class="copy"><input value="${esc(sc.pinned)}" readonly><button class="small" data-copy="${esc(sc.pinned)}">Kopyala</button></div>` : ''}
        ${(ep.credits || []).length ? (() => { const t = 'Images: ' + ep.credits.map(c => `${c.title} by ${c.author} (${c.license}, Wikimedia Commons)`).join('; '); return `<label>Görsel kaynakları <span class="small mute">(lisans gereği açıklamaya ekleyin)</span></label><div class="copy"><textarea rows="3" readonly>${esc(t)}</textarea><button class="small" data-copy="${esc(sc.description + '\n\n' + t)}">Açıklamayla birlikte kopyala</button></div>`; })() : ''}
        ${sc.next ? `<p class="small" style="margin-top:10px">➡️ <b>Sonraki gün için öneri:</b> ${esc(sc.next)}</p>` : ''}` : ''}</div></div>` : ''}
    ${sc ? `${window.HookUI ? HookUI.card(ep.hook, { first: sc.scenes[0] && sc.scenes[0].say, where: 'İlk sahne', unit: 'sahne', canUse: !working, canBoost: !working }) : ''}
      ${sc.check.length ? `<div class="warn" style="margin-bottom:10px"><b>Yayından önce doğrulayın:</b><ul style="margin:6px 0 0 18px;padding:0">${sc.check.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
      <label>Video başlığı</label><input id="title" value="${esc(sc.title)}" ${working ? 'disabled' : ''}>
      <h2 style="margin-top:18px">Sahneler <span class="small mute">· ${sc.scenes.length} sahne</span></h2>
      <div id="scenes">${sc.scenes.map((s, i) => sceneRow(s, i, working, ep.icons, (ep.images || [])[i])).join('')}</div>
      ${working ? '' : `<div class="card" style="margin:12px 0"><div class="row tight" style="flex-wrap:wrap;gap:8px"><button id="save">Değişiklikleri kaydet</button><button class="gold" id="produce">🎬 ${ep.voice ? 'Videoyu çiz' : 'Seslendir ve videoyu oluştur'}</button>${sc.scenes.some(x => x.type === 'gorsel' || x.visual === 'gorsel') ? '<button class="small" id="imgs">🖼️ Görselleri hazırla</button>' : ''}${ep.voice ? '<button class="small" id="revoice">🔊 Yeniden seslendir</button>' : ''}</div>
        <p class="help" style="margin:6px 0 0">Seslendirme ElevenLabs'te (≈ ${sc.scenes.reduce((a, s) => a + s.say.length, 0).toLocaleString('tr')} karakter), video GitHub Actions'ta ücretsiz çizilir (${sc.rig ? '3D: 1 dakikalık video ≈ 5–10 dk' : '1 dakikalık video ≈ 5–10 dk'}). Konuşma metni değişirse ses yeniden üretilir.</p>
        <label style="margin-top:12px">Claude'a düzelttir</label><textarea id="fb" rows="2" placeholder="Örn: 3. sahnede rakamı çıkar; sonu daha merak uyandırıcı olsun"></textarea><button class="small" id="rescript" style="margin-top:6px">Düzeltmeyle yeniden yaz</button></div>`}
      ${(sc.sources || []).length ? `<details class="card"><summary class="small">Kaynaklar (${sc.sources.length})</summary>${sc.sources.map(s => `<p class="small" style="margin:4px 0">${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title)}</p>`).join('')}</details>` : ''}` : ''}
    <details class="card" style="margin-top:14px"><summary class="small">Bölüm ayarları</summary><label>Gün numarası</label><input id="dayn" type="number" min="1" value="${ep.day || 1}" style="width:120px"> <button class="small" id="dayb">Kaydet</button>
      <p class="small" style="margin-top:12px">Bölümü sil: senaryo, ses ve video dosyaları kalıcı olarak silinir.</p><button class="danger small" id="del">Bölümü sil</button></details>`;
  const act = async (b, msg) => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: b }); if (msg) toast(msg); render(); } catch (e) { toast(e.message, true); } };
  const on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; };
  const script = () => ({ title: $('#title').value, scenes: collectScenes(sc.scenes) });
  on('#save', () => act({ action: 'save', script: script() }, 'Kaydedildi'));
  on('#produce', async () => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'save', script: script() } }); await act({ action: 'produce' }); } catch (e) { toast(e.message, true); } });
  on('#revoice', () => act({ action: 'revoice' }));
  on('#imgs', async () => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'save', script: script() } }); await act({ action: 'images' }, 'Görseller hazırlanıyor'); } catch (e) { toast(e.message, true); } });
  document.querySelectorAll('[data-reimg]').forEach(b => b.onclick = async () => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'save', script: script() } }); await act({ action: 'images', scene: +b.dataset.reimg }, 'Görsel yeniden aranıyor'); } catch (e) { toast(e.message, true); } });
  on('#rescript', () => act({ action: 'rescript', feedback: $('#fb').value }));
  on('#retry', () => act({ action: 'retry' }));
  on('#dayb', () => act({ action: 'day', day: +$('#dayn').value }, 'Gün numarası kaydedildi'));
  on('#del', async () => { if (!confirm('Bu bölüm, sesi ve videosuyla kalıcı olarak silinsin mi? Geri alınamaz.')) return; await act({ action: 'delete' }); location.hash = `#/k/${ep.channel.id}/bolumler`; });
  document.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Kopyalandı')));
  if (window.HookUI) HookUI.bind(document, { onUse: k => act({ action: 'hook', i: k }, 'Açılış değişti'), onBoost: () => act({ action: 'guclendir' }, 'Claude açılışı güçlendiriyor') });
  if (working) pollTimer = setTimeout(render, 5000);
}

/* ---------- KURGU bölümü: kendi çekimler → Claude'un kurgu planı (parça parça; işaret kaldırılan parça kesilir) ---------- */
function kurguView(ep, id) {
  const sc = ep.script, working = ep.status === 'working', d = ep.channel.data || {};
  const steps = [['script', 'Döküm + plan'], ['review', 'Onay'], ['render', 'Kurgu'], ['done', 'Hazır']];
  const si = steps.findIndex(s => s[0] === ep.stage);
  const clips = (ep.kurgu && ep.kurgu.clips) || [], th = Object.fromEntries(clips.map(c => [c.id, c]));
  const P = (sc && sc.parcalar) || [], tot = P.filter(p => p.tut !== false).reduce((a, p) => a + (p.e - p.s), 0), ham = clips.reduce((a, c) => a + (+c.sec || 0), 0);
  const fmt = x => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
  app.innerHTML = `<a class="small mute" href="#/k/${ep.channel.id}/bolumler">← ${esc(ep.channel.name)}</a>
    <h1 style="margin:4px 0">${esc(ep.title || ep.topic || 'Kurgu')}</h1>
    <div class="row tight small mute" style="margin-bottom:10px">${steps.map((s, i) => `<span style="${i === si ? 'color:#fff;font-weight:700' : i < si ? 'color:#22c55e' : ''}">${i < si ? '✓ ' : ''}${s[1]}</span>`).join(' → ')}</div>
    ${working ? `<div class="card" style="margin-bottom:12px"><div class="spin" style="display:inline-block;width:16px;height:16px;vertical-align:middle"></div> <span class="small">${esc(ep.progress || ep.stage_name)}</span></div>` : ''}
    ${ep.status === 'error' ? `<div class="card err" style="margin-bottom:12px">${esc(ep.error)} <button class="small" id="retry">Tekrar dene</button></div>` : ''}
    ${ep.video_url ? `<div class="card ${d.kurgu_format === 'yatay' ? '' : 'vid9'}" style="margin-bottom:14px;display:flex;gap:16px;flex-wrap:wrap"><video src="${esc(ep.video_url)}" controls playsinline poster="${esc(ep.cover_url || '')}" style="${d.kurgu_format === 'yatay' ? 'width:100%;max-width:720px' : ''}"></video>
      <div style="flex:1;min-width:240px"><a class="btn small gold" href="${esc(ep.video_url)}" download>⬇ Videoyu indir</a> ${ep.cover_url ? `<a class="btn small" href="${esc(ep.cover_url)}" download>⬇ Kapak</a>` : ''}
        ${sc ? `<label>YouTube başlığı</label><div class="copy"><input value="${esc(sc.title)}" readonly><button class="small" data-copy="${esc(sc.title)}">Kopyala</button></div>
        <label>Açıklama</label><div class="copy"><textarea rows="4" readonly>${esc(sc.description + (ep.video.bolum_metni ? '\n\n' + ep.video.bolum_metni : ''))}</textarea><button class="small" data-copy="${esc(sc.description + (ep.video.bolum_metni ? '\n\n' + ep.video.bolum_metni : ''))}">Kopyala</button></div>
        ${(sc.tags || []).length ? `<label>Etiketler</label><div class="copy"><input value="${esc(sc.tags.join(', '))}" readonly><button class="small" data-copy="${esc(sc.tags.join(', '))}">Kopyala</button></div>` : ''}
        ${sc.pinned ? `<label>Sabit yorum</label><div class="copy"><input value="${esc(sc.pinned)}" readonly><button class="small" data-copy="${esc(sc.pinned)}">Kopyala</button></div>` : ''}` : ''}</div></div>` : ''}
    ${clips.length ? `<div class="row tight" style="gap:8px;overflow-x:auto;margin-bottom:10px">${clips.map(c => `<div style="flex:none;width:150px"><img src="${esc(c.thumb_url || '')}" style="width:150px;border-radius:6px;background:#222;aspect-ratio:3/1;object-fit:cover"><div class="small mute">${esc(c.id)} · ${c.sec ? fmt(c.sec) : '?'}${c.words ? ' · ' + c.words + ' kelime' : ''}${c.bad ? ' · ⚠ ' + esc(c.bad) : ''}</div></div>`).join('')}</div>` : ''}
    ${sc ? `<label>Video başlığı</label><input id="title" value="${esc(sc.title)}" ${working ? 'disabled' : ''}>
      <div class="card" style="margin:10px 0"><b>Ham: ${fmt(ham)} → Kurgu: <span id="tot">${fmt(tot)}</span></b> <span class="small mute">(${P.length} parça)</span>${sc.cikarilan ? `<p class="small" style="margin:6px 0 0">✂️ ${esc(sc.cikarilan)}</p>` : ''}</div>
      <h2 style="margin-top:14px">Parçalar <span class="small mute">· işareti kaldırdığınız parça videodan çıkar</span></h2>
      <div id="parts">${P.map((p, i) => `<label class="card" style="display:flex;gap:10px;margin-bottom:6px;align-items:flex-start;cursor:pointer;${p.tut === false ? 'opacity:.5' : ''}"><input type="checkbox" data-k="${i}" ${p.tut !== false ? 'checked' : ''} ${working ? 'disabled' : ''} style="width:auto;margin-top:4px">
        <div style="flex:1"><div class="small mute">${i + 1}. ${esc(p.klip)} · ${fmt(p.s)}–${fmt(p.e)} · ${(p.e - p.s).toFixed(1)} sn${p.neden ? ' · ' + esc(p.neden) : ''}</div><div>${esc(p.metin)}</div></div></label>`).join('')}</div>
      ${working ? '' : `<div class="card" style="margin:12px 0"><div class="row tight" style="flex-wrap:wrap;gap:8px"><button id="save">Kaydet</button><button class="gold" id="produce">✂️ ${ep.video ? 'Yeniden kurgula' : 'Videoyu kurgula'}</button></div>
        <p class="help" style="margin:6px 0 0">Kurgu GitHub Actions'ta ücretsiz yapılır: kesimlerde 30 ms ses yumuşatma, hafif renk düzeltme, ses seviyesi eşitleme, 2 kelimelik altyazı, başlıklı kapak.</p>
        <label style="margin-top:12px">Claude'a düzelttir</label><textarea id="fb" rows="2" placeholder="Örn: Girişi kısalt; 2. klipteki tekrar eden açıklamayı tamamen çıkar; 60 saniyeye indir"></textarea><button class="small" id="rescript" style="margin-top:6px">Planı yeniden yap</button></div>`}` : ''}
    <details class="card" style="margin-top:14px"><summary class="small">Bölüm ayarları</summary>
      <p class="small" style="margin-top:12px">Bölümü sil: klipler, döküm ve video kalıcı olarak silinir.</p><button class="danger small" id="del">Bölümü sil</button></details>`;
  const act = async (b, msg) => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: b }); if (msg) toast(msg); render(); } catch (e) { toast(e.message, true); } };
  const on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; };
  const tut = () => [...document.querySelectorAll('#parts [data-k]')].map(x => x.checked);
  document.querySelectorAll('#parts [data-k]').forEach(x => x.onchange = () => { x.closest('label').style.opacity = x.checked ? 1 : .5; const t = tut().reduce((a, v, k) => a + (v ? P[k].e - P[k].s : 0), 0); $('#tot').textContent = fmt(t); });
  const body = () => ({ action: 'save', script: { title: $('#title').value, tut: tut() } });
  on('#save', () => act(body(), 'Kaydedildi'));
  on('#produce', async () => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: body() }); await act({ action: 'produce' }); } catch (e) { toast(e.message, true); } });
  on('#rescript', () => act({ action: 'rescript', feedback: $('#fb').value }));
  on('#retry', () => act({ action: 'retry' }));
  on('#del', async () => { if (!confirm('Bu bölüm, klipleri ve videosuyla kalıcı olarak silinsin mi? Geri alınamaz.')) return; await act({ action: 'delete' }); location.hash = `#/k/${ep.channel.id}/bolumler`; });
  document.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Kopyalandı')));
  if (working) pollTimer = setTimeout(render, 6000);
}

/* ---------- KISSA / ÇİZGİ FİLM bölümü: hikâye + Claude'un çizdiği karakter, mekân ve sahne taslakları ---------- */
/* ---------- haber: sahne listesi, grafik alanları satır satır düzenlenir ---------- */
const HTUR = { video: '🎥 Videonuz', klip: '🎞️ Çekim', foto: '📷 Fotoğraf', siralama: '🏆 Sıralama tablosu', halka: '⭕ Halka grafik', birim: '🔢 Simgeli sayaç', sutun: '📊 Sütun karşılaştırma', cizgi: '📈 Çizgi grafik', harita: '🗺️ Harita', sayi: '💥 Dev rakam', zaman: '🕒 Zaman çizgisi', kimlik: '🪪 Kişi / kurum kartı', alinti: '💬 Alıntı', liste: '📋 Liste', surec: '⚙️ Akış (nasıl çalışır)' };
const HBA = [['baslik', 'Başlık'], ['alt', 'Alt satır (kaynak · yıl)']], HGO = [['manset', 'Şerit yazısı'], ['yer', 'Yer'], ['tarih', 'Tarih']];
const HALAN = { video: HGO, klip: HGO, foto: HGO, siralama: HBA, halka: [...HBA, ['yuzde', 'Yüzde'], ['etiket', 'Halka yazısı']], birim: [...HBA, ['deger', 'Rakam'], ['birim', 'Birim'], ['oran', 'Doluluk (0–1)']], sutun: [...HBA, ['sonuc', 'Sonuç şeridi']], cizgi: [...HBA, ['birim', 'Birim']], harita: HBA, sayi: [['ust', 'Üst satır'], ['deger', 'Rakam'], ['birim', 'Birim'], ['alt', 'Açıklama']], zaman: HBA, kimlik: [['ad', 'Ad'], ['unvan', 'Unvan']], alinti: [['soz', 'Söz (aynen)'], ['kisi', 'Kim söyledi'], ['unvan', 'Unvan']], liste: HBA, surec: HBA };
const HSATIR = { siralama: ['satirlar', ['no', 'ad', 'deger', 'birim', '*vurgu'], 'Satırlar: sıra | ad | değer | birim | * (öne çıkan)'], sutun: ['cubuklar', ['ad', 'deger', 'birim', 'alt', '*vurgu'], 'Sütunlar: ad | değer | birim | alt yazı | * (öne çıkan)'], cizgi: ['noktalar', ['x', 'deger'], 'Noktalar: yıl | değer'], harita: ['noktalar', ['ad', 'enlem', 'boylam', 'alt'], 'Noktalar: ad | enlem | boylam | alt yazı'], zaman: ['olaylar', ['tarih', 'ad'], 'Olaylar: tarih | olay'], kimlik: ['bilgiler', ['ad', 'deger'], 'Bilgiler: başlık | değer'], liste: ['maddeler', ['metin'], 'Maddeler (satır satır)'], surec: ['adimlar', ['ad', 'alt', 'simge'], 'Adımlar: ad | açıklama | simge'] };
function haberView(ep, id) {
  const sc = ep.script && ep.script.haber ? ep.script : null, hb = ep.haber, working = ep.status === 'working', d = ep.channel.data || {}, D = ep.video && ep.video.denetim, dis = working ? 'disabled' : '';
  const steps = [['script', 'Haber planı'], ['review', 'Onay'], ['voice', 'Ses'], ['render', 'Video'], ['done', 'Hazır']], si = steps.findIndex(s => s[0] === ep.stage);
  const thumb = c => { const k = hb.clips.find(x => x.id === c); return k && k.thumb_url ? `<img src="${esc(k.thumb_url)}" alt="" style="width:100%;border-radius:8px;display:block;margin:6px 0">` : ''; };
  const row = (s, i) => { const T = HSATIR[s.tur], im = s.image || {}, url = (ep.images || [])[i];
    return `<div class="card hs" data-i="${i}" style="padding:12px;margin-bottom:8px"><div class="row" style="align-items:center;gap:8px"><b>${i + 1}. ${HTUR[s.tur] || s.tur}</b></div>
      <textarea data-h="say" rows="2" ${dis} ${hb.own ? 'readonly title="Kendi sesiniz kullanıldığı için konuşma metni değişmez"' : ''} style="margin-top:6px">${esc(s.say)}</textarea>
      ${s.tur === 'klip' ? thumb(s.klip) : s.tur === 'video' ? thumb(hb.ana) : ''}
      ${s.tur === 'foto' ? `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px">${url ? `<img src="${esc(url)}" alt="" style="width:96px;height:150px;object-fit:cover;border-radius:8px">` : ''}<div style="flex:1;min-width:190px"><label>Fotoğraf arama (İngilizce)</label><input data-h="img_q" value="${esc(im.q)}" ${dis}><label>Bulunamazsa çizilecek genel görsel (İngilizce, boş bırakılabilir)</label><input data-h="img_p" value="${esc(im.prompt_en)}" ${dis}>
        ${im.credit ? `<div class="small mute">📷 <a href="${esc(im.credit.page)}" target="_blank" rel="noopener">${esc(im.credit.author)}</a> · ${esc(im.credit.license)}</div>` : im.kind === 'cizim' ? '<div class="small mute">Yapay zekâ görseli; videoda "Temsilî görsel" yazar</div>' : url ? '' : '<div class="small mute">Fotoğraf video hazırlanırken aranır</div>'}${working ? '' : `<button class="small" data-reimg="${i}" style="margin-top:6px">🔁 Fotoğrafı yeniden bul</button>`}</div></div>` : ''}
      <div class="flds">${(HALAN[s.tur] || []).map(([k, n]) => `<div><label>${n}</label><input data-h="${k}" value="${esc(s[k] == null ? '' : s[k])}" ${dis}></div>`).join('')}
        ${s.tur === 'halka' ? `<div><label>Üst rakam</label><input data-h="s_deger" value="${esc((s.sayi && s.sayi.deger) || '')}" ${dis}></div><div><label>Üst rakamın birimi</label><input data-h="s_birim" value="${esc((s.sayi && s.sayi.birim) || '')}" ${dis}></div>` : ''}
        ${s.tur === 'birim' ? `<div><label>Simge</label><select data-h="simge" ${dis}>${hb.simge.map(x => `<option ${x === s.simge ? 'selected' : ''}>${x}</option>`).join('')}</select></div>` : ''}
        ${s.tur === 'harita' ? `<div style="grid-column:1/-1"><label>Boyanacak ülkeler (virgülle)</label><input data-h="ulkeler" value="${esc((s.ulkeler || []).join(', '))}" ${dis}></div>` : ''}
        ${T ? `<div style="grid-column:1/-1"><label>${T[2]}</label><textarea data-h="satir" rows="${Math.max(2, (s[T[0]] || []).length)}" ${dis}>${esc((s[T[0]] || []).map(r => T[1].map(k => k[0] === '*' ? (r[k.slice(1)] ? '*' : '') : r[k] == null ? '' : r[k]).join(' | ').replace(/[\s|]+$/, '')).join('\n'))}</textarea></div>` : ''}
        <div><label>Altyazıda renkli ifade (virgülle)</label><input data-h="vurgu" value="${esc((s.vurgu || []).join(', '))}" ${dis}></div></div></div>`; };
  app.innerHTML = `<a class="small mute" href="#/k/${ep.channel.id}/bolumler">← ${esc(ep.channel.name)}</a>
    <h1 style="margin:4px 0">${d.series && ep.day ? `<span class="day">${DAYW[d.lang] || 'GÜN'} ${ep.day}</span> ` : ''}📰 ${esc(ep.title || ep.topic || 'Haber')}</h1>
    <div class="row tight small mute" style="margin-bottom:10px">${steps.map((s, i) => `<span style="${i === si ? 'color:#fff;font-weight:700' : i < si ? 'color:#22c55e' : ''}">${i < si ? '✓ ' : ''}${s[1]}</span>`).join(' → ')}${sc && ep.est_sec ? ` · ≈ ${ep.est_sec} sn` : ''}</div>
    ${working ? canliKart(ep) : ''}
    ${ep.status === 'error' ? `<div class="card err" style="margin-bottom:12px">${esc(ep.error)} <button class="small" id="retry">Tekrar dene</button>${ep.opts && ep.opts.butce_tahmin ? ' <button class="small gold" id="butceok">Onayla ve devam et</button>' : ''}</div>` : ''}
    ${ep.video_url ? `<div class="card" style="margin-bottom:14px"><video src="${esc(ep.video_url)}" controls playsinline poster="${esc(ep.cover_url || '')}" style="width:100%;max-width:360px;border-radius:10px;display:block;background:#000"></video><div style="margin-top:10px"><a class="btn small gold" href="${esc(ep.video_url)}" download>⬇ Videoyu indir</a> ${ep.cover_url ? `<a class="btn small" href="${esc(ep.cover_url)}" download>⬇ Kapak</a>` : ''}</div></div>` : ''}
    ${D && !working ? `<div class="card" style="margin-bottom:14px"><h3 style="margin:0">🔍 Claude'un video kontrolü ${D.puan}/100</h3><p class="small" style="margin:8px 0">${esc(D.ozet)}</p>${D.sorunlar.length ? `<ul class="small" style="margin:0 0 0 18px;padding:0">${D.sorunlar.map(x => `<li><b>${x.sahne ? x.sahne + '. sahne' : 'Genel'}:</b> ${esc(x.sorun)}${x.oneri ? ` <span class="mute">→ ${esc(x.oneri)}</span>` : ''}</li>`).join('')}</ul>` : ''}</div>` : ''}
    ${sc ? `${sc.check && sc.check.length ? `<div class="warn" style="margin:10px 0"><b>Yayından önce kontrol edin:</b><ul style="margin:4px 0 0 18px;padding:0">${sc.check.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
      ${sc.sources && sc.sources.length ? `<details class="card small" style="margin:8px 0" open><summary>Kaynaklar (${sc.sources.length})</summary>${sc.sources.map(x => `<div style="margin-top:4px">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || x.url)}</a>` : esc(x.title)}</div>`).join('')}</details>` : ''}
      ${window.HookUI && ep.hook && !hb.own ? HookUI.card(ep.hook, { first: sc.scenes[0].say, where: 'İlk sahne', unit: 'sahne', canUse: !working, canBoost: !working }) : ''}
      <h2 style="margin-top:18px">Sahneler <span class="small mute">· ${sc.scenes.length}</span></h2>${sc.scenes.map(row).join('')}
      <label>YouTube başlığı</label><input id="title" value="${esc(sc.title)}" ${dis}><label>Kapak yazısı</label><input id="kapak" value="${esc(sc.kapak || '')}" ${dis}><label>Açıklama</label><textarea id="desc" rows="4" ${dis}>${esc(sc.description)}</textarea>
      ${(ep.credits || []).length ? `<label>Fotoğraf künyeleri (açıklamaya ekleyin)</label><div class="copy"><textarea rows="3" readonly>${esc(ep.credits.map(c => `${c.title} — ${c.author}, ${c.license}`).join('\n'))}</textarea><button class="small" data-copy="${esc(ep.credits.map(c => `${c.title} — ${c.author}, ${c.license} ${c.page}`).join('\n'))}">Kopyala</button></div>` : ''}
      <label>Müzik</label><select id="muzik" ${dis}>${[['gerilim', 'Ciddi, gerilimli'], ['teknoloji', 'Teknoloji'], ['umut', 'Umutlu'], ['durgun', 'Durgun, ağır']].map(([v, l]) => `<option value="${v}" ${sc.muzik === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${working ? '' : `<div class="card" style="margin:12px 0"><div class="row tight" style="flex-wrap:wrap;gap:8px"><button class="gold" id="produce">🎬 ${ep.video_url ? 'Videoyu yeniden oluştur' : hb.own ? 'Videoyu oluştur' : 'Seslendir ve videoyu oluştur'}</button><button id="save">Kaydet</button>${ep.voice && !hb.own ? '<button class="small" id="revoice">Yeniden seslendir</button>' : ''}</div>
        <label style="margin-top:12px">Claude'a düzelttir</label><textarea id="fb" rows="2" placeholder="Örn: 3. sahnedeki sıralama yerine harita olsun; ihracat oranını halka grafikle göster"></textarea><button class="small" id="rescript" style="margin-top:6px">Düzelt</button></div>`}` : ''}
    <details class="card" style="margin-top:14px"><summary class="small">Bölüm ayarları</summary><p class="small">Bölümü sil: çekimler, ses, fotoğraflar ve video kalıcı olarak silinir.</p><button class="danger small" id="del">Bölümü sil</button></details>`;
  const collect = () => ({ title: $('#title').value, kapak: $('#kapak').value, description: $('#desc').value, muzik: $('#muzik').value, scenes: [...document.querySelectorAll('.hs')].map(r => { const s = JSON.parse(JSON.stringify(sc.scenes[+r.dataset.i])), T = HSATIR[s.tur], L = v => v.split(',').map(x => x.trim()).filter(Boolean);
    r.querySelectorAll('[data-h]').forEach(el => { const k = el.dataset.h, v = el.value; if (k === 'say') { if (!hb.own) s.say = v; } else if (k === 'vurgu' || k === 'ulkeler') s[k] = L(v); else if (k === 'img_q' || k === 'img_p') { const q = k === 'img_q' ? 'q' : 'prompt_en'; if (((s.image || {})[q] || '') !== v) s.image = { ...(s.image || {}), [q]: v, ...(k === 'img_q' ? { path: null, credit: null, kind: null } : {}) }; } else if (k === 's_deger' || k === 's_birim') s.sayi = { ...(s.sayi || {}), [k.slice(2)]: v };
      else if (k === 'satir') { const old = s[T[0]] || []; s[T[0]] = v.split('\n').filter(x => x.trim()).map((l, i) => { const a = l.split('|').map(x => x.trim()), o = { an: (old[i] || {}).an }; T[1].forEach((f, j) => { if (f[0] === '*') o[f.slice(1)] = a[j] === '*'; else o[f] = a[j] || ''; }); return o; }); } else s[k] = v; }); return s; }) });
  const act = async (b, msg) => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: b }); if (msg) toast(msg); render(); } catch (e) { toast(e.message, true); } }, on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; }, kaydet = () => api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'save', script: collect() } });
  on('#retry', () => act({ action: 'retry' }, 'Tekrar deneniyor')); on('#butceok', () => act({ action: 'butceok' })); on('#revoice', () => act({ action: 'revoice' }));
  on('#save', () => act({ action: 'save', script: collect() }, 'Kaydedildi'));
  on('#produce', async () => { try { await kaydet(); await act({ action: 'produce' }, 'Video hazırlanıyor'); } catch (e) { toast(e.message, true); } });
  on('#rescript', () => $('#fb').value.trim() ? act({ action: 'rescript', feedback: $('#fb').value }, 'Claude haberi düzeltiyor') : toast('Ne değişsin, yazın', true));
  document.querySelectorAll('[data-reimg]').forEach(b => b.onclick = async () => { try { await kaydet(); await act({ action: 'images', scene: +b.dataset.reimg }, 'Fotoğraf aranıyor'); } catch (e) { toast(e.message, true); } });
  on('#del', async () => { if (!confirm('Bölüm kalıcı olarak silinsin mi?')) return; try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'delete' } }); location.hash = `#/k/${ep.channel.id}/bolumler`; } catch (e) { toast(e.message, true); } });
  document.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Kopyalandı')));
  if (window.HookUI && !hb.own) HookUI.bind(document, { onUse: x => act({ action: 'hook', i: x }, 'Açılış değişti'), onBoost: () => act({ action: 'guclendir' }, 'Claude açılışı güçlendiriyor') });
  if (working) pollTimer = setTimeout(render, 6000);
}
/* ---------- süren Claude görevi: aşama listesi, son iş, geçen süre, canlı kareler ---------- */
function canliKart(ep) {
  const c = ep.canli, dk = t => Math.max(0, Math.round((Date.now() - new Date(t)) / 60000)), sp = '<div class="spin" style="display:inline-block;width:16px;height:16px;vertical-align:middle"></div>';
  if (!c) return `<div class="card" style="margin-bottom:12px">${sp} <span class="small">${esc(ep.progress || ep.stage_name)}</span></div>`;
  const A = c.asamalar || [];
  return `<div class="card" style="margin-bottom:12px"><div class="row" style="align-items:center;gap:8px"><b>${sp} ${c.durum === 'queued' ? 'GitHub sırasında bekliyor' : 'Claude çalışıyor'}</b><span class="small mute">${dk(c.bas)} dk geçti</span></div>
    ${A.length ? `<ol style="list-style:none;margin:12px 0 0;padding:0">${A.map((a, i) => `<li style="padding:4px 0;${i === c.asama ? 'font-weight:700' : i < c.asama ? 'color:#22c55e' : 'opacity:.5'}">${i < c.asama ? '✓' : i === c.asama ? '▶' : '○'} ${esc(a)}</li>`).join('')}</ol>
    ${c.is ? `<p class="small" style="margin:10px 0 0">Şu an: ${esc(c.is)}${c.tur ? ` · ${c.tur}. kontrol` : ''}${c.at && dk(c.at) >= 2 ? ` <span class="mute">(${dk(c.at)} dk önce)</span>` : ''}</p>` : ''}` : `<p class="small" style="margin:10px 0 0">${esc(ep.progress || '')}</p>`}
    ${c.onizleme_url ? `<p class="small mute" style="margin:12px 0 6px">Son çizilen kareler (taslak; henüz düzeltiliyor olabilir)</p><img src="${esc(c.onizleme_url)}" alt="Claude'un son çizdiği kareler" style="width:100%;border-radius:10px;display:block">` : ''}
    <p class="help" style="margin:10px 0 0">Sayfayı kapatabilirsiniz; iş arka planda sürer.</p></div>`;
}
/* ---------- teknik atölye ---------- */
function teknikView(ep, id) {
  const sc = ep.script && ep.script.scenes ? ep.script : null, working = ep.status === 'working', d = ep.channel.data || {}, D = ep.video && ep.video.denetim, dis = working ? 'disabled' : '', Y = !!ep.yapi, K = Object.entries((sc && sc.kat) || {});
  const steps = [['script', 'Plan ve 3D çizim'], ['review', 'Onay'], ['voice', 'Ses'], ['render', 'Video'], ['done', 'Hazır']], si = steps.findIndex(s => s[0] === ep.stage);
  app.innerHTML = `<a class="small mute" href="#/k/${ep.channel.id}/bolumler">← ${esc(ep.channel.name)}</a>
    <h1 style="margin:4px 0">${d.series && ep.day ? `<span class="day">${DAYW[d.lang] || 'GÜN'} ${ep.day}</span> ` : ''}${Y ? '🏗️' : '🔩'} ${esc(ep.title || ep.topic)}</h1>
    <div class="row tight small mute" style="margin-bottom:10px">${steps.map((s, i) => `<span style="${i === si ? 'color:#fff;font-weight:700' : i < si ? 'color:#22c55e' : ''}">${i < si ? '✓ ' : ''}${s[1]}</span>`).join(' → ')}${sc && ep.est_sec ? ` · ≈ ${ep.est_sec} sn` : ''}</div>
    ${working ? canliKart(ep) : ''}
    ${ep.status === 'error' ? `<div class="card err" style="margin-bottom:12px">${esc(ep.error)} <button class="small" id="retry">Tekrar dene</button>${ep.opts && ep.opts.butce_tahmin ? ' <button class="small gold" id="butceok">Onayla ve devam et</button>' : ''}</div>` : ''}
    ${ep.video_url ? `<div class="card" style="margin-bottom:14px"><video src="${esc(ep.video_url)}" controls playsinline poster="${esc(ep.cover_url || '')}" style="width:100%;max-width:360px;border-radius:10px;display:block;background:#000"></video><div style="margin-top:10px"><a class="btn small gold" href="${esc(ep.video_url)}" download>⬇ Videoyu indir</a> ${ep.cover_url ? `<a class="btn small" href="${esc(ep.cover_url)}" download>⬇ Kapak</a>` : ''}</div></div>` : ''}
    ${D && !working ? `<div class="card" style="margin-bottom:14px"><h3 style="margin:0">🔍 Claude'un video kontrolü ${D.puan}/100</h3><p class="small" style="margin:8px 0">${esc(D.ozet)}</p>${D.sorunlar.length ? `<ul class="small" style="margin:0 0 0 18px;padding:0">${D.sorunlar.map(x => `<li><b>${x.sahne ? x.sahne + '. plan' : 'Genel'}:</b> ${esc(x.sorun)}${x.oneri ? ` <span class="mute">→ ${esc(x.oneri)}</span>` : ''}</li>`).join('')}</ul><button class="gold small" id="qcfix" style="margin-top:10px">Bu önerilerle düzelt</button>` : ''}</div>` : ''}
    ${sc ? `${sc.check && sc.check.length ? `<div class="warn" style="margin:10px 0"><b>Yayından önce kontrol edin:</b><ul style="margin:4px 0 0 18px;padding:0">${sc.check.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>` : ''}
      ${K.length ? `<div class="card small" style="margin:8px 0"><b>Bilgisayar hesabı</b> <span class="mute">(en yüksek gerilme, düz yerdekinin kaç katı)</span>${K.map(([k, v]) => `<div>${esc(k)}: <b>${(+v).toFixed(1).replace('.', ',')} kat</b></div>`).join('')}</div>` : ''}
      ${sc.sources && sc.sources.length ? `<details class="card small" style="margin:8px 0" open><summary>Kaynaklar (${sc.sources.length})</summary>${sc.sources.map(x => `<div style="margin-top:4px">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || x.url)}</a>` : esc(x.title)}</div>`).join('')}</details>` : ''}
      ${ep.onizleme_url ? `<h2 style="margin-top:14px">Planlardan kareler</h2><img src="${esc(ep.onizleme_url)}" alt="Videonun planlarından kareler" style="width:100%;border-radius:10px;display:block">` : ''}
      <h2 style="margin-top:18px">Planlar <span class="small mute">· ${sc.scenes.length}</span></h2>${sc.scenes.map((s, i) => `<div class="card ts" style="padding:12px;margin-bottom:8px"><b class="small">${i + 1}. plan</b>${Y && s.ad ? `<span class="small mute"> · ${esc(s.ad)}</span>` : ''}<label>Söylenen</label><textarea data-t="say" rows="2" ${dis}>${esc(s.say)}</textarea>${Y ? '' : `<label>Ekrandaki başlık <span class="small mute">(iki satır; *yıldız içi* renkli${/\{/.test(s.ust || '') ? '; {…kat} yerine hesaplanan rakam gelir' : ''})</span></label><textarea data-t="ust" rows="2" ${dis}>${esc(s.ust || '')}</textarea>`}</div>`).join('')}
      <label>YouTube başlığı</label><input id="title" value="${esc(sc.title)}" ${dis}><label>Kapak yazısı</label><textarea id="kapak" rows="2" ${dis}>${esc(sc.kapak || '')}</textarea><label>Açıklama</label><textarea id="desc" rows="4" ${dis}>${esc(sc.description)}</textarea>
      <label>Müzik</label><select id="muzik" ${dis}>${[['gerilim', 'Ciddi, gerilimli'], ['teknoloji', 'Teknoloji'], ['umut', 'Umutlu']].map(([v, l]) => `<option value="${v}" ${sc.muzik === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${working ? '' : `<div class="card" style="margin:12px 0"><div class="row tight" style="flex-wrap:wrap;gap:8px"><button class="gold" id="produce">🎬 ${ep.video_url ? 'Videoyu yeniden oluştur' : 'Seslendir ve videoyu oluştur'}</button><button id="save">Kaydet</button>${ep.voice ? '<button class="small" id="revoice">Yeniden seslendir</button>' : ''}</div>
        <label style="margin-top:12px">Claude'a düzelttir</label><textarea id="fb" rows="3" placeholder="Örn: 4. planda rulman kesit görünsün; tork değerini de söyle"></textarea><div class="row tight" style="margin-top:6px;gap:8px"><button class="small" id="rescript">Düzelt</button><button class="small" id="bastan">Baştan hazırla</button></div></div>`}` : ''}
    <details class="card" style="margin-top:14px"><summary class="small">Bölüm ayarları</summary><p class="small">Bölümü sil: planlar, ses ve video kalıcı olarak silinir.</p><button class="danger small" id="del">Bölümü sil</button></details>`;
  const topla = () => ({ title: $('#title').value, kapak: $('#kapak').value, description: $('#desc').value, muzik: $('#muzik').value, scenes: [...document.querySelectorAll('.ts')].map(r => ({ say: r.querySelector('[data-t=say]').value, ...(Y ? {} : { ust: r.querySelector('[data-t=ust]').value }) })) });
  const act = async (b, msg) => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: b }); if (msg) toast(msg); render(); } catch (e) { toast(e.message, true); } }, on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; };
  on('#retry', () => act({ action: 'retry' }, 'Tekrar deneniyor')); on('#butceok', () => act({ action: 'butceok' })); on('#revoice', () => act({ action: 'revoice' })); on('#save', () => act({ action: 'save', script: topla() }, 'Kaydedildi'));
  on('#produce', async () => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'save', script: topla() } }); await act({ action: 'produce' }, 'Video hazırlanıyor'); } catch (e) { toast(e.message, true); } });
  on('#rescript', () => $('#fb').value.trim() ? act({ action: 'rescript', feedback: $('#fb').value }, 'Claude videoyu düzeltiyor') : toast('Ne değişsin, yazın', true));
  on('#qcfix', () => act({ action: 'rescript', feedback: 'Bitmiş videonun kare kontrolünde bulunan sorunları düzelt:\n' + D.sorunlar.map(x => `- ${x.sahne ? x.sahne + '. plan' : 'Genel'}: ${x.sorun}${x.oneri ? ' → ' + x.oneri : ''}`).join('\n') }, 'Claude videoyu düzeltiyor'));
  on('#bastan', () => { if (confirm('Video sıfırdan yeniden hazırlansın mı? Şu anki planların yerine yenisi gelir.')) act({ action: Y ? 'yapibastan' : 'teknikbastan' }, 'Claude videoyu baştan hazırlıyor'); });
  on('#del', async () => { if (!confirm('Bölüm kalıcı olarak silinsin mi?')) return; try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'delete' } }); location.hash = `#/k/${ep.channel.id}/bolumler`; } catch (e) { toast(e.message, true); } });
  if (working) pollTimer = setTimeout(render, 6000);
}
/* ---------- sinematik kısa film ---------- */
async function filmView(ep, id) {
  const sc = ep.script && ep.script.film ? ep.script : null, working = ep.status === 'working', d = ep.channel.data || {}, D = ep.video && ep.video.denetim;
  const steps = [['script', 'Film yapımı'], ['review', 'Onay'], ['render', 'Video'], ['done', 'Hazır']], si = steps.findIndex(s => s[0] === ep.stage), tm = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  app.innerHTML = `<a class="small mute" href="#/k/${ep.channel.id}/bolumler">← ${esc(ep.channel.name)}</a>
    <h1 style="margin:4px 0">${d.series && ep.day ? `<span class="day">${DAYW[d.lang] || 'GÜN'} ${ep.day}</span> ` : ''}${esc(ep.title || ep.topic)}</h1>
    <div class="row tight small mute" style="margin-bottom:10px">${steps.map((s, i) => `<span style="${i === si ? 'color:#fff;font-weight:700' : i < si ? 'color:#22c55e' : ''}">${i < si ? '✓ ' : ''}${s[1]}</span>`).join(' → ')}${sc ? ` · ${Math.round(sc.film.sec)} sn` : ''}</div>
    ${working ? canliKart(ep) : ''}
    ${ep.status === 'error' ? `<div class="card err" style="margin-bottom:12px">${esc(ep.error)} <button class="small" id="retry">Tekrar dene</button></div>` : ''}
    ${ep.video_url ? `<div class="card" style="margin-bottom:14px"><video src="${esc(ep.video_url)}" controls playsinline poster="${esc(ep.cover_url || '')}" style="width:100%;max-width:${sc && sc.film.dikey ? 360 : 900}px;border-radius:10px;display:block;background:#000"></video>
      <div style="margin-top:10px"><a class="btn small gold" href="${esc(ep.video_url)}" download>⬇ Videoyu indir</a> ${ep.cover_url ? `<a class="btn small" href="${esc(ep.cover_url)}" download>⬇ Kapak</a>` : ''}</div></div>` : ''}
    ${D && !working ? `<div class="card" style="margin-bottom:14px"><div class="row" style="align-items:center"><h3 style="margin:0">🔍 Claude'un video kontrolü ${D.puan}/100</h3><button class="small" id="qc">Yeniden kontrol et</button></div><p class="small" style="margin:8px 0">${esc(D.ozet)}</p>${D.sorunlar.length ? `<ul class="small" style="margin:0 0 0 18px;padding:0">${D.sorunlar.map(x => `<li><b>${x.sahne ? x.sahne + '. plan' : 'Genel'}:</b> ${esc(x.sorun)}${x.oneri ? ` <span class="mute">→ ${esc(x.oneri)}</span>` : ''}</li>`).join('')}</ul><button class="gold small" id="qcfix" style="margin-top:10px">🎬 Bu önerilerle filmi düzelt</button>` : '<p class="small" style="color:#22c55e">Sorun bulunmadı.</p>'}</div>` : ''}
    ${sc ? `<p>${esc(sc.ozet || '')}</p>${ep.onizleme_url ? `<h2 style="margin-top:14px">Planlardan kareler</h2><img src="${esc(ep.onizleme_url)}" alt="Filmin planlarından kareler" style="width:100%;border-radius:10px;display:block">` : ''}
      <ol class="small" style="margin:10px 0 14px 20px;padding:0">${sc.scenes.map(s => `<li>${tm(s.t0)} · ${esc(s.ne)}</li>`).join('')}</ol>
      <label>YouTube başlığı</label><input id="title" value="${esc(sc.title)}" ${working ? 'disabled' : ''}><label>Açıklama</label><textarea id="desc" rows="4" ${working ? 'disabled' : ''}>${esc(sc.description)}</textarea>
      ${(sc.tags || []).length ? `<label>Etiketler</label><div class="copy"><input value="${esc(sc.tags.join(', '))}" readonly><button class="small" data-copy="${esc(sc.tags.join(', '))}">Kopyala</button></div>` : ''}
      ${working ? '' : `<div class="card" style="margin:12px 0"><div class="row tight" style="flex-wrap:wrap;gap:8px"><button class="gold" id="produce">🎬 ${ep.video_url ? 'Videoyu yeniden oluştur' : 'Beğendim, videoyu oluştur'}</button><button id="save">Başlık ve açıklamayı kaydet</button></div>
        <label style="margin-top:12px">Filmi düzelttir</label><textarea id="fb" rows="3" placeholder="Örn: Koşu daha hızlı görünsün; 5. planda aslan kadrajdan taşıyor; son daha duygusal olsun"></textarea><div class="row tight" style="margin-top:6px;gap:8px"><button class="small" id="rescript">Düzelt</button><button class="small" id="bastan">Filmi baştan yap</button></div></div>`}` : ''}
    <details class="card" style="margin-top:14px"><summary class="small">Bölüm ayarları</summary><p class="small">Bölümü sil: film, kareler ve video kalıcı olarak silinir.</p><button class="danger small" id="del">Bölümü sil</button></details>`;
  const act = async (b, msg) => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: b }); if (msg) toast(msg); render(); } catch (e) { toast(e.message, true); } }, on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; };
  on('#retry', () => act({ action: 'retry' }, 'Tekrar deneniyor')); on('#produce', () => act({ action: 'produce' }, 'Video çiziliyor')); on('#qc', () => act({ action: 'qc' }, 'Claude videoyu kontrol ediyor'));
  on('#save', () => act({ action: 'save', script: { title: $('#title').value, description: $('#desc').value } }, 'Kaydedildi'));
  on('#rescript', () => $('#fb').value.trim() ? act({ action: 'rescript', feedback: $('#fb').value }, 'Claude filmi düzeltiyor') : toast('Ne değişsin, yazın', true));
  on('#qcfix', () => act({ action: 'rescript', feedback: 'Bitmiş videonun kare kontrolünde bulunan sorunları düzelt:\n' + D.sorunlar.map(x => `- ${x.sahne ? x.sahne + '. plan' : 'Genel'}: ${x.sorun}${x.oneri ? ' → ' + x.oneri : ''}`).join('\n') }, 'Claude filmi düzeltiyor'));
  on('#bastan', () => { if (confirm('Film sıfırdan yeniden yapılsın mı? Şu anki planların yerine yenisi gelir.')) act({ action: 'filmbastan' }, 'Claude filmi baştan yapıyor'); });
  on('#del', async () => { if (!confirm('Bölüm kalıcı olarak silinsin mi?')) return; try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'delete' } }); location.hash = `#/k/${ep.channel.id}/bolumler`; } catch (e) { toast(e.message, true); } });
  document.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Kopyalandı')));
  if (working) pollTimer = setTimeout(render, 6000);
}
let MASAL_MOD = null;
const masalMod = () => MASAL_MOD || (MASAL_MOD = import('/masal/masal.mjs'));
const svgImg = (svg, st) => `<img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}" style="${st}">`;
async function masalView(ep, id) {
  const sc = ep.script, working = ep.status === 'working', M = sc && sc.masal, d = ep.channel.data || {};
  const steps = [['script', 'Hikâye + çizim'], ['review', 'Onay'], ['voice', 'Ses'], ['render', 'Video'], ['done', 'Hazır']];
  const si = steps.findIndex(s => s[0] === ep.stage);
  const kname = k => ((sc.karakterler || []).find(x => x.id === k) || { ad: k }).ad;
  const mname = k => ((sc.mekanlar || []).find(x => x.id === k) || { ad: k }).ad || '';
  app.innerHTML = `<a class="small mute" href="#/k/${ep.channel.id}/bolumler">← ${esc(ep.channel.name)}</a>
    <h1 style="margin:4px 0">${d.series && ep.day ? `<span class="day">${DAYW[d.lang] || 'GÜN'} ${ep.day}</span> ` : ''}${esc(ep.title || ep.topic)}</h1>
    <div class="row tight small mute" style="margin-bottom:10px">${steps.map((s, i) => `<span style="${i === si ? 'color:#fff;font-weight:700' : i < si ? 'color:#22c55e' : ''}">${i < si ? '✓ ' : ''}${s[1]}</span>`).join(' → ')}${ep.est_sec ? ` · ≈ ${ep.est_sec} sn` : ''}</div>
    ${working ? canliKart(ep) : ''}
    ${ep.status === 'error' ? `<div class="card err" style="margin-bottom:12px">${esc(ep.error)} <button class="small" id="retry">Tekrar dene</button></div>` : ''}
    ${ep.video_url ? `<div class="card vid9" style="margin-bottom:14px;display:flex;gap:16px;flex-wrap:wrap"><video src="${esc(ep.video_url)}" controls playsinline poster="${esc(ep.cover_url || '')}"></video>
      <div style="flex:1;min-width:240px"><a class="btn small gold" href="${esc(ep.video_url)}" download>⬇ Videoyu indir</a> ${ep.cover_url ? `<a class="btn small" href="${esc(ep.cover_url)}" download>⬇ Kapak</a>` : ''}
        ${sc ? `<label>YouTube başlığı</label><div class="copy"><input value="${esc(sc.title)}" readonly><button class="small" data-copy="${esc(sc.title)}">Kopyala</button></div>
        <label>Açıklama</label><div class="copy"><textarea rows="4" readonly>${esc(sc.description)}</textarea><button class="small" data-copy="${esc(sc.description)}">Kopyala</button></div>
        ${(sc.tags || []).length ? `<label>Etiketler</label><div class="copy"><input value="${esc(sc.tags.join(', '))}" readonly><button class="small" data-copy="${esc(sc.tags.join(', '))}">Kopyala</button></div>` : ''}
        ${sc.pinned ? `<label>Sabit yorum</label><div class="copy"><input value="${esc(sc.pinned)}" readonly><button class="small" data-copy="${esc(sc.pinned)}">Kopyala</button></div>` : ''}` : ''}</div></div>` : ''}
    ${ep.video && ep.video.denetim ? (() => { const D = ep.video.denetim; return `<div class="card" style="margin-bottom:14px"><div class="row" style="align-items:center"><h3 style="margin:0">🔍 Claude'un video kontrolü <span style="background:${D.puan >= 80 ? '#16a34a' : D.puan >= 60 ? '#d39b22' : '#dc2626'};color:#fff;border-radius:8px;padding:2px 10px;font-size:14px">${D.puan}/100</span></h3>${working ? '' : '<button class="small" id="qc">Yeniden kontrol et</button>'}</div>
      <p class="small" style="margin:8px 0">${esc(D.ozet)}</p>${D.sorunlar.length ? `<ul class="small" style="margin:0 0 0 18px;padding:0">${D.sorunlar.map(x => `<li><b>${x.sahne ? x.sahne + '. sahne' : 'Genel'}:</b> ${esc(x.sorun)}${x.oneri ? ` <span class="mute">→ ${esc(x.oneri)}</span>` : ''}</li>`).join('')}</ul>${working ? '' : '<button class="gold small" id="qcfix" style="margin-top:10px">🎨 Bu önerilerle tasarımı düzelt</button>'}` : '<p class="small" style="color:#22c55e">Sorun bulunmadı.</p>'}
      ${ep.kontrol_url ? `<details style="margin-top:8px"><summary class="small">Kontrol edilen kareler</summary><img src="${esc(ep.kontrol_url)}" style="width:100%;margin-top:6px;border-radius:8px"></details>` : ''}</div>`; })() : ep.video_url && ep.kontrol_url && !working ? '<div class="card" style="margin-bottom:14px"><button class="small" id="qc">🔍 Claude videoyu kontrol etsin</button></div>' : ''}
    ${sc ? `${window.HookUI ? HookUI.card(ep.hook, { first: sc.scenes[0] && sc.scenes[0].say, where: 'İlk sahne', unit: 'sahne', canUse: !working, canBoost: !working }) : ''}
      <label>Video başlığı</label><input id="title" value="${esc(sc.title)}" ${working ? 'disabled' : ''}>
      ${M ? `<h2 style="margin-top:18px">Karakterler <span class="small mute">· Claude çizdi; her sahnede aynı çizim kullanılır</span></h2><div id="mk_chars" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px"></div>
        <h2 style="margin-top:18px">Mekânlar</h2><div id="mk_places" style="display:flex;gap:10px;overflow-x:auto"></div>` : (working ? '' : '<div class="warn" style="margin-top:12px">Çizim tasarımı henüz yok. Aşağıdan "Tasarımı baştan yap"a basın.</div>')}
      <h2 style="margin-top:18px">Sahneler <span class="small mute">· ${sc.scenes.length} sahne${M ? ' · taslak kareler' : ''}</span></h2>
      <div id="scenes">${sc.scenes.map((s, i) => `<div class="card" data-i="${i}" style="display:flex;gap:12px;margin-bottom:8px;align-items:flex-start"><div data-sb="${i}" style="width:120px;flex:none;aspect-ratio:9/16;background:#222;border-radius:8px;overflow:hidden"></div>
        <div style="flex:1"><div class="small mute">${i + 1}. sahne · ${esc(mname(s.mekan))}${(s.kimler || []).length ? ' · ' + s.kimler.map(kname).map(esc).join(', ') : ''}${s.konusan ? ' · 🗣 ' + esc(kname(s.konusan)) : ''}</div>
        <textarea data-f="say" rows="2" ${working ? 'disabled' : ''}>${esc(s.say)}</textarea>
        <div class="row tight" style="gap:6px;align-items:center;margin-top:4px"><span class="small" title="Ses efekti (İngilizce tarif; boş = yok)">🔊</span><input data-f="efekt" value="${esc(s.efekt || '')}" placeholder="ses efekti yok (örn. lion roar)" style="flex:1;padding:4px 8px;font-size:13px" ${working ? 'disabled' : ''}></div><div class="small mute">${esc(s.ne || '')}${(s.vurgu_kelime || []).length ? ' · <span style="color:#ffd23c">' + s.vurgu_kelime.map(esc).join(', ') + '</span>' : ''}</div></div></div>`).join('')}</div>
      ${working ? '' : `<div class="card" style="margin:12px 0"><div class="row tight" style="flex-wrap:wrap;gap:8px"><button id="save">Değişiklikleri kaydet</button>${M ? `<button class="gold" id="produce">🎬 ${ep.voice ? 'Videoyu çiz' : 'Seslendir ve videoyu oluştur'}</button>` : ''}${ep.voice ? '<button class="small" id="revoice">🔊 Yeniden seslendir</button>' : ''}</div>
        <p class="help" style="margin:6px 0 0">Seslendirme ve fon müziği ElevenLabs'te (≈ ${sc.scenes.reduce((a, s) => a + s.say.length, 0).toLocaleString('tr')} karakter${d.music !== false ? ' + müzik' : ''}), video GitHub Actions'ta ücretsiz çizilir (1 dakikalık video ≈ 3–6 dk).</p>
        <label style="margin-top:12px">Çizimi düzelttir <span class="small mute">(hikâye aynı kalır)</span></label><textarea id="dfb" rows="2" placeholder="Örn: Aslan daha iri ve yeleli olsun; 5. sahnede kafesler ekrana sığmıyor; sirk daha karanlık olsun"></textarea><div class="row tight" style="margin-top:6px;gap:8px"><button class="small" id="redesign">🎨 Tasarımı düzelt</button><button class="small" id="redesign0">Tasarımı baştan yap</button></div>
        <label style="margin-top:12px">Hikâyeyi düzelttir <span class="small mute">(sonra çizim de güncellenir)</span></label><textarea id="fb" rows="2" placeholder="Örn: Sondaki ders daha kısa olsun; bir tilki karakteri ekle"></textarea><button class="small" id="rescript" style="margin-top:6px">Düzeltmeyle yeniden yaz</button></div>`}` : ''}
    <details class="card" style="margin-top:14px"><summary class="small">Bölüm ayarları</summary><label>Gün numarası</label><input id="dayn" type="number" min="1" value="${ep.day || 1}" style="width:120px"> <button class="small" id="dayb">Kaydet</button>
      <p class="small" style="margin-top:12px">Bölümü sil: senaryo, çizim, ses ve video dosyaları kalıcı olarak silinir.</p><button class="danger small" id="del">Bölümü sil</button></details>`;
  const act = async (b, msg) => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: b }); if (msg) toast(msg); render(); } catch (e) { toast(e.message, true); } };
  const on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; };
  const script = () => ({ title: $('#title').value, scenes: [...document.querySelectorAll('#scenes [data-i]')].map(r => ({ ...sc.scenes[+r.dataset.i], say: r.querySelector('[data-f=say]').value, efekt: r.querySelector('[data-f=efekt]').value })) });
  on('#save', () => act({ action: 'save', script: script() }, 'Kaydedildi'));
  on('#produce', async () => { try { await api(`/episodes/${id}/action`, { method: 'POST', body: { action: 'save', script: script() } }); await act({ action: 'produce' }); } catch (e) { toast(e.message, true); } });
  on('#revoice', () => act({ action: 'revoice' }));
  on('#redesign', () => { if (!$('#dfb').value.trim()) return toast('Ne değişsin, yazın', true); act({ action: 'redesign', feedback: $('#dfb').value }, 'Claude çizimi düzeltiyor (10–40 dk)'); });
  on('#qc', () => act({ action: 'qc' }, 'Claude kareleri kontrol ediyor'));
  on('#qcfix', () => { const D = ep.video.denetim; act({ action: 'redesign', feedback: 'Video kontrolünde bulunan sorunları düzelt:\n' + D.sorunlar.map(x => `- ${x.sahne ? x.sahne + '. sahne' : 'Genel'}: ${x.sorun}${x.oneri ? ' → ' + x.oneri : ''}`).join('\n') }, 'Claude tasarımı düzeltiyor (10–40 dk); sonra "Videoyu çiz"'); });
  on('#redesign0', () => confirm('Karakterler, mekânlar ve sahne planı baştan çizilsin mi? (10–40 dk)') && act({ action: 'redesign' }, 'Claude baştan çiziyor'));
  on('#rescript', () => act({ action: 'rescript', feedback: $('#fb').value }));
  on('#retry', () => act({ action: 'retry' }));
  on('#dayb', () => act({ action: 'day', day: +$('#dayn').value }, 'Gün numarası kaydedildi'));
  on('#del', async () => { if (!confirm('Bu bölüm, sesi ve videosuyla kalıcı olarak silinsin mi? Geri alınamaz.')) return; await act({ action: 'delete' }); location.hash = `#/k/${ep.channel.id}/bolumler`; });
  document.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Kopyalandı')));
  if (window.HookUI) HookUI.bind(document, { onUse: k => act({ action: 'hook', i: k }, 'Açılış değişti'), onBoost: () => act({ action: 'guclendir' }, 'Claude açılışı güçlendiriyor') });
  if (working) pollTimer = setTimeout(render, 6000);
  if (M) {   // çizimler tarayıcıda, videodakiyle aynı motorla
    try {
      const X = await masalMod();
      const KS = sc.karakterler || [], lib = (d.masal_kutuphane || []).map(x => x.id);
      $('#mk_chars').innerHTML = M.karakterler.map(c => { const k = KS.find(x => x.id === c.id) || {}; return `<div class="card" style="padding:6px"><div style="background:#fff;border-radius:8px">${svgImg(X.sheetSVG(X.prepChar(c)), 'width:100%;display:block')}</div>
        <div class="row tight" style="justify-content:space-between;align-items:center;margin-top:6px"><b class="small">${esc(c.ad || k.ad || c.id)}</b>${lib.includes(c.id) ? '<span class="small" style="color:#22c55e">✓ Kanalda kayıtlı</span>' : working ? '' : `<button class="small" data-savechar="${esc(c.id)}">⭐ Kanala kaydet</button>`}</div>
        <label class="small" style="margin-top:4px">Sesi <span class="mute">(tırnak içindeki sözleri)</span></label><select data-cvoice="${esc(c.id)}" ${working ? 'disabled' : ''} style="font-size:13px"><option value="">Anlatıcı okusun</option>${k.ses ? `<option value="${esc(k.ses)}" selected>${esc(k.ses)}</option>` : ''}</select></div>`; }).join('');
      document.querySelectorAll('[data-savechar]').forEach(b => b.onclick = () => act({ action: 'savechar', id: b.dataset.savechar }, 'Karakter kanala kaydedildi; sonraki bölümlerde aynı çizimle gelir'));
      fetch('/api/voices').then(r => r.json()).then(j => { const vs = j.voices || []; document.querySelectorAll('[data-cvoice]').forEach(sel => { const cur = sel.value; sel.innerHTML = '<option value="">Anlatıcı okusun</option>' + vs.map(v => `<option value="${esc(v.voice_id)}" ${v.voice_id === cur ? 'selected' : ''}>${esc(v.name)}${v.labels ? ' · ' + esc([].concat(v.labels).filter(Boolean).join(', ')) : ''}</option>`).join('') + (cur && !vs.some(v => v.voice_id === cur) ? `<option value="${esc(cur)}" selected>${esc(cur)}</option>` : '');
        sel.onchange = () => act({ action: 'charvoice', id: sel.dataset.cvoice, voice_id: sel.value }, sel.value ? 'Karakter sesi seçildi (yeniden seslendirilecek)' : 'Bu karakteri anlatıcı okuyacak'); }); }).catch(() => {});
      $('#mk_places').innerHTML = M.mekanlar.map(p => { const W = Math.max(1080, +p.genislik || 1600); return `<div style="flex:none;text-align:center">${svgImg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 1920" width="${W}" height="1920"><rect width="100%" height="100%" fill="#333"/>${(p.katmanlar || []).slice().sort((a, b) => a.derinlik - b.derinlik).map(k => X.sanitize(k.svg)).join('')}</svg>`, 'height:260px;border-radius:8px')}<div class="small mute">${esc(p.ad || p.id)}</div></div>`; }).join('');
      const DUR = 4, m = { sec: M.sahneler.length * DUR, ow: 1080, oh: 1920, masal: { ...M, gorunum: d.masal_gorunum === 'cizgi' ? 'cizgi' : 'sinematik', yonetmen: d.yonetmen !== false, sahneler: M.sahneler.map((s, i) => ({ ...s, t0: i * DUR })), kelimeler: [] } };
      const P = X.masalPrepare(m);
      document.querySelectorAll('[data-sb]').forEach(el => { const i = +el.dataset.sb; if (i < M.sahneler.length) el.innerHTML = svgImg(X.masalFrame(m, P, i * DUR + 1.6), 'width:100%;height:100%;display:block'); });
    } catch (e) { console.error(e); toast('Çizim önizlemesi açılamadı: ' + e.message, true); }
  }
}

/* ---------- bağlantılar (anahtarlar) ---------- */
async function keysView() {
  const k = await api('/keys');
  app.innerHTML = `<h1>Bağlantılar</h1>
    <div class="warn" style="margin-bottom:14px">Anahtarları sohbete yapıştırmayın; yalnızca aşağıdaki kutulara girin. Kayıtlı anahtarlar sunucuda saklanır ve bu sayfada yalnızca son 4 hanesi görünür.</div>
    <div class="card" style="margin-bottom:14px"><h3 style="margin-top:0">1) YouTube Data API anahtarı <span class="small mute">(abone, izlenme, video listesi — herkese açık sayılar)</span></h3>
      <p class="small">${k.api ? `Kayıtlı: <b>${esc(k.api)}</b>` : 'Henüz girilmedi.'}</p>
      <ol class="small"><li><a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">Google Cloud Console</a>'da bir proje seçin ya da oluşturun ve <b>YouTube Data API v3</b>'ü etkinleştirin.</li><li>APIs &amp; Services → Credentials → <b>Create credentials → API key</b>. Anahtarı yalnızca YouTube Data API v3 ile sınırlayın.</li><li>Anahtarı aşağıya yapıştırın.</li></ol>
      <input id="k_api" type="password" autocomplete="off" placeholder="AIza…"><div class="row tight" style="margin-top:8px"><button class="gold small" id="k_apib">Kaydet</button>${k.api ? '<button class="small" id="k_apic">Anahtarı sil</button>' : ''}</div></div>
    <div class="card"><h3 style="margin-top:0">2) Google hesabı bağlantısı <span class="small mute">(isteğe bağlı: izlenme süresi, net abone, tahmini gelir)</span></h3>
      <p class="small">${k.client_id ? `İstemci: <b>${esc(k.client_id)}</b> · gizli: <b>${esc(k.secret)}</b> · bağlı kanal: ${k.linked}` : 'Henüz girilmedi.'}</p>
      <ol class="small"><li>Aynı projede <b>YouTube Analytics API</b>'yi de etkinleştirin.</li><li>OAuth consent screen: "External", uygulama adı girin; <b>Test users</b>'a kendi Google hesabınızı ekleyin.</li>
        <li>Credentials → Create credentials → <b>OAuth client ID</b> → "Web application". <b>Authorized redirect URI</b> olarak tam olarak şunu ekleyin:<br><code style="user-select:all">${esc(k.redirect)}</code></li>
        <li>Oluşan istemci kimliği ve gizli anahtarı aşağıya girin, sonra kanal sayfasında <b>İstatistik → Google hesabıyla bağla</b>'ya basın.</li></ol>
      <input id="k_cid" autocomplete="off" placeholder="….apps.googleusercontent.com"><input id="k_sec" type="password" autocomplete="off" placeholder="İstemci gizli anahtarı" style="margin-top:8px">
      <div class="row tight" style="margin-top:8px"><button class="gold small" id="k_ob">Kaydet</button>${k.client_id ? '<button class="small" id="k_oc">İstemciyi ve bağlantıları sil</button>' : ''}</div>
      <p class="help">Bağlantı yalnızca okuma izni ister (kanal verileri ve raporlar); video yüklemez, değiştirmez. Gelir yalnızca para kazanma açık kanallarda görünür.</p></div>`;
  const save = async (b, m) => { try { await api('/keys', { method: 'POST', body: b }); toast(m); render(); } catch (e) { toast(e.message, true); } };
  const on = (s, fn) => { const el = $(s); if (el) el.onclick = fn; };
  on('#k_apib', () => save({ api_key: $('#k_api').value }, 'API anahtarı kaydedildi'));
  on('#k_apic', () => confirm('API anahtarı silinsin mi?') && save({ clear: 'api' }, 'Silindi'));
  on('#k_ob', () => save({ client_id: $('#k_cid').value, client_secret: $('#k_sec').value }, 'Google istemcisi kaydedildi'));
  on('#k_oc', () => confirm('Google istemcisi ve tüm kanal bağlantıları silinsin mi?') && save({ clear: 'oauth' }, 'Silindi'));
}
render();
