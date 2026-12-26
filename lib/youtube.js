// YouTube Stüdyosu: kanal ve niş planlama, günlük seri bölümleri ("GÜN N"), hareketli yazı + konuşan avatar dikey video,
// kanal istatistikleri (YouTube Data API anahtarı ve isteğe bağlı Google hesabı bağlantısıyla YouTube Analytics).
// Anahtarlar kullanıcı tarafından panelden girilir (settings key='youtube_keys'); hiçbir anahtar arayüze geri gönderilmez.
const crypto = require('crypto');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const GZ = require('./gezi');   // yer tanıtımı: kendi klipleri + harita
const YP = require('./youtube-prompts');
const MP = require('./mek3d-prompts');   // 3D mekanizma kanalı
const MSP = require('./masal-prompts');
const FLM = require('./film-prompts');
const HBR = require('./haber-prompts');
const TKP = require('./teknik-prompts');
const YAP = require('./yapi-prompts');
const KP = require('./kurgu-prompts');
const mkButce = require('./butce');
const OP = require('./ornek-prompts');
const YON = require('./yonetmen');   // örnek videodan tarz   // kendi çekimini kurgula   // kıssa / kodla çizgi film kanalı
const TZ = require('../public/tarzlar.js');   // görsel tarz kataloğu
const HK = require('./hikaye-kurallari');
const TR = require('./tr-sayi');
const K = require('../public/kukla-char.js');

module.exports = function ({ on, db, q, send, readBody, storage, ctxFor, logClaude, dispatch, now, publicBase, sinema, podcast }) {
  const TC = 'youtube_channels', TE = 'youtube_episodes';
  const sleep = ms => new Promise(ok => setTimeout(ok, ms));
  const stamp = () => Date.now().toString(36);
  (function migrate() {
    if (!process.env.DB_REST_URL) return;
    const r = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', process.env.PGDATABASE || 'egitim', '-f', path.join(__dirname, '..', 'deploy', 'youtube.sql')], { encoding: 'utf8', timeout: 30000 });
    if (r.status === 0) console.log('YouTube: tablolar hazır'); else console.error('YouTube: tablo oluşturulamadı —', (r.stderr || (r.error && r.error.message) || '').slice(0, 300));
  })();
  const oneC = id => db.one(TC, `id=eq.${q(id)}`);
  const oneE = id => db.one(TE, `id=eq.${q(id)}`);
  const setC = (id, p) => db.update(TC, `id=eq.${q(id)}`, { ...p, updated_at: now() });
  const setE = (id, p) => db.update(TE, `id=eq.${q(id)}`, { ...p, updated_at: now() });
  const fp = (id, ...a) => ['audio', 'youtube', id, ...a].join('/');
  const STAGES = { script: 'Senaryo yazılıyor', review: 'Senaryo onayı', voice: 'Seslendirme', render: 'Video çiziliyor', done: 'Hazır' };
  const URLS = new Map();
  async function urlOf(p, hours = 6) { if (!p) return null; const c = URLS.get(p); if (c && c.exp > Date.now() + 3600e3) return c.url; const url = await storage.signedUrl(p, hours * 3600); URLS.set(p, { url, exp: Date.now() + hours * 3600e3 }); return url; }

  /* ---------- iş kuyruğu (tek sıra) ---------- */
  let chain = Promise.resolve();
  function start(table, id, fn, label) {
    const set = table === TC ? setC : setE;
    set(id, { status: 'working', error: null, progress: label }).catch(() => {});
    chain = chain.then(async () => {
      try { await fn(id); await set(id, { status: 'idle', progress: null }); }
      catch (e) { console.error('YouTube', id, e); await set(id, { status: 'error', error: String(e.message || e).slice(0, 900), progress: null }).catch(() => {}); }
    });
  }
  setTimeout(async () => {   // sunucu yeniden başlarsa yarım işleri sürdür
    try {
      for (const r of await db.select(TE, 'select=id,stage,opts&status=eq.working')) {
        if (r.opts && r.opts.pod) { skecRun(r.id, r.stage === 'script' ? 'script' : 'produce', 'Sunucu yeniden başladı, kaldığı yerden sürüyor…'); continue; }
        const fn = { script: x => scriptStage(x), voice: produce, render: produce }[r.stage];
        if (fn) start(TE, r.id, fn, 'Sunucu yeniden başladı, kaldığı yerden sürüyor…'); else await setE(r.id, { status: 'idle' });
      }
      for (const r of await db.select(TC, 'select=id&status=eq.working')) await setC(r.id, { status: 'idle', progress: null });
    } catch (e) { console.error('YouTube devam:', e.message); }
  }, 4000);

  /* ---------- anahtarlar (settings key='youtube_keys') ---------- */
  async function keys() { const r = await db.one('settings', 'key=eq.youtube_keys').catch(() => null); return (r && r.value) || {}; }
  async function saveKeys(v) { const r = await db.one('settings', 'key=eq.youtube_keys').catch(() => null); if (r) await db.update('settings', 'key=eq.youtube_keys', { value: v, updated_at: now() }); else await db.insert('settings', { key: 'youtube_keys', value: v }); }
  const tail = s => s ? '…' + String(s).slice(-4) : '';
  async function podcastHosts() { const r = await db.one('settings', 'key=eq.podcast').catch(() => null); return ((r && r.value && r.value.hosts) || []).map((h, i) => ({ i, name: h.name || `Kişi ${i + 1}`, voice_id: h.voice_id || '', kukla: h.kukla || null })); }

  /* ---------- Claude ---------- */
  const CANLI = new Map();   // bölüm → süren Claude görevinin canlı durumu (aşama, son iş, önizleme)
  async function claude(item, label, canliId) {
    try { return await claude0(item, label, canliId); } finally { if (canliId) { const c = CANLI.get(canliId); CANLI.delete(canliId); if (c && c.onizleme) storage.remove([c.onizleme]).catch(() => {}); } }
  }
  async function claude0(item, label, canliId) {
    const [r] = await ctxFor(null, 'youtube').viaActions([item], process.env.CLAUDE_MODEL || undefined, { timeoutMin: item.film || item.yapi ? 118 : item.masal || item.teknik ? 95 : 60, onProgress: canliId ? x => CANLI.set(canliId, x) : null });
    if (!r || r.error) throw new Error(label + ': ' + ((r && r.error) || 'yanıt yok'));
    if (r.usage) logClaude(null, [r.usage], 'youtube').catch(() => {});
    const m = String(r.text || '').match(/\{[\s\S]*\}/); if (!m) throw new Error(label + ': JSON bulunamadı');
    try { return JSON.parse(m[0]); } catch (e) { throw new Error(label + ': JSON okunamadı'); }
  }
  async function planStage(id) {   // niş analizi (web araması açık)
    const ch = await oneC(id);
    await setC(id, { progress: 'Claude nişi araştırıyor: izlenen kanallar, talep, 30 video fikri (GitHub Actions, 3–8 dk)…' });
    const j = await claude({ system: YP.NIS_SYSTEM, user: YP.nisPrompt(ch), web: true, max_turns: 40, timeout_min: 45 }, 'Niş analizi');
    const plan = { ...YP.nisClean(j), at: now() };
    const data = { ...ch.data }; if (!data.series && plan.seri && plan.seri.ad) data.series = plan.seri.ad;
    await setC(id, { plan, data });
  }
  async function scriptStage(id, feedback) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id);
    if (isYer(ch)) return yerScript(id, feedback);
    if (isFilm(ch)) return filmScript(id, feedback);
    if (isHaber(ch)) return haberScript(id, feedback);
    if (isTeknik(ch)) return teknikScript(id, feedback);
    if (isYapi(ch)) return yapiScript(id, feedback);
    if (isMasal(ch)) return masalScript(id, feedback);
    if (isKurgu(ch)) return kurguScript(id, feedback);
    const mek = isMek(ch);
    const prevs = (await db.select(TE, `channel_id=eq.${q(ep.channel_id)}&day=lt.${ep.day || 0}&order=day.desc&limit=6&select=day,title,topic,script`)).map(p => ({ day: p.day, title: p.title, topic: p.topic, next: p.script && p.script.next }));
    await setE(id, { progress: feedback ? 'Claude senaryoyu düzeltiyor…' : 'Claude senaryoyu yazıyor (sahne sahne, ilk 3 saniye kuralıyla; 1–4 dk)…' });
    const j = mek ? await claude({ system: MP.MEK_SYSTEM, user: MP.mekPrompt(ch, ep, prevs, feedback, ep.script), web: ep.opts.web !== false, max_turns: 24, timeout_min: 40 }, 'Senaryo')
      : await claude({ system: YP.EP_SYSTEM, user: YP.epPrompt(ch, ep, prevs, feedback, ep.script), web: ep.opts.web !== false, max_turns: 24, timeout_min: 40 }, 'Senaryo');
    const script = mek ? MP.mekNormalize(j) : YP.normalize(j, (ch.data || {}).lang);
    await setE(id, { script, title: script.title || ep.title, stage: 'review', voice: null });
  }

  /* ---------- HABER: konu / metin / ses kaydı / anlatımlı video → Claude plan → grafik + çekim + altyazı ---------- */
  async function haberScript(id, feedback) {
    let ep = await oneE(id); const ch = await oneC(ep.channel_id), dil = LANG3[(ch.data || {}).lang || 'tr'];
    const clips = (ep.opts.clips || []).length ? (await clipsPrepare(id)).filter(c => c.thumb) : []; ep = await oneE(id);
    if (ep.opts.ana_klip && !ep.opts.ses_kaydi) {   // anlatımlı videonun sesi ayrılır; konuşma aynen korunur
      const c = clips.find(x => x.id === ep.opts.ana_klip); if (!c) throw new Error('Anlatımlı video okunamadı; MP4 (H.264) olarak yükleyin'); if (c.sec > 185) throw new Error(`Video ${Math.round(c.sec)} saniye; kısa haber için en fazla 180 saniye olmalı`);
      await setE(id, { progress: 'Videodaki ses ayrılıyor…' }); const mp3 = await runFF(['-v', 'error', '-i', await urlOf(c.path, 2), '-vn', '-ac', '1', '-ar', '44100', '-b:a', '160k', '-f', 'mp3', 'pipe:1'], 10 * 60000);
      const p = fp(id, 'ses', `video-sesi-${stamp()}.mp3`); await storage.upload(p, mp3, 'audio/mpeg'); await setE(id, { opts: { ...ep.opts, ses_kaydi: p, kendi_ses: true } }); ep = await oneE(id);
    }
    if (ep.opts.ses_kaydi && !(ep.opts.stt_words || []).length) {
      await setE(id, { progress: 'Konuşma yazıya dökülüyor (ElevenLabs)…' }); const r = await stt(ep.opts.ses_kaydi, dil); if (!r.text) throw new Error('Kayıtta konuşma bulunamadı');
      if (ep.opts.kendi_ses && r.words.length && r.words[r.words.length - 1][2] > 185) throw new Error('Kayıt 3 dakikadan uzun; kısaltın ya da "sesim kalsın" seçeneğini kaldırın');
      await setE(id, { opts: { ...ep.opts, metin: [ep.opts.metin, r.text].filter(Boolean).join('\n\n').slice(0, 12000), stt_words: r.words }, ...(ep.topic.length < 5 ? { topic: r.text.slice(0, 80), title: r.text.slice(0, 80) } : {}) }); ep = await oneE(id);
    }
    await setE(id, { progress: feedback ? 'Claude haberi düzeltiyor…' : 'Claude haberi doğruluyor, sahneleri ve grafikleri planlıyor (2–6 dk)…' });
    const imgs = await Promise.all(clips.map(c => storage.signedUrl(c.thumb, 3 * 3600)));
    const j = await claude({ system: HBR.SYSTEM, user: HBR.prompt(ch, ep, clips, feedback, ep.script), ...(imgs.length ? { images: imgs } : {}), web: ep.opts.web !== false, max_turns: 30, timeout_min: 40 }, 'Haber planı');
    const script = HBR.normalize(j, ep, clips), eski = ((ep.script && ep.script.scenes) || []).filter(s => s.image && s.image.path);
    script.scenes.forEach(s => { const e = s.image && eski.find(x => x.image.q === s.image.q); if (e) s.image = e.image; });   // aynı aramanın görseli yeniden indirilmez
    await setE(id, { script, title: script.title || ep.title, stage: 'review', voice: null });
  }
  async function haberOwnVoice(id, ep) {   // kullanıcının kendi kaydı: sahneler kelime aralıklarıdır
    const W = ep.opts.stt_words, dz = Object.fromEntries(ep.script.duzelt || []); const end = Math.max(...W.map(w => w[2]));
    const scenes = ep.script.scenes.map(s => { const ws = W.slice(s.bas, s.son + 1).map((w, i) => [dz[s.bas + i] || w[0], w[1], w[2]]); return { words: ws, start: ws[0][1], end: ws[ws.length - 1][2] }; });
    await setE(id, { voice: { v: 2, clips: [{ path: ep.opts.ses_kaydi, t0: 0, start: W[0][1], end }], scenes, voice_id: 'kayit', sec: +(end + .9).toFixed(2), chars: 0, own: true, at: now() }, stage: 'render' });
  }
  async function haberRender(id, ep, ch, d, V, uploads) {
    const o = ep.opts, ana = o.ana_klip || null, clips = (o.clips || []).filter(c => c.thumb), klipler = {}, SV = V.scenes; uploads.kontrol = await storage.uploadTarget(fp(id, `denetim-${stamp()}.jpg`));
    const scenes = await Promise.all(ep.script.scenes.map(async (s, k) => { const t0 = k === 0 ? 0 : +Math.max(0, SV[k].start - .12).toFixed(3), { say, image, type, bas, son, ...x } = s; const v = x.tur === 'video' && ana;
      if (v || x.tur === 'klip') klipler[v ? ana : x.klip] = 1; const c = image && image.credit;
      return { ...x, t0, ...(v ? { klip: ana, kbas: t0, ana: true } : {}), ...(image && image.path ? { image_url: await urlOf(image.path, 8), temsil: image.kind === 'cizim', kredi: c ? `${c.author}, ${c.license}`.slice(0, 90) : '' } : {}) }; }));
    for (const k of Object.keys(klipler)) { const c = clips.find(x => x.id === k); if (c) klipler[k] = await urlOf(c.path, 8); else delete klipler[k]; }
    const kp = String(d.haber_kapanis || '').split('|').map(x => x.trim()).filter(Boolean).slice(0, 2);
    const manifest = { format: 'dikey', sec: V.sec, captions: true, bitis: d.bitis || '', audio_clips: await Promise.all(V.clips.map(async c => ({ url: await urlOf(c.path, 8), t0: c.t0 }))), timeline: SV.map(c => ({ h: 0, t0: c.start, t1: c.end, w: c.words })),
      haber: { kanal: { ad: d.haber_ad || ch.name, handle: d.handle || '' }, logo_url: d.haber_logo ? await urlOf(d.haber_logo, 8).catch(() => null) : null, palet: d.haber_palet || 'gece', vurgu_renk: d.haber_renk || '', lang: langOf(ch, ep.script), baslik: ep.script.title || ep.title || '', kapak: ep.script.kapak || '', muzik: ep.script.muzik, muzik_acik: d.music !== false, takip: d.haber_takip !== false, sigdir: d.haber_sigdir || 'kirp', kapanis: kp.length === 2 ? kp : null, altyazi: true, klipler, sureler: Object.fromEntries(clips.map(c => [c.id, c.sec])), scenes },
      tight: ana || d.tempo === 'dogal' ? null : { gap: .26, speed: d.tempo === 'hizli' && !V.own ? 1.07 : 1 }, uploads };
    const res = await runRender(id, manifest), old = ep.video && ep.video.files, r = res.dikey || {}; if (!r.video) throw new Error('Video dosyası gelmedi');
    if (old && old.video) storage.remove([old.video, old.cover, old.kontrol].filter(Boolean)).catch(() => {});
    await setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb, kontrol: r.kontrol || null }, at: now() }, stage: 'done' });
    if (r.kontrol && d.qc !== false) await masalDenetim(id).catch(e => console.error('Haber denetimi:', e.message));
  }

  /* ---------- TEKNİK ATÖLYE: Claude 3D planları ve gerilme hesaplarını veri olarak yazar, çizdirip bakar, düzeltir ---------- */
  async function teknikScript(id, feedback) {
    let ep = await oneE(id); const ch = await oneC(ep.channel_id), eski = ep.script && ep.script.teknik ? ep.script : null;
    if (feedback) { ep.opts = { ...ep.opts, teknik_istek: feedback }; await setE(id, { opts: ep.opts }); } else feedback = ep.opts.teknik_istek || null;
    await setE(id, { progress: (feedback && eski ? 'Claude videoyu düzeltiyor' : 'Claude bilgiyi araştırıyor, 3D planları kuruyor ve gerilmeyi hesaplıyor') + ' — kareleri çizip bakarak düzeltir (GitHub Actions, 20–80 dk; sayfayı kapatabilirsiniz)…' });
    const g = TKP.girdi(ch, ep, feedback && eski ? feedback : null); if (feedback && !eski) g.notlar = (g.notlar + '\n' + feedback).trim();
    const onceki = feedback && eski ? (({ tek, teknik, hooks, title, scenes, ...x }) => ({ baslik: title, ...x, parcalar: tek.parcalar, hesaplar: tek.hesaplar, scenes }))(eski) : null;
    const j = await claude({ system: TKP.sistem(), user: TKP.user(g), teknik: { girdi: g, ...(onceki ? { onceki } : {}) }, web: ep.opts.web !== false, max_turns: 160, timeout_min: 85 }, 'Teknik video', id);
    const script = TKP.normalize(j.plan, j.kat); ep = await oneE(id);
    if (j.onizleme) { const p = fp(id, `onizleme-${stamp()}.jpg`); await storage.upload(p, Buffer.from(String(j.onizleme), 'base64'), 'image/jpeg'); script.tek.onizleme = p; if (eski && eski.tek.onizleme) storage.remove([eski.tek.onizleme]).catch(() => {}); }
    await setE(id, { script, title: script.title || ep.title, stage: 'review', voice: null, opts: { ...ep.opts, teknik_istek: null } });
  }
  async function teknikRender(id, ep, ch, d, V, uploads) {
    const S = ep.script, SV = V.scenes; uploads.kontrol = await storage.uploadTarget(fp(id, `denetim-${stamp()}.jpg`));
    const manifest = { format: 'dikey', sec: V.sec, captions: ep.opts.captions !== false, audio_clips: await Promise.all(V.clips.map(async c => ({ url: await urlOf(c.path, 8), t0: c.t0 }))), timeline: SV.map(c => ({ h: 0, t0: c.start, t1: c.end, w: c.words })),
      teknik: { parcalar: S.tek.parcalar, hesaplar: S.tek.hesaplar, kapak: S.kapak, muzik: S.muzik, muzik_acik: d.music !== false, kanal: d.handle || ch.name, vurgu: d.teknik_renk || '', scenes: S.scenes.map((s, k) => ({ ...s, t0: k === 0 ? 0 : +Math.max(0, SV[k].start - .12).toFixed(3) })) }, tight: d.tempo === 'dogal' ? null : { gap: .24, speed: d.tempo === 'hizli' ? 1.07 : 1 }, uploads };
    const res = await runRender(id, manifest), old = ep.video && ep.video.files, r = res.dikey || {}; if (!r.video) throw new Error('Video dosyası gelmedi');
    if (old && old.video) storage.remove([old.video, old.cover, old.kontrol].filter(Boolean)).catch(() => {});
    await setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb, kontrol: r.kontrol || null }, at: now() }, stage: 'done' });
    if (r.kontrol && d.qc !== false) await masalDenetim(id).catch(e => console.error('Teknik denetim:', e.message));
  }

  /* ---------- BÜYÜK YAPILAR: Claude hazır dünya kütüphanesiyle 3D sahne kodu yazar; kod yalnız kapalı kutuda çalışır ---------- */
  async function yapiScript(id, feedback) {
    let ep = await oneE(id); const ch = await oneC(ep.channel_id), eski = ep.script && ep.script.yapi ? ep.script : null;
    if (feedback) { ep.opts = { ...ep.opts, yapi_istek: feedback }; await setE(id, { opts: ep.opts }); } else feedback = ep.opts.yapi_istek || null;
    await setE(id, { progress: (feedback && eski ? 'Claude videoyu düzeltiyor' : 'Claude konuyu araştırıyor, hikâyeyi ve 3D dünyayı kuruyor') + ' — kareleri çizip bakarak düzeltir (GitHub Actions, 40–110 dk; sayfayı kapatabilirsiniz)…' });
    const g = YAP.girdi(ch, ep, feedback && eski ? feedback : null, eski); if (feedback && !eski) g.notlar = (g.notlar + '\n' + feedback).trim();
    const j = await claude({ system: YAP.sistem(), user: YAP.user(g), yapi: { girdi: g, ...(feedback && eski ? { dosyalar: eski.yp.dosyalar } : {}) }, web: ep.opts.web !== false, max_turns: 220, timeout_min: 95 }, 'Büyük yapılar', id);
    const script = YAP.normalize(j); ep = await oneE(id);
    if (j.onizleme) { const p = fp(id, `onizleme-${stamp()}.jpg`); await storage.upload(p, Buffer.from(String(j.onizleme), 'base64'), 'image/jpeg'); script.yp.onizleme = p; if (eski && eski.yp.onizleme) storage.remove([eski.yp.onizleme]).catch(() => {}); }
    await setE(id, { script, title: script.title || ep.title, stage: 'review', voice: null, opts: { ...ep.opts, yapi_istek: null } });
  }
  async function yapiRender(id, ep, ch, d, V, uploads) {
    const S = ep.script, SV = V.scenes; uploads.kontrol = await storage.uploadTarget(fp(id, `denetim-${stamp()}.jpg`));
    const manifest = { format: 'dikey', sec: V.sec, captions: ep.opts.captions !== false, audio_clips: await Promise.all(V.clips.map(async c => ({ url: await urlOf(c.path, 8), t0: c.t0 }))), timeline: SV.map(c => ({ h: 0, t0: c.start, t1: c.end, w: c.words })),
      yapi: { dosyalar: S.yp.dosyalar, kapak: S.kapak, muzik: S.muzik, muzik_acik: d.music !== false, kanal: d.handle || ch.name, scenes: S.scenes.map((s, k) => ({ ses: s.ses, t0: k === 0 ? 0 : +Math.max(0, SV[k].start - .12).toFixed(3) })) }, tight: d.tempo === 'dogal' ? null : { gap: .24, speed: d.tempo === 'hizli' ? 1.07 : 1 }, uploads };
    const res = await runRender(id, manifest), old = ep.video && ep.video.files, r = res.dikey || {}; if (!r.video) throw new Error('Video dosyası gelmedi');
    if (old && old.video) storage.remove([old.video, old.cover, old.kontrol].filter(Boolean)).catch(() => {});
    await setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb, kontrol: r.kontrol || null }, at: now() }, stage: 'done' });
    if (r.kontrol && d.qc !== false) await masalDenetim(id).catch(e => console.error('Yapı denetimi:', e.message));
  }

  /* ---------- FİLM (sinematik kısa film): Claude filmi canvas koduyla yazar, kapalı kutuda çizdirip bakar, düzeltir ---------- */
  async function filmScript(id, feedback) {
    let ep = await oneE(id); const ch = await oneC(ep.channel_id), eski = ep.script && ep.script.film;
    // düzeltme isteği kaydedilir: görev yarıda kalır ya da "Tekrar dene" denirse film baştan yapılmaz, düzeltme sürer
    if (feedback) { ep.opts = { ...ep.opts, film_istek: feedback }; await setE(id, { opts: ep.opts }); } else feedback = ep.opts.film_istek || null;
    await setE(id, { progress: (feedback && eski ? 'Claude filmi düzeltiyor' : 'Claude filmi yapıyor: planlar, karakterler, animasyon ve müzik') + ' — kareleri çizip bakarak düzeltir (GitHub Actions, 30–100 dk; sayfayı kapatabilirsiniz)…' });
    const g = FLM.girdi(ch, ep, feedback && eski ? feedback : null); if (feedback && !eski) g.notlar = (g.notlar + '\n' + feedback).trim();
    const j = await claude({ system: FLM.sistem(), user: FLM.user(g), film: { girdi: g, ...(feedback && eski ? { dosyalar: eski.dosyalar } : {}) }, max_turns: 200, timeout_min: 90 }, 'Kısa film', id);
    const script = FLM.normalize(j); ep = await oneE(id);
    if (j.onizleme) { const pth = fp(id, `onizleme-${stamp()}.jpg`); await storage.upload(pth, Buffer.from(String(j.onizleme), 'base64'), 'image/jpeg'); script.film.onizleme = pth; if (eski && eski.onizleme) storage.remove([eski.onizleme]).catch(() => {}); }
    await setE(id, { script, title: script.title || ep.title, stage: 'review', opts: { ...ep.opts, film_istek: null }, voice: { v: 2, clips: [], scenes: [], voice_id: 'yok', sec: script.film.sec, chars: 0, sessiz: true, at: now() } });
  }
  async function filmRender(id) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id), F = ep.script && ep.script.film; if (!F || !F.dosyalar) throw new Error('Film kodu yok: "Filmi baştan yap" deyin');
    await setE(id, { stage: 'render' }); const fk = F.dikey ? 'dikey' : 'yatay';
    const uploads = { [fk]: { video: await storage.uploadTarget(fp(id, `video-${stamp()}.mp4`)), cover: await storage.uploadTarget(fp(id, `kapak-${stamp()}.jpg`)) }, kontrol: await storage.uploadTarget(fp(id, `denetim-${stamp()}.jpg`)) };
    const res = await runRender(id, { format: fk, sec: F.sec, film: { dosyalar: F.dosyalar }, uploads }); const old = ep.video && ep.video.files, r = res[fk] || {};
    if (!r.video) throw new Error('Video dosyası gelmedi');
    if (old && old.video) storage.remove([old.video, old.cover, old.kontrol].filter(Boolean)).catch(() => {});
    await setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb, kontrol: r.kontrol || null }, at: now() }, stage: 'done' });
    if (r.kontrol && (ch.data || {}).qc !== false) await masalDenetim(id).catch(e => console.error('Film denetimi:', e.message));
  }

  /* ---------- MASAL (kıssa / kodla çizgi film): senaryo → Claude karakter, mekân ve sahne tasarımı (çizip bakarak) ---------- */
  // ses kaydı → yazı (ElevenLabs Scribe, kelime zamanlarıyla)
  async function stt(pth, lang) {
    if (!process.env.ELEVENLABS_API_KEY) throw new Error('ElevenLabs anahtarı tanımlı değil');
    const url = await urlOf(pth, 2); const a = await fetch(url); if (!a.ok) throw new Error('Ses kaydı indirilemedi: ' + a.status);
    return sttBuf(Buffer.from(await a.arrayBuffer()), path.basename(pth), lang);
  }
  async function sttBuf(buf, name, lang) {
    if (!process.env.ELEVENLABS_API_KEY) throw new Error('ElevenLabs anahtarı tanımlı değil');
    const fd = new FormData(); fd.append('model_id', 'scribe_v1'); if (lang) fd.append('language_code', lang); fd.append('timestamps_granularity', 'word'); fd.append('tag_audio_events', 'false');
    fd.append('file', new Blob([buf]), name);
    const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY }, body: fd });
    const j = await r.json().catch(() => ({})); if (!r.ok) { const d = j.detail || j; throw new Error('Ses yazıya dökülemedi: ' + (typeof d === 'string' ? d : (d.message || JSON.stringify(d))).slice(0, 300)); }
    return { text: String(j.text || '').trim(), words: (j.words || []).filter(w => w.type === 'word').map(w => [String(w.text).trim(), +(+w.start).toFixed(3), +(+w.end).toFixed(3)]) };
  }
  /* ---------- ÖRNEKTEN TARZ: beğenilen videodan kareler + döküm → Claude görsel jetonlar ve üslup çıkarır ---------- */
  async function ornekStage(id, vpath) {
    const ch = await oneC(id); if (!hasFF()) throw new Error('Sunucuda ffmpeg yok; birkaç dakika sonra tekrar deneyin');
    const url = await urlOf(vpath, 2); const info = await probe(url); if (!info.sec) throw new Error('Video okunamadı (MP4/MOV yükleyin)');
    await setC(id, { progress: 'Örnek videodan kareler alınıyor…' });
    const n = 12, ts = Array.from({ length: n }, (_, i) => (info.sec * (i + 0.5) / n).toFixed(2)), cols = 4, vert = info.h > info.w, tw = vert ? 270 : 480, th = vert ? 480 : 270;
    const buf = await runFF(['-v', 'error', ...ts.flatMap(t => ['-ss', t, '-i', url]), '-filter_complex', ts.map((_, i) => `[${i}:v]scale=${tw}:${th}:force_original_aspect_ratio=decrease,pad=${tw}:${th}:(ow-iw)/2:(oh-ih)/2[v${i}]`).join(';') + ';' + ts.map((_, i) => `[v${i}]`).join('') + `xstack=inputs=${n}:layout=${ts.map((_, i) => `${(i % cols) * tw}_${Math.floor(i / cols) * th}`).join('|')}`, '-frames:v', '1', '-q:v', '4', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1'], 5 * 60000);
    const grid = await storage.upload(['youtube', 'ornek', `${id}-${stamp()}.jpg`].join('/'), buf, 'image/jpeg');
    let dokum = '';
    try { await setC(id, { progress: 'Konuşma yazıya dökülüyor…' });
      const mp3 = await runFF(['-v', 'error', '-t', '180', '-i', url, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', '-f', 'mp3', 'pipe:1'], 5 * 60000);
      dokum = (await sttBuf(mp3, 'ornek.mp3')).text.slice(0, 3000); } catch (e) { console.error('Örnek döküm:', e.message); }
    await setC(id, { progress: 'Claude tarzı ve üslubu çıkarıyor (1–3 dk)…' });
    const j = await claude({ system: OP.ORNEK_SYSTEM, user: OP.ornekUser(info, dokum), images: [await urlOf(grid, 2)], max_turns: 6, timeout_min: 20 }, 'Örnek tarz');
    const o = OP.ornekNormalize(j); const cur = await oneC(id); const old = (cur.data || {}).ornek;
    if (old && old.grid) storage.remove([old.grid]).catch(() => {});
    storage.remove([vpath]).catch(() => {});   // örnek video saklanmaz; yalnız kare ızgarası kalır
    await setC(id, { data: { ...cur.data, ornek: { ...o, grid, sec: +info.sec.toFixed(1), at: now() } } });
  }

  /* ---------- KURGU: kendi çekimlerin → döküm → Claude kurgu planı → ffmpeg kurgu (GitHub Actions) ---------- */
  const LANG3 = { tr: 'tur', en: 'eng', es: 'spa', pt: 'por', de: 'deu', fr: 'fra', ar: 'ara' };
  async function kurguScript(id, feedback) {
    const clips = (await clipsPrepare(id)).filter(c => c.thumb);
    let ep = await oneE(id); const ch = await oneC(ep.channel_id);
    await BT.kapi(ep, ch, 'stt', setE);
    const all = ep.opts.clips.slice(); let n = 0;
    for (const c of all) {
      if (!c.thumb || c.words) continue;
      await setE(id, { progress: `Konuşmalar yazıya dökülüyor (ElevenLabs Scribe) ${++n}/${clips.filter(x => !x.words).length}…` });
      const mp3 = await runFF(['-v', 'error', '-i', await urlOf(c.path, 2), '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', '-f', 'mp3', 'pipe:1'], 15 * 60000);
      const r = await sttBuf(mp3, `${c.id}.mp3`, LANG3[(ch.data || {}).lang || 'tr']);
      c.words = r.words; c.stt_sec = +(c.sec || 0); await setE(id, { opts: { ...ep.opts, clips: all } });
    }
    ep = await oneE(id);
    const usable = ep.opts.clips.filter(c => c.thumb && (c.words || []).length);
    if (!usable.length) throw new Error('Kliplerde konuşma bulunamadı. Bu tarz, anlatımlı (konuşmalı) çekimler içindir.');
    await setE(id, { progress: feedback ? 'Claude kurguyu düzeltiyor…' : 'Claude dökümü okuyor ve kurgu planını çıkarıyor (1–4 dk)…' });
    const j = await claude({ system: KP.KURGU_SYSTEM, user: KP.kurguPrompt(ch, ep, usable, feedback, ep.script), web: false, max_turns: 1, timeout_min: 30 }, 'Kurgu planı');
    const script = KP.kurguNormalize(j, usable);
    await setE(id, { script, title: script.title || ep.title, stage: 'review', voice: null });
  }
  async function kurguRender(id) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id); const d = ch.data || {};
    const P = (ep.script.parcalar || []).filter(p => p.tut !== false); if (!P.length) throw new Error('Hiç parça seçilmedi');
    await setE(id, { stage: 'render' });
    const urls = {}; for (const c of ep.opts.clips) if (P.some(p => p.klip === c.id)) urls[c.id] = await urlOf(c.path, 8);
    const byId = Object.fromEntries(ep.opts.clips.map(c => [c.id, c]));
    const fk = d.kurgu_format === 'yatay' ? 'yatay' : 'dikey';
    const uploads = { [fk]: { video: await storage.uploadTarget(fp(id, `video-${stamp()}.mp4`)), cover: await storage.uploadTarget(fp(id, `kapak-${stamp()}.jpg`)) } };
    const manifest = { format: fk, captions: ep.opts.captions !== false, uploads,
      kurgu: { clips: urls, baslik: ep.script.title || ep.title || '', vurgu: ep.script.vurgu || [], renk: d.kurgu_renk !== false, sigdir: d.kurgu_sigdir || 'bulanik',
        parcalar: P.map(p => ({ klip: p.klip, s: p.s, e: p.e, w: byId[p.klip].words.slice(p.bas, p.son + 1) })) } };
    const res = await runRender(id, manifest); const old = ep.video && ep.video.files; const r = res[fk] || {};
    if (old && old.video) storage.remove([old.video, old.cover].filter(Boolean)).catch(() => {});
    // YouTube bölüm zamanları (çıktı süresine göre)
    let t = 0; const starts = P.map(p => { const x = t; t += p.e - p.s; return x; });
    const ip = ep.script.parcalar.filter(p => p.tut !== false);
    const fmt = x => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
    const ch2 = (ep.script.bolumler || []).map(b => ({ t: starts[Math.min(ip.length - 1, b.parca)] || 0, ad: b.ad })).sort((a, b) => a.t - b.t);
    const bolum_metni = ch2.length >= 3 ? (ch2[0].t > 0 ? ['0:00 Giriş'] : []).concat(ch2.map(b => `${fmt(b.t)} ${b.ad}`)).join('\n') : '';
    await setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb }, sec: +t.toFixed(1), bolum_metni, at: now() }, stage: 'done' });
  }

  async function masalScript(id, feedback) {
    let ep = await oneE(id); const ch = await oneC(ep.channel_id);
    if (ep.opts.ses_kaydi && !ep.opts.metin) {
      await setE(id, { progress: 'Ses kaydı yazıya dökülüyor (ElevenLabs)…' });
      const r = await stt(ep.opts.ses_kaydi, { tr: 'tur', en: 'eng', es: 'spa', pt: 'por', de: 'deu', fr: 'fra' }[(ch.data || {}).lang || 'tr']);
      if (!r.text) throw new Error('Ses kaydında konuşma bulunamadı');
      await setE(id, { opts: { ...ep.opts, metin: r.text, stt_words: r.words }, ...(ep.topic.length < 5 ? { topic: r.text.slice(0, 80), title: r.text.slice(0, 80) } : {}) });
      ep = await oneE(id);
    }
    const prevs = (await db.select(TE, `channel_id=eq.${q(ep.channel_id)}&day=lt.${ep.day || 0}&order=day.desc&limit=6&select=day,title,topic`));
    await setE(id, { progress: feedback ? 'Claude hikâyeyi düzeltiyor…' : 'Claude hikâyeyi yazıyor, sahnelere bölüyor (1–4 dk)…' });
    const j = await claude({ system: MSP.SENARYO_SYSTEM, user: MSP.senaryoPrompt(ch, ep, prevs, feedback, ep.script), web: false, max_turns: 1, timeout_min: 30 }, 'Hikâye');
    const script = MSP.senaryoNormalize(j);
    const lib = (ch.data || {}).masal_kutuphane || [], old = (ep.script && ep.script.karakterler) || [];
    script.karakterler = script.karakterler.map(k => { const L = lib.find(x => x.id === k.id), O = old.find(x => x.id === k.id); return { ...k, ...(L ? { tur: L.iskelet, kayitli: true } : {}), ses: (O && O.ses) || (L && L.ses) || '' }; });
    const eski = ep.script && ep.script.masal;
    await setE(id, { script: { ...script, masal: null }, title: script.title || ep.title, voice: null });
    await masalDesign(id, feedback && eski ? 'Hikâye değişti; mevcut karakter ve mekân çizimlerini olabildiğince KORU, yalnızca yeni/çıkan karakter ve mekânları ekle/çıkar ve sahne planını yeni sahnelere göre baştan yap.' : null, eski);
  }
  // video bittikten sonra: her sahneden bir kare Claude'a gösterilir, sorun listesi bölüme yazılır
  async function masalDenetim(id) {
    const ep = await oneE(id); const k = ep.video && ep.video.files && ep.video.files.kontrol; if (!k) throw new Error('Denetim karesi yok');
    await setE(id, { progress: 'Claude videoyu kontrol ediyor (kareler)…' });
    const ch = await oneC(ep.channel_id); const genel = !isMasal(ch);
    const j = await claude({ system: isFilm(ch) ? FLM.DENETIM : genel ? YON.DENETIM_GENEL : MSP.DENETIM_SYSTEM, user: isFilm(ch) ? FLM.denetimUser(ep.script) : MSP.denetimUser(ep.script), images: [await urlOf(k, 2)], max_turns: 6, timeout_min: 15 }, 'Video denetimi');
    const cur = await oneE(id);
    await setE(id, { video: { ...cur.video, denetim: { ...MSP.denetimNormalize(j), at: now() } } });
  }
  async function masalDesign(id, feedback, onceki) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id); const sc = ep.script;
    await setE(id, { stage: 'script', progress: (feedback ? 'Claude tasarımı düzeltiyor' : 'Claude karakterleri, mekânları ve sahneleri çiziyor') + ' — çizip bakarak düzeltir (GitHub Actions, 10–40 dk)…' });
    const kutuphane = ((ch.data || {}).masal_kutuphane || []).filter(k => (sc.karakterler || []).some(x => x.id === k.id));
    const girdi = MSP.tasarimGirdi(sc, feedback, onceki || null, kutuphane, (ch.data || {}).masal_format, (ch.data || {}).masal_gorunum);
    const j = await claude({ system: MSP.tasarimSystem(), user: MSP.tasarimUser(sc, feedback), masal: girdi, max_turns: 120, timeout_min: 85 }, 'Çizim tasarımı', id);
    const masal = MSP.tasarimNormalize(j, sc);
    // kanala kayıtlı karakterler her bölümde birebir aynı çizimle kullanılır
    masal.karakterler = masal.karakterler.map(c => { const L = kutuphane.find(x => x.id === c.id); return L ? { id: L.id, ad: L.ad, iskelet: L.iskelet, olcek: L.olcek, parcalar: L.parcalar, yuz: L.yuz } : c; });
    const cur = await oneE(id);
    await setE(id, { script: { ...cur.script, masal }, stage: 'review', voice: cur.voice });
  }

  // Kanalın dili; seçilmemiş (eski kanallarda Türkçe varsayılır) ama metin açıkça başka dildeyse metnin dili kullanılır
  const STOP = { tr: ['ve', 'bir', 'bu', 'için', 'ile', 'da', 'de', 'çok', 'ama', 'gibi', 'ne', 'mi', 'sen', 'daha'], en: ['the', 'and', 'is', 'you', 'your', 'to', 'of', 'it', 'that', 'this', 'in', 'a', 'but', 'what'], es: ['el', 'la', 'que', 'los', 'las', 'por', 'una', 'con', 'para', 'pero', 'es'], pt: ['o', 'que', 'não', 'uma', 'com', 'para', 'mas', 'você', 'é', 'os'], de: ['der', 'die', 'und', 'das', 'ist', 'nicht', 'ein', 'mit', 'aber', 'du'], fr: ['le', 'la', 'les', 'et', 'est', 'une', 'pas', 'que', 'mais', 'vous', 'des'] };
  function guessLang(texts) {
    const w = texts.join(' ').toLocaleLowerCase('tr').split(/[^\p{L}]+/u).filter(Boolean); if (w.length < 8) return null;
    const sc = Object.fromEntries(Object.entries(STOP).map(([k, l]) => [k, w.filter(x => l.includes(x)).length]));
    sc.tr += 2 * w.filter(x => /[ğışİ]/.test(x)).length;
    const best = Object.entries(sc).sort((a, b) => b[1] - a[1])[0]; return best[1] >= 4 ? best[0] : null;
  }
  function langOf(ch, script) {
    const d = (ch && ch.data) || {}; if (d.lang && d.lang !== 'tr') return d.lang;
    const g = script && script.scenes ? guessLang(script.scenes.map(x => x.say)) : null;
    return g && g !== 'tr' && YP.LANGS[g] ? g : (d.lang || 'tr');
  }

  /* ---------- seslendirme: sahne sahne, önceki/sonraki metinle birleştirilmiş (tonlama kopmaz) ---------- */
  async function tts(text, voiceId, previous_text, next_text, prevIds) {
    if (!process.env.ELEVENLABS_API_KEY) throw new Error('ElevenLabs anahtarı tanımlı değil');
    const body = { text, model_id: process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2', voice_settings: { stability: 0.42, similarity_boost: 0.78, style: 0.3, use_speaker_boost: true, speed: 1.0 } };
    if (previous_text) body.previous_text = previous_text; if (next_text) body.next_text = next_text; if (prevIds && prevIds.length) body.previous_request_ids = prevIds;
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const d = j.detail || j; throw new Error('ElevenLabs: ' + (typeof d === 'string' ? d : (d.message || JSON.stringify(d))).slice(0, 300)); }
    return { audio: Buffer.from(j.audio_base64, 'base64'), alignment: j.alignment, requestId: r.headers.get('request-id') };
  }
  async function voiceOf(ch) { const hs = await podcastHosts(); const h = hs[+((ch.data || {}).host) || 0]; return (ch.data || {}).voice_id || (h && h.voice_id) || process.env.ELEVENLABS_VOICE_ID || ''; }
  async function voiceStage(id) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id);
    if (isMasal(ch)) return masalVoiceStage(id, ep, ch);
    if (isHaber(ch) && ep.opts.kendi_ses && (ep.opts.stt_words || []).length) return haberOwnVoice(id, ep);
    const voiceId = await voiceOf(ch); if (!voiceId) throw new Error('Ses seçilmedi: Kanal ayarlarında avatar kişisinin ElevenLabs sesini seçin (Podcast → Sunucular) ya da kanala ses kimliği girin.');
    const sc = ep.script.scenes, texts = sc.map(s => s.say), clips = [], prevIds = [], lang = langOf(ch, ep.script);
    // Türkçede sayılar okunuşa çevrilir (TR.speakable); diğer dillerde metin olduğu gibi okunur, kelime yerleri boşluktan bulunur
    const speak = t => { if (lang === 'tr') return TR.speakable(t); const map = []; let pos = 0; for (const w of String(t).split(/\s+/).filter(Boolean)) { const i = String(t).indexOf(w, pos); map.push({ start: i, len: w.length, word: w }); pos = i + w.length; } return { text: String(t), map }; };
    // AKICI ANLATIM: metin tek parça (uzunsa ~2.400 karakterlik bölümler, önceki/sonraki metinle birleştirilmiş) seslendirilir.
    // Duraklamaları noktalama belirler; her sahnenin başlangıcı, sahne metninin karakter zamanından bulunur. Sabit sahne boşluğu yok.
    const parts = texts.map(t => { let x = String(t).trim(); if (!/[.!?…:;]["'”»)]*$/.test(x)) x += '.'; return speak(x); });
    const chunks = []; let cur = [], len = 0;
    parts.forEach((p, k) => { if (cur.length && len + p.text.length > 2400) { chunks.push(cur); cur = []; len = 0; } cur.push(k); len += p.text.length + 1; });
    if (cur.length) chunks.push(cur);
    const scenesV = new Array(sc.length); let cursor = 0.15;
    for (const [c, ks] of chunks.entries()) {
      await setE(id, { progress: `Seslendirme (ElevenLabs, akıcı anlatım) ${c + 1}/${chunks.length}` });
      let text = '', offs = [];
      for (const k of ks) { if (text) text += ' '; offs.push(text.length); text += parts[k].text; }
      const prev = c > 0 ? chunks[c - 1].map(k => parts[k].text).join(' ').slice(-600) : '', next = chunks[c + 1] ? chunks[c + 1].map(k => parts[k].text).join(' ').slice(0, 600) : '';
      const r = await tts(text, voiceId, prev, next, prevIds.slice(-3)); if (r.requestId) prevIds.push(r.requestId);
      const p = fp(id, 'ses', `${stamp()}-${c + 1}.mp3`); await storage.upload(p, r.audio, 'audio/mpeg');
      const al = r.alignment, st = al.character_start_times_seconds.map(Number), en = al.character_end_times_seconds.map(Number);
      const s0 = st[0] || 0, s1 = en[en.length - 1] || 0.5, exact = al.characters.length === text.length;
      const at = pos => exact ? st[Math.min(st.length - 1, Math.max(0, pos))] : s0 + (s1 - s0) * pos / Math.max(1, text.length);
      const t0 = +(cursor - s0).toFixed(3);
      clips.push({ path: p, t0, start: +(t0 + s0).toFixed(3), end: +(t0 + s1).toFixed(3) });
      ks.forEach((k, j) => {
        const ws = parts[k].map.map(m => [m.word, at(offs[j] + m.start)]);
        const endPos = offs[j] + parts[k].text.length - 1, sEnd = exact ? en[Math.min(en.length - 1, endPos)] : at(endPos + 1);
        const words = ws.map((w, q) => [w[0], +(t0 + w[1]).toFixed(3), +(t0 + (ws[q + 1] ? ws[q + 1][1] - 0.02 : sEnd)).toFixed(3)]);
        scenesV[k] = { start: words.length ? words[0][1] : +(t0 + at(offs[j])).toFixed(3), end: +(t0 + sEnd).toFixed(3), words };
      });
      cursor = t0 + s1 + 0.35;
    }
    const sec = +(clips[clips.length - 1].end + 0.9).toFixed(2);
    await setE(id, { voice: { v: 2, clips, scenes: scenesV, voice_id: voiceId, sec, chars: texts.join(' ').length, at: now() }, stage: 'render' });
  }

  // kendi ses kaydı anlatım olur: kayıttaki kelime zamanları sahnelere sırayla eşlenir
  async function ownVoice(id, ep) {
    const W = ep.opts.stt_words, sc = ep.script.scenes, norm = x => String(x).toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]+/gu, '');
    let p = 0; const scenesV = sc.map(s => {
      const ws = String(s.say).split(/\s+/).filter(Boolean), out = [];
      for (const w of ws) { const n = norm(w); let j = -1; for (let q = p; q < Math.min(W.length, p + 4); q++) if (norm(W[q][0]) === n) { j = q; break; }
        if (j < 0) j = Math.min(W.length - 1, p); if (j < 0) break; const x = W[j]; out.push([w.replace(/["“”«»]/g, ''), x[1], x[2], s.konusan || '']); p = j + 1; }
      return { words: out, start: out.length ? out[0][1] : 0, end: out.length ? out[out.length - 1][2] : 0 };
    });
    scenesV.forEach((v, k) => { if (!v.words.length) { const pr = scenesV[k - 1]; v.start = v.end = pr ? pr.end : 0; } });
    const end = Math.max(...W.map(w => w[2]));
    await setE(id, { voice: { v: 2, clips: [{ path: ep.opts.ses_kaydi, t0: 0, start: W[0][1], end }], scenes: scenesV, voice_id: 'kayit', sec: +(end + 0.9).toFixed(2), chars: 0, own: true, at: now() }, stage: 'render' });
  }

  /* ---------- MASAL seslendirme: anlatıcı + tırnak içindeki sözler konuşan karakterin kendi sesiyle ---------- */
  async function masalVoiceStage(id, ep, ch) {
    if (ep.opts.kendi_ses && ep.opts.ses_kaydi && (ep.opts.stt_words || []).length) return ownVoice(id, ep);
    if ((ch.data || {}).masal_anlatim === 'anlatimsiz') {   // anlatıcısız kısa film: sahne süreleri Claude'un verdiği "sure"lerden
      let t = 0; const scenesV = ep.script.scenes.map(sc => { const d = Math.max(2, Math.min(20, +sc.sure || 4)), v = { start: t, end: t + d, words: [] }; t += d; return v; });
      return setE(id, { voice: { v: 2, clips: [], scenes: scenesV, voice_id: 'yok', sec: +(t + 0.6).toFixed(2), chars: 0, sessiz: true, at: now() }, stage: 'render' });
    }
    const narr = await voiceOf(ch); if (!narr) throw new Error('Anlatıcı sesi seçilmedi: Kanal ayarlarında ElevenLabs ses kimliği girin ya da avatar kişisinin sesini seçin.');
    const sc = ep.script.scenes, lang = langOf(ch, ep.script);
    const cv = Object.fromEntries((ep.script.karakterler || []).filter(k => k.ses).map(k => [k.id, k.ses]));
    const speak = t => { if (lang === 'tr') return TR.speakable(t); const map = []; let pos = 0; for (const w of String(t).split(/\s+/).filter(Boolean)) { const i = String(t).indexOf(w, pos); map.push({ start: i, len: w.length, word: w }); pos = i + w.length; } return { text: String(t), map }; };
    // bölütler: sahne sırasıyla anlatıcı / karakter
    const segs = [];
    sc.forEach((s, k) => {
      let x = String(s.say).trim(); if (!/[.!?…:;]["'”»)]*$/.test(x)) x += '.';
      const re = /["“«]([^"”»]+)["”»]/g, quoted = re.test(x); re.lastIndex = 0;
      const push = (t, who) => { t = t.trim().replace(/^[,;:\s]+/, ''); if (!t || !/[\p{L}\p{N}]/u.test(t)) return; const sp = speak(t); segs.push({ k, who, voice: (who && cv[who]) || narr, text: sp.text, map: sp.map }); };
      if (!quoted) { push(x, s.konusan || ''); return; }   // tırnak yoksa: anlatıcı okur, konuşan karakterin ağzı oynar
      let last = 0, m; while ((m = re.exec(x))) { push(x.slice(last, m.index), ''); push(m[1], s.konusan || ''); last = re.lastIndex; } push(x.slice(last), '');
    });
    if (!segs.length) throw new Error('Seslendirilecek metin yok');
    // aynı sesle art arda gelen bölütler tek istekte okunur (tonlama kopmaz)
    const chunks = []; for (const [i, g] of segs.entries()) { const c = chunks[chunks.length - 1]; if (c && c.voice === g.voice && c.len + g.text.length < 2400) { c.ix.push(i); c.len += g.text.length + 1; } else chunks.push({ voice: g.voice, ix: [i], len: g.text.length }); }
    const clips = [], prevIds = {}, scenesV = sc.map(() => ({ words: [] })); let cursor = 0.15;
    for (const [c, ch_] of chunks.entries()) {
      await setE(id, { progress: `Seslendirme (ElevenLabs${Object.keys(cv).length ? ', karakter sesleriyle' : ''}) ${c + 1}/${chunks.length}` });
      let text = ''; const offs = [];
      for (const i of ch_.ix) { if (text) text += ' '; offs.push(text.length); text += segs[i].text; }
      const prev = chunks[c - 1] ? chunks[c - 1].ix.map(i => segs[i].text).join(' ').slice(-400) : '', next = chunks[c + 1] ? chunks[c + 1].ix.map(i => segs[i].text).join(' ').slice(0, 400) : '';
      const pid = prevIds[ch_.voice] || (prevIds[ch_.voice] = []);
      const r = await tts(text, ch_.voice, prev, next, pid.slice(-3)); if (r.requestId) pid.push(r.requestId);
      const p = fp(id, 'ses', `${stamp()}-${c + 1}.mp3`); await storage.upload(p, r.audio, 'audio/mpeg');
      const al = r.alignment, st = al.character_start_times_seconds.map(Number), en = al.character_end_times_seconds.map(Number);
      const s0 = st[0] || 0, s1 = en[en.length - 1] || 0.5, exact = al.characters.length === text.length;
      const at = pos => exact ? st[Math.min(st.length - 1, Math.max(0, pos))] : s0 + (s1 - s0) * pos / Math.max(1, text.length);
      const t0 = +(cursor - s0).toFixed(3);
      clips.push({ path: p, t0, start: +(t0 + s0).toFixed(3), end: +(t0 + s1).toFixed(3), voice: ch_.voice });
      ch_.ix.forEach((i, j) => {
        const g = segs[i], ws = g.map.map(m => [String(m.word).replace(/["“”«»]/g, ''), at(offs[j] + m.start)]).filter(w => w[0]);
        const endPos = offs[j] + g.text.length - 1, sEnd = exact ? en[Math.min(en.length - 1, endPos)] : at(endPos + 1);
        ws.forEach((w, q) => scenesV[g.k].words.push([w[0], +(t0 + w[1]).toFixed(3), +(t0 + (ws[q + 1] ? ws[q + 1][1] - 0.02 : sEnd)).toFixed(3), g.who]));
      });
      cursor = t0 + s1 + (chunks[c + 1] && chunks[c + 1].voice !== ch_.voice ? 0.3 : 0.35);
    }
    scenesV.forEach((v, k) => { if (v.words.length) { v.start = v.words[0][1]; v.end = v.words[v.words.length - 1][2]; } else { const p = scenesV[k - 1]; v.start = v.end = p && p.end != null ? p.end : 0.15; } });
    const sec = +(clips[clips.length - 1].end + 0.9).toFixed(2);
    await setE(id, { voice: { v: 2, clips, scenes: scenesV, voice_id: narr, voices: cv, sec, chars: segs.reduce((a, g) => a + g.text.length, 0), at: now() }, stage: 'render' });
  }

  /* ---------- görseller: Wikimedia Commons'tan lisanslı gerçek fotoğraf ya da yapay zekâ teknik çizim ---------- */
  const UA = 'EgitimStudyosu/1.0 (YouTube Studio; educational videos)';
  const needsImg = x => x.tur === 'foto' || x.type === 'gorsel' || (x.type === 'madde' && x.visual === 'gorsel');
  const stripHtml = h => String(h || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/\s+/g, ' ').trim();
  async function commonsFind(q, used, en = 1280) {
    const u = 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', generator: 'search', gsrsearch: q + ' filetype:bitmap', gsrnamespace: '6', gsrlimit: '15', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(en) });
    const r = await fetch(u, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error('Commons araması: HTTP ' + r.status);
    const pages = Object.values(((await r.json()).query || {}).pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
    for (const pg of pages) {
      const ii = pg.imageinfo && pg.imageinfo[0]; if (!ii || !/jpeg|png/.test(ii.mime || '') || (ii.width || 0) < 700 || used.has(pg.title)) continue;
      const md = ii.extmetadata || {}, lic = (md.LicenseShortName && md.LicenseShortName.value) || '';
      if (!lic || /fair use|non-free|copyright/i.test(lic)) continue;
      return { url: ii.thumburl || ii.url, credit: { title: pg.title.replace(/^File:/, ''), author: stripHtml(md.Artist && md.Artist.value).slice(0, 200) || 'Wikimedia Commons', license: lic.slice(0, 60), page: ii.descriptionurl } };
    }
    return null;
  }
  async function aiImage(prompt, quality, tarz, haber) {
    if (!sinema) throw new Error('Görsel üretimi hazır değil (Sinema modülü yüklenmedi)');
    const st = TZ.BY[tarz] && tarz !== 'varsayilan' ? TZ.BY[tarz].prompt : '';
    const P = `${prompt}. ${st ? st + ', centered subject' : 'Clean technical illustration, cutaway / exploded view style, high detail, dark charcoal background, dramatic rim light, centered subject'}. No text, no letters, no numbers, no labels, no logos, no watermark.`;
    const HP = `${prompt}. Vertical editorial photo illustration, cinematic natural light, realistic, no recognizable people, no text, no letters, no logos, no watermark.`;
    const r = quality === 'fal' ? await sinema.textToImage(haber ? HP : P, haber ? '9:16' : '1:1') : await sinema.freeImage(haber ? HP : P, haber ? '9:16' : '1:1');
    if (/^data:/.test(r.url)) return Buffer.from(r.url.split(',')[1], 'base64');
    const g = await fetch(r.url); if (!g.ok) throw new Error('Çizim indirilemedi: HTTP ' + g.status); return Buffer.from(await g.arrayBuffer());
  }
  async function imagesStage(id, only) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id); const quality = (ch.data || {}).visuals || 'ucretsiz';
    if (quality === 'yok') return;
    const scenes = JSON.parse(JSON.stringify(ep.script.scenes)); const used = new Set(scenes.map(x => x.image && x.image.credit && x.image.credit.title).filter(Boolean));
    const todo = scenes.map((x, k) => k).filter(k => needsImg(scenes[k]) && scenes[k].image && !scenes[k].image.path && (only == null || only === k));
    let n = 0, fails = [];
    for (const k of todo) {
      const im = scenes[k].image; n++;
      await setE(id, { progress: `Görseller hazırlanıyor ${n}/${todo.length}: ${im.src === 'foto' ? 'Wikimedia Commons fotoğrafı' : 'teknik çizim'}…` });
      let buf = null, credit = null, kind = null;
      try {
        if (im.src === 'foto' && im.q) {
          const f = await commonsFind(im.q, used, isHaber(ch) ? 1920 : 1280).catch(e => { console.error('Commons', e.message); return null; });
          if (f) { const r = await fetch(f.url, { headers: { 'User-Agent': UA } }); if (r.ok) { buf = Buffer.from(await r.arrayBuffer()); credit = f.credit; kind = 'foto'; used.add(f.credit.title); } }
        }
        // haberde gerçek konu için yapay görsel uydurulmaz: yalnız genel tarif (prompt_en) varsa üretilir, ekranda "Temsilî görsel" yazar
        if (!buf && isHaber(ch) && !im.prompt_en) throw new Error('fotoğraf bulunamadı');
        if (!buf) { buf = await aiImage(im.prompt_en || im.q || scenes[k].title || scenes[k].say, quality, (ch.data || {}).tarz, isHaber(ch)); kind = 'cizim'; }
      } catch (e) { fails.push(`${k + 1}. sahne: ${e.message}`); continue; }
      const path = fp(id, 'gorsel', `${stamp()}-${k + 1}.jpg`); await storage.upload(path, buf, 'image/jpeg');
      scenes[k].image = { ...im, path, credit, kind };
      const cur = await oneE(id); const sc2 = cur.script.scenes.slice(); if (sc2[k]) sc2[k] = { ...sc2[k], image: scenes[k].image };
      await setE(id, { script: { ...cur.script, scenes: sc2 } });
    }
    if (fails.length && isHaber(ch)) { console.error('Haber görselleri:', fails.join(' · ')); return; }
    if (fails.length && fails.length === todo.length) throw new Error('Görseller hazırlanamadı: ' + fails.slice(0, 3).join(' · '));
  }

  /* ---------- video: GitHub Actions'ta kukla render'ı (hareketli yazı modu) ---------- */
  // aynı içerikli çizim işi hâlâ sürüyorsa ona bağlanılır, bittiyse sonucu alınır: uzun çizim boşa gitmez, iki kez yapılmaz
  const CIZIM_DK = 145, izOf = m => { const f = x => Array.isArray(x) ? x.map(f) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, f(x[k])])) : typeof x === 'string' && /^https?:/.test(x) ? x.split('?')[0].split(/\/|%2F/i).pop() : x; const { uploads, ...o } = m || {}; return crypto.createHash('sha1').update(JSON.stringify(f(JSON.parse(JSON.stringify(o))))).digest('hex'); };
  async function eskiIs(id, manifest) {
    const T = (await db.select('gen_tasks', `kind=eq.youtube_video&status=in.(queued,running,done)&order=created_at.desc&limit=12&select=id,status,meta,created_at,results,consumed`)).filter(t => t.meta && t.meta.youtube_id === id && !t.consumed && (t.status === 'done' ? t.results && t.results[0] : Date.now() - new Date(t.created_at) < CIZIM_DK * 60e3)); T.sort((a, b) => (b.status === 'done') - (a.status === 'done'));
    const iz = izOf(manifest); for (const t of T.slice(0, 4)) { const x = await db.one('gen_tasks', `id=eq.${t.id}&select=id,items,created_at`); if (x && x.items && izOf(x.items[0]) === iz) return x; } return null;
  }
  async function runRender(id, manifest) {
    const token = crypto.randomBytes(24).toString('hex'), eski = await eskiIs(id, manifest).catch(e => { console.error('Eski çizim aranamadı:', e.message); return null; });
    const task = eski || await db.insert('gen_tasks', { project_id: null, kind: 'youtube_video', items: [manifest], token, meta: { youtube_id: id } });
    if (!eski) try { await dispatch('kukla.yml', { task_id: task.id, token }); }
    catch (e) { await db.update('gen_tasks', `id=eq.${task.id}`, { status: 'failed', error: e.message.slice(0, 500), consumed: true }).catch(() => {}); throw e; }
    await setE(id, { progress: eski ? 'Daha önce başlayan çizim alınıyor…' : 'Video çiziliyor: GitHub Actions\'ta sıraya alındı…' });
    const t0 = eski ? +new Date(eski.created_at) : Date.now();
    while (eski || Date.now() - t0 < CIZIM_DK * 60 * 1000) {
      await sleep(eski ? 1500 : 6000);
      const t = await db.one('gen_tasks', `id=eq.${task.id}&select=status,results,error,progress`);
      if (t.status === 'running') await setE(id, { progress: 'Video çiziliyor…' + (t.progress && t.progress.total ? ` %${Math.round(100 * t.progress.done / t.progress.total)}` : ' (kurulum)') });
      if (t.status === 'done') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); return (t.results && t.results[0]) || {}; }
      if (t.status === 'failed') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); throw new Error('Video çizilemedi: ' + (t.error || '')); }
      if (eski && Date.now() - t0 > CIZIM_DK * 60e3) break;
      if (t.status === 'queued' && Date.now() - t0 > 12 * 60 * 1000) throw new Error('Render 12 dakikada başlamadı (GitHub Actions kuyruğu). "Tekrar dene"ye basın.');
    }
    throw new Error(`Video ${CIZIM_DK} dakikada bitmedi. "Tekrar dene"ye basın; çizim bu arada bittiyse hazır video alınır.`);
  }
  async function renderStage(id) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id); const d = ch.data || {};
    const hs = await podcastHosts(); const h = hs[+d.host || 0];
    const spec = K.clean((h && h.kukla) || K.sample(0));
    const V = ep.voice;
    const SV = V.scenes || V.clips;   // v2: tek parça anlatım + sahne zamanları; eski kayıtlar: sahne başına parça
    const scenes = await Promise.all(ep.script.scenes.map(async (s, k) => ({ ...s, image_url: s.image && s.image.path ? await urlOf(s.image.path, 8) : null, t0: k === 0 ? 0 : +Math.max(0, SV[k].start - 0.12).toFixed(3), line: k })));
    const uploads = { dikey: { video: await storage.uploadTarget(fp(id, `video-${stamp()}.mp4`)), cover: await storage.uploadTarget(fp(id, `kapak-${stamp()}.jpg`)) } };
    if (isHaber(ch)) return haberRender(id, ep, ch, d, V, uploads);
    if (isTeknik(ch)) return teknikRender(id, ep, ch, d, V, uploads);
    if (isYapi(ch)) return yapiRender(id, ep, ch, d, V, uploads);
    if (isMasal(ch)) {   // kıssa: Claude'un tasarladığı SVG karakterler/mekânlar, sahne planı seslendirme zamanına oturur
      if (!ep.script.masal) throw new Error('Çizim tasarımı yok: "Tasarımı yeniden yap" deyin');
      if (d.music !== false && !ep.opts.music_path && process.env.ELEVENLABS_API_KEY) {   // fon müziği: ElevenLabs Music, hikâye süresi kadar (hata olursa müziksiz devam)
        try {
          await setE(id, { progress: 'Fon müziği besteleniyor (ElevenLabs)…' });
          // anlatıcısız filmde müzik hikâyeyi taşır: sahne sahne duygu yayı zaman damgalarıyla tarif edilir
          const yay = (ep.script.muzik_yay || []).map(x => { const sv = (V.scenes || [])[x.sahne]; return sv ? `${Math.round(sv.start)}s: ${x.his}` : null; }).filter(Boolean);
          const mprompt = (ep.script.music || 'cinematic emotional orchestral score, instrumental') + (yay.length ? `. Cinematic short film score following this timeline: ${yay.join('; ')}. Clear dynamic changes at those moments, instrumental, no vocals.` : '');
          const r = await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: mprompt.slice(0, 2000), music_length_ms: Math.max(10000, Math.min(300000, Math.round((V.sec + 4) * 1000))), force_instrumental: true }) });
          if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
          const mp = fp(id, 'ses', `muzik-${stamp()}.mp3`); await storage.upload(mp, Buffer.from(await r.arrayBuffer()), 'audio/mpeg');
          ep.opts = { ...ep.opts, music_path: mp }; await setE(id, { opts: ep.opts });
        } catch (e) { console.error('Masal müziği üretilemedi:', e.message); }
      }
      // ses efektleri: ElevenLabs Sound Effects; aynı tarif için bir kez üretilir, sahnede saklanır
      if (d.sfx !== false && process.env.ELEVENLABS_API_KEY && ep.script.scenes.some(s => s.efekt && !(s.efekt_path && s.efekt_for === s.efekt))) {
        const scs = ep.script.scenes.slice(); let n = 0;
        for (const [k, s] of scs.entries()) {
          if (!s.efekt || (s.efekt_path && s.efekt_for === s.efekt)) continue;
          await setE(id, { progress: `Ses efektleri (ElevenLabs) ${++n}…` });
          try {
            const r = await fetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: s.efekt, duration_seconds: Math.max(0.5, Math.min(6, +s.efekt_sure || 2)), prompt_influence: 0.45 }) });
            if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 160));
            const pth = fp(id, 'ses', `efekt-${k + 1}-${stamp()}.mp3`); await storage.upload(pth, Buffer.from(await r.arrayBuffer()), 'audio/mpeg');
            if (s.efekt_path) storage.remove([s.efekt_path]).catch(() => {});
            scs[k] = { ...s, efekt_path: pth, efekt_for: s.efekt };
          } catch (e) { console.error('Ses efekti üretilemedi:', s.efekt, e.message); }
        }
        ep.script = { ...ep.script, scenes: scs }; await setE(id, { script: ep.script });
      }
      const sfx = await Promise.all(ep.script.scenes.map(async (s, k) => s.efekt_path && s.efekt_for === s.efekt ? { sahne: k, url: await urlOf(s.efekt_path, 8), sure: s.efekt_sure || 2, vol: 0.55 } : null)).then(a => a.filter(Boolean));
      const yatay = d.masal_format === 'yatay', fk = yatay ? 'yatay' : 'dikey';
      if (yatay) uploads.yatay = uploads.dikey;
      uploads.kontrol = await storage.uploadTarget(fp(id, `denetim-${stamp()}.jpg`));
      const vurgu = ep.script.scenes.map(s => (s.vurgu_kelime || []).map(w => String(w).toLocaleLowerCase('tr')));
      const sessiz = d.masal_anlatim === 'anlatimsiz';
      const manifest = { bitis: d.bitis || (d.masal_gorunum === 'cizgi' ? 'hafif' : 'sinematik'), format: fk, sec: +(V.sec + (sessiz ? 1.2 : 3.2)).toFixed(2), captions: !sessiz && ep.opts.captions !== false, sfx, ...(sessiz ? { sessiz: true } : {}),
        audio_clips: await Promise.all(V.clips.map(async c => ({ url: await urlOf(c.path, 8), t0: c.t0 }))),
        timeline: SV.map(c => ({ h: 0, t0: c.start, t1: c.end, w: c.words })),
        music: d.music === false ? null : { prompt: ep.script.music || 'gentle emotional storytelling piano and soft strings, instrumental', path: ep.opts.music_path || null, url: ep.opts.music_path ? await urlOf(ep.opts.music_path, 8) : null },
        masal: { ...ep.script.masal, yonetmen: d.yonetmen !== false, gorunum: d.masal_gorunum === 'cizgi' ? 'cizgi' : 'sinematik', bant: yatay && d.masal_bant !== false && d.masal_gorunum !== 'cizgi',
          ...(sessiz ? { anlatimsiz: true, altyazi: false, acilis: ep.script.acilis ? { ...ep.script.acilis, t0: .8, t1: 4.6 } : null, son_soz: ep.script.son_soz ? { metin: ep.script.son_soz } : null } : {}), vurgu, baslik: ep.script.title || ep.title || '', dil: langOf(ch, ep.script), kapanis: { kanal: d.handle || '', seri: d.series || '' }, scenes: ep.script.scenes.map((s, k) => ({ t0: k === 0 ? 0 : +Math.max(0, SV[k].start - 0.12).toFixed(3) })) },
        tight: d.tempo === 'dogal' ? null : { gap: 0.26, speed: d.tempo === 'hizli' ? 1.07 : 1 }, uploads };
      const res = await runRender(id, manifest); const old = ep.video && ep.video.files; const r = res[fk] || {};
      if (old && old.video) storage.remove([old.video, old.cover, old.kontrol].filter(Boolean)).catch(() => {});
      await setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb, kontrol: r.kontrol || null }, at: now() }, stage: 'done' });
      if (r.kontrol && d.qc !== false) await masalDenetim(id).catch(e => console.error('Masal denetimi:', e.message));
      return;
    }
    if (isMek(ch)) {   // 3D mekanizma: three.js sahnesi (render/mek3d), adımlar seslendirme zamanına oturur
      const manifest = { format: 'dikey', sec: V.sec, captions: ep.opts.captions !== false,
        audio_clips: await Promise.all(V.clips.map(async c => ({ url: await urlOf(c.path, 8), t0: c.t0 }))),
        timeline: SV.map(c => ({ h: 0, t0: c.start, t1: c.end, w: c.words })),
        mek: { rig: ep.script.rig || 'motor', duzenek: ep.script.duzenek || null, handle: d.handle || '', scenes: ep.script.scenes.map((s, k) => ({ ...s, t0: k === 0 ? 0 : +Math.max(0, SV[k].start - 0.12).toFixed(3) })) },
        tight: d.tempo === 'dogal' ? null : { gap: 0.26, speed: d.tempo === 'hizli' ? 1.07 : 1 }, uploads };
      const res = await runRender(id, manifest); const old = ep.video && ep.video.files; const r = res.dikey || {};
      if (old && old.video) storage.remove([old.video, old.cover].filter(Boolean)).catch(() => {});
      return setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb }, at: now() }, stage: 'done' });
    }
    const manifest = {
      format: 'dikey', sec: V.sec, captions: ep.opts.captions !== false,
      audio_clips: await Promise.all(V.clips.map(async c => ({ url: await urlOf(c.path, 8), t0: c.t0 }))),
      timeline: SV.map(c => ({ h: 0, t0: c.start, t1: c.end, w: c.words })),
      hosts: [{ name: (h && h.name) || 'Sunucu', spec, head_url: spec.head_mode === 'foto' && spec.photo_head ? await urlOf(spec.photo_head.path, 8) : null }],
      bitis: d.bitis || 'hafif', motion: { yonetmen: d.yonetmen !== false, gecis: d.gecis || 'yumusak', abone: !!d.abone, ilerleme: !!d.ilerleme, lang: langOf(ch, ep.script), theme: d.theme || 'kirmizi', tarz: d.tarz === 'ozel' && d.tarz_ozel ? d.tarz_ozel : TZ.valid(d.tarz), day: d.series && ep.day ? ep.day : null, total: d.series && +d.series_total ? +d.series_total : null, pill: !!d.cta_pill, cta_word: d.cta_word || '', series: d.series || '', handle: d.handle || '', avatar: d.avatar !== false, scenes }, tight: d.tempo === 'dogal' ? null : { gap: 0.26, speed: d.tempo === 'hizli' ? 1.07 : 1 },
      uploads,
    };
    if (d.qc !== false) uploads.kontrol = await storage.uploadTarget(fp(id, `denetim-${stamp()}.jpg`));
    const res = await runRender(id, manifest);
    const old = ep.video && ep.video.files; const r = res.dikey || {};
    if (old && old.video) storage.remove([old.video, old.cover, old.kontrol].filter(Boolean)).catch(() => {});
    await setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb, kontrol: r.kontrol || null }, at: now() }, stage: 'done' });
    if (r.kontrol && d.qc !== false) await masalDenetim(id).catch(e => console.error('Video denetimi:', e.message));
  }
  /* ---------- SKEÇ kanalları: bölüm Podcast modülünde (format 'skec') yazılır, seslendirilir ve kukla hikâye videosu olur ---------- */
  const isSkec = ch => ((ch && ch.data) || {}).style === 'skec';
  const isMek = ch => ((ch && ch.data) || {}).style === 'mek3d';
  const isHaber = ch => ((ch && ch.data) || {}).style === 'haber';
  const isTeknik = ch => ((ch && ch.data) || {}).style === 'teknik';
  const isYapi = ch => ((ch && ch.data) || {}).style === 'yapi';
  const isFilm = ch => ((ch && ch.data) || {}).style === 'film';
  const isMasal = ch => ((ch && ch.data) || {}).style === 'masal';
  const BT = mkButce(db);
  const isKurgu = ch => ((ch && ch.data) || {}).style === 'kurgu';
  const POD = 'podcast_projects';
  const podOne = pid => db.one(POD, `id=eq.${q(pid)}`).catch(() => null);
  async function podCall(pid, body) { const r = await podcast.call('POST', '/api/podcast/projects/:id/action', { id: pid }, body); if (r.code !== 200) throw new Error((r.body && r.body.error) || 'Podcast işlemi başarısız'); }
  async function podWait(id, pid, label) {   // podcast işi bitene kadar ilerlemeyi YouTube bölümüne yansıt
    const t0 = Date.now(); await sleep(1500);
    while (Date.now() - t0 < 90 * 60e3) {
      const p = await podOne(pid); if (!p) throw new Error('Bağlı skeç projesi silinmiş');
      if (p.status === 'error') throw new Error(p.error || 'Skeç işi başarısız');
      if (p.status !== 'working') return p;
      await setE(id, { progress: (label ? label + ' · ' : '') + (p.progress || '') }).catch(() => {});
      await sleep(5000);
    }
    throw new Error('İş 90 dakikada bitmedi');
  }
  const SKJOBS = new Set();
  function skecRun(id, what, label) {   // uzun bekleme: YouTube iş sırasını tutmaz
    if (SKJOBS.has(id)) return; SKJOBS.add(id);
    setE(id, { status: 'working', error: null, progress: label }).catch(() => {});
    (async () => {
      try {
        const ep = await oneE(id); const ch = await oneC(ep.channel_id); const pid = ep.opts.pod; const d = ch.data || {};
        if (what === 'script') {
          const p = await podWait(id, pid, 'Claude skeçi yazıyor');
          await setE(id, { stage: p.script ? 'review' : 'script', title: (p.script && p.script.title) || ep.title, voice: null });
        } else {
          let p = await podOne(pid);
          if (!p.audio || !p.audio.path || p.stage === 'review' || p.stage === 'voice') {
            await setE(id, { stage: 'voice', progress: 'Seslendirme (ElevenLabs, her karakter kendi sesiyle)…' });
            await podCall(pid, { action: 'voice' }); p = await podWait(id, pid, 'Seslendirme');
          }
          await setE(id, { stage: 'render', progress: 'Kukla sahneleri planlanıyor…' });
          await podCall(pid, { action: 'video', theme: 'kukla', kukla_mode: 'hikaye', kukla_format: 'dikey', kukla_cap: d.capstyle === 'cumle' ? 'cumle' : 'kelime', kukla_tarz: TZ.BY[d.tarz] && TZ.BY[d.tarz].kukla ? d.tarz : 'varsayilan', kukla_bg: 'otomatik', kukla_new: d.visuals === 'fal' ? 'fal' : d.visuals === 'yok' ? 'yok' : 'ucretsiz', captions: ep.opts.captions !== false, replan: what === 'replan' });
          p = await podWait(id, pid, 'Video');
          const f = p.video && p.video.files && p.video.files.dikey; if (!f || !f.video) throw new Error('Video dosyası oluşmadı');
          await setE(id, { video: { files: { video: f.video, cover: f.cover, mb: f.mb }, pod: true, at: now() }, stage: 'done', voice: { pod: true, sec: p.audio && p.audio.sec } });
        }
        await setE(id, { status: 'idle', progress: null });
      } catch (e) { console.error('YouTube skeç', id, e); await setE(id, { status: 'error', error: String(e.message || e).slice(0, 900), progress: null }).catch(() => {}); }
      finally { SKJOBS.delete(id); }
    })();
  }
  async function skecCreate(ch, ep, b) {
    const d = ch.data || {}; const cast = (Array.isArray(d.cast) && d.cast.length ? d.cast : [+d.host || 0]).slice(0, 5);
    const notes = [`Bu bir YouTube Shorts SKEÇİ (dikey, kukla animasyon). Hedef süre ≈ ${ep.opts.seconds} saniye: buna göre kısa tut (≈ ${Math.round(ep.opts.seconds * 2.4)} kelime).`,
      d.nis && 'Kanalın konusu: ' + d.nis, d.audience && 'Hedef izleyici: ' + d.audience, d.series && `Seri: "${d.series}"${ep.day ? ', bölüm ' + ep.day : ''}.`,
      ep.opts.hook && 'Açılış önerisi (güçlendirerek kullan): ' + ep.opts.hook, d.facts && 'Kanal sahibinin gerçek bilgileri (yalnızca bunları kesin bilgi olarak kullan):\n' + d.facts,
      d.cta_text && 'Son cümleden sonra kısa kapanış çağrısı: ' + d.cta_text, d.notes && 'Kanal notları: ' + d.notes, ep.opts.notes && 'Bu bölüm için: ' + ep.opts.notes].filter(Boolean).join('\n');
    const r = await podcast.call('POST', '/api/podcast/projects', {}, { format: 'skec', mode: 'konu', lang: d.lang || 'tr', cast, topic: ep.topic, minutes: Math.max(1, Math.min(10, Math.round(ep.opts.seconds / 60) || 1)), notes, web: ep.opts.web, show: (d.series || ch.name).slice(0, 80), episode: ep.day ? String(ep.day) : '' });
    if (r.code !== 200) throw new Error((r.body && r.body.error) || 'Skeç başlatılamadı');
    return r.body.id;
  }

  /* ---------- YER TANITIMI kanalları: kullanıcının klipleri (drone/telefon) + anlatım + harita ---------- */
  const isYer = ch => ((ch && ch.data) || {}).style === 'yer';
  let FFOK = null; const hasFF = () => FFOK == null ? (FFOK = spawnSync('ffmpeg', ['-version'], { timeout: 10000 }).status === 0) : FFOK;
  const runFF = (args, ms = 180000) => new Promise((ok, bad) => { const pr = spawn('ffmpeg', args); const out = [], err = []; const tm = setTimeout(() => { pr.kill('SIGKILL'); bad(new Error('ffmpeg zaman aşımı')); }, ms);
    pr.stdout.on('data', d => out.push(d)); pr.stderr.on('data', d => err.push(d)); pr.on('error', e => { clearTimeout(tm); bad(e); });
    pr.on('close', c => { clearTimeout(tm); c === 0 ? ok(Buffer.concat(out)) : bad(new Error('ffmpeg: ' + Buffer.concat(err).toString().slice(-300))); }); });
  const probe = url => new Promise(ok => { const pr = spawn('ffmpeg', ['-hide_banner', '-i', url]); let e = ''; pr.stderr.on('data', d => e += d); pr.on('error', () => ok({})); pr.on('close', () => {
    const d = e.match(/Duration: (\d+):(\d+):([\d.]+)/), v = e.match(/Video:.*?(\d{2,5})x(\d{2,5})/); ok({ sec: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, w: v ? +v[1] : 0, h: v ? +v[2] : 0 }); }); });
  // klipleri incele: süre + 3 karelik şerit (Claude hangi klipte ne olduğunu görür)
  async function clipsPrepare(id) {
    const ep = await oneE(id); const clips = (ep.opts.clips || []).slice();
    if (!clips.some(c => !c.thumb)) return clips;
    if (!hasFF()) throw new Error('Sunucuda ffmpeg yok; klipler incelenemedi (birkaç dakika içinde otomatik kurulur, sonra "Tekrar dene").');
    for (const [k, c] of clips.entries()) {
      if (c.thumb) continue;
      await setE(id, { progress: `Klipler inceleniyor ${k + 1}/${clips.length}: süre ve kareler…` });
      const url = await urlOf(c.path, 2); const info = await probe(url);
      if (!info.sec) { c.bad = 'Video okunamadı (MP4/MOV, H.264 ya da HEVC yükleyin)'; continue; }
      Object.assign(c, { sec: +info.sec.toFixed(2), w: info.w, h: info.h });
      const ts = [0.15, 0.5, 0.85].map(x => (info.sec * x).toFixed(2));
      try {
        const buf = await runFF(['-v', 'error', ...ts.flatMap(t => ['-ss', t, '-i', url]), '-filter_complex', '[0:v]scale=-2:360[a];[1:v]scale=-2:360[b];[2:v]scale=-2:360[c];[a][b][c]hstack=3', '-frames:v', '1', '-q:v', '5', '-f', 'image2', 'pipe:1']);
        c.thumb = await storage.upload(fp(id, 'klip', `${c.id}-${stamp()}.jpg`), buf, 'image/jpeg');
      } catch (e) { console.error('Klip karesi', c.id, e.message); c.bad = 'Kare çıkarılamadı'; }
      await setE(id, { opts: { ...ep.opts, clips } });
    }
    const ok = clips.filter(c => c.thumb); if (!ok.length) throw new Error('Kliplerden kare çıkarılamadı. Videoları MP4 (H.264) olarak yükleyin.');
    return clips;
  }
  async function yerScript(id, feedback) {
    const clips = (await clipsPrepare(id)).filter(c => c.thumb);
    const ep = await oneE(id); const ch = await oneC(ep.channel_id);
    const prevs = (await db.select(TE, `channel_id=eq.${q(ep.channel_id)}&day=lt.${ep.day || 0}&order=day.desc&limit=6&select=day,title,topic`));
    await setE(id, { progress: feedback ? 'Claude senaryoyu düzeltiyor…' : 'Claude kliplere bakıyor, yeri araştırıyor ve anlatımı yazıyor (2–6 dk)…' });
    const imgs = await Promise.all(clips.map(c => storage.signedUrl(c.thumb, 3 * 3600)));
    const j = await claude({ system: GZ.GEZI_SYSTEM, user: GZ.geziPrompt(ch, ep, prevs, clips, feedback, ep.script), images: imgs, web: true, max_turns: 30, timeout_min: 40 }, 'Senaryo');
    const script = GZ.normalize(j, clips);
    await setE(id, { script, title: script.title || ep.title, stage: 'review', voice: null });
  }
  // harita sahneleri için OSM verisi (önbellekli)
  async function geoStage(id) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id); const sc = ep.script.scenes;
    const need = sc.map((x, k) => [x, k]).filter(([x]) => x.ov.type === 'harita' && (!x.geo || x.geo.v !== GZ.GEO_V)); if (!need.length) return;
    const cr = await db.one('settings', 'key=eq.geo_cache').catch(() => null); const cache = new Map(Object.entries((cr && cr.value) || {}));
    const mapData = GZ.makeGeo(cache); const country = { tr: 'Türkiye', en: 'Türkiye' }[(ch.data || {}).lang] || (ch.data || {}).country || 'Türkiye';
    const sc2 = sc.slice(); const errs = [];
    for (const [x, k] of need) {
      await setE(id, { progress: `Harita verisi (OpenStreetMap): sahne ${k + 1}…` });
      try { sc2[k] = { ...x, geo: await mapData(x.ov.map, (ch.data || {}).country || country) }; if (sc2[k].geo.warn) errs.push(`Sahne ${k + 1}: ${sc2[k].geo.warn}`); }
      catch (e) { errs.push(`Sahne ${k + 1}: ${e.message}`); console.error('Harita', k + 1, e.message); }
    }
    const obj = Object.fromEntries([...cache.entries()].slice(-400));
    if (cr) await db.update('settings', 'key=eq.geo_cache', { value: obj, updated_at: now() }).catch(() => {}); else await db.insert('settings', { key: 'geo_cache', value: obj }).catch(() => {});
    await setE(id, { script: { ...ep.script, scenes: sc2, geo_errors: errs } });
  }
  async function yerRender(id) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id); const d = ch.data || {}; const V = ep.voice; const SV = V.scenes;
    const clips = (ep.opts.clips || []).filter(c => c.thumb);
    const used = new Set(ep.script.scenes.map(x => x.clip).filter(Boolean));
    const urls = {}; for (const c of clips) if (used.has(c.id)) urls[c.id] = await urlOf(c.path, 8);
    const scenes = ep.script.scenes.map((x, k) => ({ clip: x.ov.type === 'harita' ? null : x.clip, cin: x.cin, vurgu: x.vurgu, ov: x.ov, geo: x.geo || null, t0: k === 0 ? 0 : +Math.max(0, SV[k].start - 0.1).toFixed(3) }));
    const uploads = { dikey: { video: await storage.uploadTarget(fp(id, `video-${stamp()}.mp4`)), cover: await storage.uploadTarget(fp(id, `kapak-${stamp()}.jpg`)) } };
    const manifest = { format: 'dikey', sec: V.sec, captions: ep.opts.captions !== false, hosts: [],
      audio_clips: await Promise.all(V.clips.map(async c => ({ url: await urlOf(c.path, 8), t0: c.t0 }))),
      timeline: SV.map(c => ({ h: 0, t0: c.start, t1: c.end, w: c.words })),
      gezi: { lang: langOf(ch, ep.script), day: d.series && ep.day ? ep.day : null, series: d.series || '', handle: d.handle || '', clips: urls, secs: Object.fromEntries(clips.map(c => [c.id, c.sec])), scenes }, uploads };
    const res = await runRender(id, manifest);
    const old = ep.video && ep.video.files; const r = res.dikey || {};
    if (old && old.video) storage.remove([old.video, old.cover].filter(Boolean)).catch(() => {});
    await setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb }, at: now() }, stage: 'done' });
  }
  async function yerProduce(id) {
    await geoStage(id); const ep = await oneE(id);
    if (!ep.voice || ep.stage === 'voice') { await setE(id, { stage: 'voice' }); await voiceStage(id); }
    await setE(id, { stage: 'render' }); await yerRender(id);
  }

  async function produce(id) { const pch = await oneC((await oneE(id)).channel_id); await BT.kapi(await oneE(id), pch, 'uret', setE); if (isFilm(pch)) return filmRender(id); if (isYer(pch)) return yerProduce(id); if (isKurgu(pch)) return kurguRender(id); await imagesStage(id); const ep = await oneE(id); if (!ep.voice || ep.stage === 'voice') { await setE(id, { stage: 'voice' }); await voiceStage(id); } await renderStage(id); }

  /* ---------- istatistik: YouTube Data API (anahtar) + Analytics (Google hesabı bağlıysa) ---------- */
  async function accessToken(chId) {
    const k = await keys(); const rt = k.tokens && k.tokens[chId]; if (!rt || !k.client_id || !k.client_secret) return null;
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: k.client_id, client_secret: k.client_secret, refresh_token: rt, grant_type: 'refresh_token' }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('Google bağlantısı yenilenemedi (' + (j.error_description || j.error || r.status) + '); kanalı yeniden bağlayın');
    return j.access_token;
  }
  async function gapi(url, token, key) {
    const u = new URL(url); if (!token && key) u.searchParams.set('key', key);
    const r = await fetch(u, { headers: token ? { Authorization: 'Bearer ' + token } : {} }); const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error('YouTube API: ' + ((j.error && j.error.message) || r.status)); e.status = r.status; throw e; }
    return j;
  }
  async function statsStage(id) {
    const ch = await oneC(id); const d = ch.data || {}; const k = await keys();
    const token = await accessToken(id).catch(e => { throw e; }); const key = k.api_key;
    if (!token && !key) throw new Error('İstatistik için YouTube ayarlarına bir YouTube Data API anahtarı girin ya da kanalı Google hesabıyla bağlayın.');
    await setC(id, { progress: 'YouTube istatistikleri alınıyor…' });
    const B = 'https://www.googleapis.com/youtube/v3/';
    let cq = token && !d.yt_channel ? 'mine=true' : /^UC[\w-]{20,}$/.test(d.yt_channel || '') ? 'id=' + d.yt_channel : d.yt_channel ? 'forHandle=' + encodeURIComponent(String(d.yt_channel).replace(/^@?/, '@')) : null;
    if (!cq) throw new Error('Kanal ayarlarına YouTube kanal adresini ya da @kullanıcı adını girin.');
    const cj = await gapi(`${B}channels?part=snippet,statistics,contentDetails&${cq}`, token, key);
    const c = cj.items && cj.items[0]; if (!c) throw new Error('YouTube kanalı bulunamadı (@kullanıcı adını ya da UC… kimliğini kontrol edin)');
    const up = c.contentDetails.relatedPlaylists.uploads;
    const pl = await gapi(`${B}playlistItems?part=contentDetails&maxResults=30&playlistId=${up}`, token, key);
    const ids = (pl.items || []).map(x => x.contentDetails.videoId).join(',');
    const vj = ids ? await gapi(`${B}videos?part=snippet,statistics,contentDetails&id=${ids}`, token, key) : { items: [] };
    const sec = iso => { const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || []; return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0); };
    const videos = (vj.items || []).map(v => ({ id: v.id, title: v.snippet.title, at: v.snippet.publishedAt, thumb: (v.snippet.thumbnails.medium || v.snippet.thumbnails.default || {}).url, sec: sec(v.contentDetails.duration), views: +v.statistics.viewCount || 0, likes: +v.statistics.likeCount || 0, comments: +v.statistics.commentCount || 0 }));
    const stats = { id: c.id, title: c.snippet.title, handle: c.snippet.customUrl || '', thumb: (c.snippet.thumbnails.default || {}).url, subs: +c.statistics.subscriberCount || 0, hidden_subs: !!c.statistics.hiddenSubscriberCount, views: +c.statistics.viewCount || 0, videos_n: +c.statistics.videoCount || 0, videos, at: now(), oauth: !!token };
    if (token) {   // son 28 gün günlük: izlenme, izlenme süresi, abone, gelir (para kazanma açıksa)
      const end = new Date(Date.now() - 864e5).toISOString().slice(0, 10), startD = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
      const A = 'https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&dimensions=day&sort=day&startDate=' + startD + '&endDate=' + end + '&metrics=';
      let rep, money = true;
      try { rep = await gapi(A + 'views,estimatedMinutesWatched,subscribersGained,subscribersLost,estimatedRevenue', token); }
      catch (e) { money = false; rep = await gapi(A + 'views,estimatedMinutesWatched,subscribersGained,subscribersLost', token).catch(() => null); }
      if (rep) { const H_ = rep.columnHeaders.map(h => h.name); stats.daily = (rep.rows || []).map(r => Object.fromEntries(H_.map((h, i) => [h, r[i]]))); stats.money = money; }
    }
    const hist = Array.isArray(ch.history) ? ch.history.slice(-400) : []; const day = new Date().toISOString().slice(0, 10);
    const snap = { d: day, subs: stats.subs, views: stats.views, videos: stats.videos_n };
    if (hist.length && hist[hist.length - 1].d === day) hist[hist.length - 1] = snap; else hist.push(snap);
    await setC(id, { stats, history: hist, data: { ...d, yt_channel: d.yt_channel || c.id } });
  }
  setInterval(async () => {   // günde bir kez kendiliğinden anlık görüntü (trend grafiği için)
    try { const day = new Date().toISOString().slice(0, 10); for (const c of await db.select(TC, 'select=id,history,status')) { const h = c.history || []; if (c.status !== 'working' && (!h.length || h[h.length - 1].d !== day)) await statsStage(c.id).catch(() => {}); } } catch {}
  }, 6 * 3600e3);

  /* ---------- Google hesabı bağlama (OAuth) ---------- */
  const STATES = new Map();
  const redirect = () => publicBase() + '/api/youtube/oauth/callback';
  on('GET', '/api/youtube/oauth/start', async (req, res) => {
    const k = await keys(); const ch = new URL(req.url, 'http://x').searchParams.get('ch');
    if (!k.client_id || !k.client_secret) { res.writeHead(302, { Location: '/youtube#/ayarlar?hata=istemci' }); return res.end(); }
    const st = crypto.randomBytes(16).toString('hex'); STATES.set(st, { ch, exp: Date.now() + 15 * 60e3 });
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for (const [a, b] of Object.entries({ client_id: k.client_id, redirect_uri: redirect(), response_type: 'code', access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: st, scope: 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/yt-analytics-monetary.readonly' })) u.searchParams.set(a, b);
    res.writeHead(302, { Location: u.toString() }); res.end();
  }, 'admin');
  on('GET', '/api/youtube/oauth/callback', async (req, res) => {
    const sp = new URL(req.url, 'http://x').searchParams; const st = STATES.get(sp.get('state') || ''); STATES.delete(sp.get('state') || '');
    const back = (ch, msg) => { res.writeHead(302, { Location: `/youtube#/k/${ch || ''}?${msg}` }); res.end(); };
    if (!st || st.exp < Date.now()) return back('', 'hata=oturum');
    if (sp.get('error') || !sp.get('code')) return back(st.ch, 'hata=' + encodeURIComponent(sp.get('error') || 'iptal'));
    const k = await keys();
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: sp.get('code'), client_id: k.client_id, client_secret: k.client_secret, redirect_uri: redirect(), grant_type: 'authorization_code' }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.refresh_token) return back(st.ch, 'hata=' + encodeURIComponent(j.error_description || j.error || 'yenileme anahtarı gelmedi'));
    await saveKeys({ ...k, tokens: { ...(k.tokens || {}), [st.ch]: j.refresh_token } });
    start(TC, st.ch, statsStage, 'YouTube istatistikleri alınıyor…');
    back(st.ch, 'baglandi=1');
  }, 'admin');

  /* ---------- API ---------- */
  const cleanData = (b, cur = {}) => {
    const s = (v, n, d) => v === undefined ? (d == null ? '' : d) : String(v || '').trim().slice(0, n);
    return { nis: s(b.nis, 400, cur.nis), audience: s(b.audience, 300, cur.audience), notes: s(b.notes, 2000, cur.notes), handle: s(b.handle, 60, cur.handle), yt_channel: s(b.yt_channel, 120, cur.yt_channel).replace(/^https?:\/\/(www\.)?youtube\.com\/(channel\/)?/, '').replace(/\/.*$/, ''),
      series: s(b.series, 60, cur.series), cta_word: s(b.cta_word, 20, cur.cta_word), series_total: b.series_total === undefined ? cur.series_total : Math.max(0, Math.min(365, Math.round(+b.series_total || 0))), cta_pill: b.cta_pill === undefined ? !!cur.cta_pill : !!b.cta_pill, tempo: ['dogal', 'sikı', 'hizli'].includes(b.tempo) ? b.tempo : (cur.tempo || 'sikı'), cta_text: s(b.cta_text, 120, cur.cta_text), facts: s(b.facts, 3000, cur.facts), country: s(b.country, 40, cur.country),
      theme: ['kirmizi', 'turuncu', 'mavi', 'yesil', 'mor', 'sari'].includes(b.theme) ? b.theme : (cur.theme || 'kirmizi'), host: b.host === undefined ? (cur.host || 0) : Math.max(0, Math.min(40, Math.round(+b.host || 0))),
      voice_id: s(b.voice_id, 60, cur.voice_id).replace(/[^\w]/g, ''), lang: YP.LANGS[b.lang] ? b.lang : (cur.lang || 'tr'), visuals: ['ucretsiz', 'fal', 'yok'].includes(b.visuals) ? b.visuals : (cur.visuals || 'ucretsiz'), seconds: b.seconds === undefined ? (cur.seconds || 45) : Math.max(15, Math.min(180, Math.round(+b.seconds || 45))), avatar: b.avatar === undefined ? cur.avatar !== false : !!b.avatar,
      tarz: b.tarz === undefined ? (cur.tarz || 'varsayilan') : b.tarz === 'ozel' && cur.tarz_ozel ? 'ozel' : TZ.valid(b.tarz),
      tarz_ozel: cur.tarz_ozel || null, ornek: cur.ornek || null,   // yalnız "örnek videodan tarz çıkar" ile değişir
      style: ['skec', 'motion', 'yer', 'mek3d', 'masal', 'kurgu', 'film', 'haber', 'teknik', 'yapi'].includes(b.style) ? b.style : (cur.style || 'motion'), capstyle: b.capstyle === 'cumle' ? 'cumle' : b.capstyle === 'kelime' ? 'kelime' : (cur.capstyle || 'kelime'),
      music: b.music === undefined ? cur.music !== false : !!b.music, sfx: b.sfx === undefined ? cur.sfx !== false : !!b.sfx,
      masal_gorunum: ['sinematik', 'cizgi'].includes(b.masal_gorunum) ? b.masal_gorunum : (cur.masal_gorunum || 'sinematik'), masal_anlatim: ['anlatici', 'anlatimsiz'].includes(b.masal_anlatim) ? b.masal_anlatim : (cur.masal_anlatim || 'anlatici'), masal_bant: b.masal_bant === undefined ? cur.masal_bant !== false : !!b.masal_bant,
      film_format: ['yatay', 'dikey'].includes(b.film_format) ? b.film_format : (cur.film_format || 'yatay'), film_bant: b.film_bant === undefined ? cur.film_bant !== false : !!b.film_bant, film_gorunum: s(b.film_gorunum, 400, cur.film_gorunum),
      teknik_renk: b.teknik_renk === undefined ? (cur.teknik_renk || '') : /^#[0-9a-f]{6}$/i.test(b.teknik_renk) ? b.teknik_renk : '',
      haber_palet: ['gece', 'antrasit', 'petrol', 'acik', 'mor'].includes(b.haber_palet) ? b.haber_palet : (cur.haber_palet || 'gece'), haber_renk: b.haber_renk === undefined ? (cur.haber_renk || '') : /^#[0-9a-f]{6}$/i.test(b.haber_renk) ? b.haber_renk : '', haber_ad: s(b.haber_ad, 40, cur.haber_ad), haber_kapanis: s(b.haber_kapanis, 80, cur.haber_kapanis),
      haber_logo: b.haber_logo === undefined ? (cur.haber_logo || '') : /^(r2:)?youtube\/klip\/[\w.-]+\.(png|jpe?g|webp)$/i.test(b.haber_logo) ? b.haber_logo : '', haber_takip: b.haber_takip === undefined ? cur.haber_takip !== false : !!b.haber_takip, haber_sigdir: ['kirp', 'bulanik'].includes(b.haber_sigdir) ? b.haber_sigdir : (cur.haber_sigdir || 'kirp'),
      kurgu_format: ['dikey', 'yatay'].includes(b.kurgu_format) ? b.kurgu_format : (cur.kurgu_format || 'dikey'), kurgu_sigdir: ['bulanik', 'kirp'].includes(b.kurgu_sigdir) ? b.kurgu_sigdir : (cur.kurgu_sigdir || 'bulanik'), kurgu_renk: b.kurgu_renk === undefined ? cur.kurgu_renk !== false : !!b.kurgu_renk,
      gecis: ['yumusak', 'kaydir', 'zoom', 'flas', 'glitch', 'karisik'].includes(b.gecis) ? b.gecis : (cur.gecis || 'yumusak'), abone: b.abone === undefined ? !!cur.abone : !!b.abone, ilerleme: b.ilerleme === undefined ? !!cur.ilerleme : !!b.ilerleme,
      yonetmen: b.yonetmen === undefined ? cur.yonetmen !== false : !!b.yonetmen,
      bitis: ['yok', 'hafif', 'sinematik', ''].includes(b.bitis) ? b.bitis : (cur.bitis || ''),
      butce_usd: b.butce_usd === undefined ? (cur.butce_usd === undefined ? 3 : cur.butce_usd) : Math.max(0, Math.min(1000, +b.butce_usd || 0)),
      masal_format: ['dikey', 'yatay'].includes(b.masal_format) ? b.masal_format : (cur.masal_format || 'dikey'), qc: b.qc === undefined ? cur.qc !== false : !!b.qc,
      masal_kutuphane: Array.isArray(cur.masal_kutuphane) ? cur.masal_kutuphane : [],   // yalnız bölümden "kanala kaydet" ile değişir
      cast: Array.isArray(b.cast) ? [...new Set(b.cast.map(x => Math.round(+x)).filter(x => x >= 0 && x < 40))].slice(0, 5) : (cur.cast || []) };
  };
  on('GET', '/api/youtube/channels', async (req, res) => {
    const rows = await db.select(TC, 'order=created_at.desc&select=id,name,data,stats,status,progress,created_at');
    const eps = await db.select(TE, 'select=channel_id,day,stage');
    send(res, 200, rows.map(r => ({ ...r, stats: r.stats ? { subs: r.stats.subs, views: r.stats.views, title: r.stats.title, thumb: r.stats.thumb } : null, episodes: eps.filter(e => e.channel_id === r.id).length, last_day: Math.max(0, ...eps.filter(e => e.channel_id === r.id).map(e => e.day || 0)) })));
  }, 'admin');
  on('POST', '/api/youtube/channels', async (req, res) => {
    const b = await readBody(req); const name = String(b.name || '').trim().slice(0, 80); if (name.length < 2) return send(res, 400, { error: 'Kanal adını yazın' });
    const row = await db.insert(TC, { name, data: cleanData(b) });
    if (b.plan && String(b.nis || '').trim()) start(TC, row.id, planStage, 'Claude nişi araştırıyor…');
    send(res, 200, { id: row.id });
  }, 'admin');
  on('GET', '/api/youtube/channels/:id', async (req, res, { id }) => {
    const ch = await oneC(id); if (!ch) return send(res, 404, { error: 'Kanal yok' });
    const eps = await db.select(TE, `channel_id=eq.${q(id)}&order=day.desc,created_at.desc&select=id,day,title,topic,stage,status,progress,error,video,created_at`);
    if (ch.data && ch.data.ornek && ch.data.ornek.grid) ch.data = { ...ch.data, ornek: { ...ch.data.ornek, grid_url: await urlOf(ch.data.ornek.grid).catch(() => null) } };
    const k = await keys();
    send(res, 200, { ...ch, episodes: await Promise.all(eps.map(async e => ({ ...e, stage_name: STAGES[e.stage], cover: e.video && e.video.files && e.video.files.cover ? await urlOf(e.video.files.cover).catch(() => null) : null, video: undefined }))),
      hosts: (await podcastHosts()).map(h => ({ i: h.i, name: h.name, voice: !!h.voice_id, kukla: !!h.kukla, foto: !!(h.kukla && h.kukla.head_mode === 'foto') })),
      keys: { api: !!k.api_key, client: !!(k.client_id && k.client_secret), linked: !!(k.tokens && k.tokens[id]) }, next_day: Math.max(0, ...eps.map(e => e.day || 0)) + 1 });
  }, 'admin');
  on('POST', '/api/youtube/channels/:id', async (req, res, { id }) => {
    const ch = await oneC(id); if (!ch) return send(res, 404, { error: 'Kanal yok' }); const b = await readBody(req);
    if (ch.status === 'working' && ['plan', 'stats'].includes(b.action)) return send(res, 409, { error: 'Kanalda süren bir iş var' });
    switch (b.action) {
      case 'save': await setC(id, { name: String(b.name || ch.name).trim().slice(0, 80) || ch.name, data: cleanData(b.data || {}, ch.data || {}) }); break;
      case 'plan': start(TC, id, planStage, 'Claude nişi araştırıyor…'); break;
      case 'ornek': { const v = String(b.video || ''); if (!/^(r2:)?youtube\/klip\/[\w.-]+$/.test(v)) return send(res, 400, { error: 'Önce örnek videoyu yükleyin' }); start(TC, id, x => ornekStage(x, v), 'Örnek video inceleniyor…'); break; }
      case 'ornek_uygula': { const o = (ch.data || {}).ornek; if (!o) return send(res, 400, { error: 'Önce örnek videoyu inceletin' });
        const notes = String((ch.data || {}).notes || '').replace(/\n*\[Örnek video üslubu\][\s\S]*?\[\/Örnek\]/, '');
        await setC(id, { data: { ...ch.data, tarz: 'ozel', tarz_ozel: o.tarz, ...(o.gecis ? { gecis: o.gecis } : {}), ilerleme: !!o.ilerleme, notes: b.uslup === false || !o.uslup ? notes : (notes + `\n\n[Örnek video üslubu]\n${o.uslup}\n[/Örnek]`).trim().slice(0, 4000) } }); break; }
      case 'stats': start(TC, id, statsStage, 'YouTube istatistikleri alınıyor…'); break;
      case 'unlink': { const k = await keys(); if (k.tokens) delete k.tokens[id]; await saveKeys(k); await setC(id, { stats: ch.stats ? { ...ch.stats, daily: null, oauth: false } : null }); break; }
      case 'unsavechar': await setC(id, { data: { ...ch.data, masal_kutuphane: ((ch.data || {}).masal_kutuphane || []).filter(x => x.id !== b.id) } }); break;
      case 'delete': {
        if (b.confirm !== ch.name) return send(res, 400, { error: 'Silmek için kanal adını aynen yazın' });
        const eps = await db.select(TE, `channel_id=eq.${q(id)}&select=id,voice,video,script,opts`);
        for (const e of eps) if (e.opts && e.opts.pod) { await podCall(e.opts.pod, { action: 'delete' }).catch(() => {}); e.video = null; }
        const files = eps.flatMap(e => [...((e.opts && e.opts.clips) || []).flatMap(c => [c.path, c.thumb]), ...((e.script && e.script.scenes) || []).map(x => x.image && x.image.path),...((e.voice && e.voice.clips) || []).map(c => c.path), e.video && e.video.files && e.video.files.video, e.video && e.video.files && e.video.files.cover]).filter(Boolean);
        if (files.length) storage.remove(files).catch(() => {});
        await db.remove(TE, `channel_id=eq.${q(id)}`); await db.remove(TC, `id=eq.${q(id)}`);
        const k = await keys(); if (k.tokens && k.tokens[id]) { delete k.tokens[id]; await saveKeys(k); }
        break;
      }
      default: return send(res, 400, { error: 'Bilinmeyen işlem' });
    }
    send(res, 200, { ok: true });
  }, 'admin');

  // yer tanıtımı klipleri: tarayıcı doğrudan depoya yükler
  const cleanClips = (list, cur) => { const out = []; let n = cur.reduce((a, c) => Math.max(a, +String(c.id).slice(1) || 0), 0);
    for (const c of (Array.isArray(list) ? list : []).slice(0, 40 - cur.length)) { const p = String((c && c.path) || ''); if (!/^(r2:)?youtube\/klip\/[\w.-]+$/.test(p)) continue; out.push({ id: 'k' + (++n), path: p, name: String(c.name || '').slice(0, 120), size: +c.size || 0, note: String(c.note || '').slice(0, 200) }); }
    return out; };
  on('POST', '/api/youtube/clip/target', async (req, res) => {
    const b = await readBody(req); if ((+b.size || 0) > 1024 * 1048576) return send(res, 400, { error: 'Klip en fazla 1 GB olmalı (telefondan 1080p dışa aktarmanız yeterli)' });
    const ext = (String(b.name || '').match(/\.(mp4|mov|m4v|webm|mp3|m4a|wav|ogg|oga|aac|opus|amr|3gp|png|jpe?g|webp)$/i) || [, 'mp4'])[1].toLowerCase();
    send(res, 200, await storage.uploadTarget(['youtube', 'klip', `${stamp()}-${crypto.randomBytes(4).toString('hex')}.${ext}`].join('/')));
  }, 'admin');
  on('POST', '/api/youtube/episodes', async (req, res) => {
    const b = await readBody(req); const ch = await oneC(String(b.channel_id || '')); if (!ch) return send(res, 400, { error: 'Kanal yok' });
    const topic = String(b.topic || '').trim().slice(0, 600); if (topic.length < 5 && !(isHaber(ch) && (b.ses_kaydi || b.ana_video || String(b.metin || '').trim().length > 20)) && !isKurgu(ch) && !(isMasal(ch) && (b.ses_kaydi || String(b.metin || '').trim()))) return send(res, 400, { error: 'Bölüm konusunu yazın' });
    const yerClips = isYer(ch) || isKurgu(ch) ? cleanClips(b.clips, []) : isHaber(ch) ? cleanClips([...(b.ana_video ? [b.ana_video] : []), ...(Array.isArray(b.clips) ? b.clips : [])], []) : null;
    if (yerClips && !yerClips.length && !isHaber(ch)) return send(res, 400, { error: 'En az bir klip (video) yükleyin' });
    const eps = await db.select(TE, `channel_id=eq.${q(ch.id)}&select=day`);
    const day = b.day ? Math.max(1, Math.min(9999, Math.round(+b.day))) : Math.max(0, ...eps.map(e => e.day || 0)) + 1;
    const row = await db.insert(TE, { channel_id: ch.id, day, topic, title: topic.slice(0, 100), opts: { hook: String(b.hook || '').slice(0, 200), notes: String(b.notes || '').slice(0, 2000), seconds: Math.max(15, Math.min(180, Math.round(+b.seconds || (ch.data || {}).seconds || 45))), web: b.web !== false, captions: b.captions !== false, ...(yerClips && (yerClips.length || !isHaber(ch)) ? { clips: yerClips } : {}), ...(isHaber(ch) && b.ana_video && yerClips.length ? { ana_klip: yerClips[0].id } : {}), ...(isKurgu(ch) ? { hedef_sn: Math.max(0, Math.min(1800, Math.round(+b.hedef_sn || 0))) } : {}), ...((isMasal(ch) || isHaber(ch)) && String(b.metin || '').trim() ? { metin: String(b.metin).trim().slice(0, isHaber(ch) ? 10000 : 6000) } : {}), ...((isMasal(ch) || (isHaber(ch) && !b.ana_video)) && b.ses_kaydi && /^(r2:)?youtube\/klip\/[\w.-]+$/.test(String(b.ses_kaydi)) ? { ses_kaydi: String(b.ses_kaydi), kendi_ses: !!b.kendi_ses } : {}) }, stage: 'script' });
    if (isSkec(ch)) {
      try { const pid = await skecCreate(ch, row, b); await setE(row.id, { opts: { ...row.opts, pod: pid } }); }
      catch (e) { await db.remove(TE, `id=eq.${q(row.id)}`); return send(res, 400, { error: e.message }); }
      skecRun(row.id, 'script', 'Claude skeçi yazıyor…');
    } else start(TE, row.id, x => scriptStage(x), 'Claude senaryoyu yazıyor…');
    send(res, 200, { id: row.id });
  }, 'admin');
  on('GET', '/api/youtube/episodes/:id', async (req, res, { id }) => {
    const ep = await oneE(id); if (!ep) return send(res, 404, { error: 'Bölüm yok' }); const ch = await oneC(ep.channel_id);
    if (ep.opts && ep.opts.pod) {   // skeç bölümü: senaryo Podcast projesinde
      const r = await podcast.call('GET', '/api/podcast/projects/:id', { id: ep.opts.pod }); const p = r.code === 200 ? r.body : null; const f = ep.video && ep.video.files;
      return send(res, 200, { ...ep, channel: { id: ch.id, name: ch.name, data: ch.data }, stage_name: STAGES[ep.stage], skec: p ? { pod: p.id, title: p.title, hosts: p.hosts.map(h => h.name), lines: p.script ? p.script.lines.map(l => ({ h: l.h, t: l.t, ic: !!l.ic, tag: l.tag || '', b: l.b || '' })) : [], meta: p.script ? { description: p.script.youtube_description || p.script.summary || '', tags: p.script.tags || [] } : null, est_min: p.est_min, voiced: !!(p.audio && p.audio.path), stage: p.stage, status: p.status } : null, hook: p && p.hook,
        video_url: f && f.video ? await urlOf(f.video) : null, cover_url: f && f.cover ? await urlOf(f.cover) : null });
    }
    const cn = ep.status === 'working' ? CANLI.get(id) : null; if (cn) ep.canli = { ...cn, onizleme: undefined, onizleme_url: cn.onizleme ? await urlOf(cn.onizleme).catch(() => null) : null };
    const sc = ep.script; const f = ep.video && ep.video.files;
    const kurgu = isKurgu(ch) ? { clips: await Promise.all((ep.opts.clips || []).map(async c => ({ id: c.id, name: c.name, sec: c.sec, bad: c.bad, words: (c.words || []).length, thumb_url: c.thumb ? await urlOf(c.thumb).catch(() => null) : null }))) } : null;
    const yer = isYer(ch) ? { clips: await Promise.all((ep.opts.clips || []).map(async c => ({ id: c.id, name: c.name, sec: c.sec, bad: c.bad, note: c.note, thumb_url: c.thumb ? await urlOf(c.thumb).catch(() => null) : null }))), ovs: GZ.OVS } : null;
    const maliyet = ep.script && ['review', 'voice', 'render'].includes(ep.stage) ? await BT.tahmin(ep, ch, 'uret').catch(() => null) : null;
    if (sc && sc.film) {   // sinematik kısa film: kod dosyaları tarayıcıya gönderilmez
      const { dosyalar, onizleme, ...film } = sc.film; film.kb = Math.round(Object.values(dosyalar || {}).reduce((a, t) => a + t.length, 0) / 1024);
      return send(res, 200, { ...ep, script: { ...sc, film }, film: true, onizleme_url: onizleme ? await urlOf(onizleme).catch(() => null) : null, channel: { id: ch.id, name: ch.name, data: ch.data }, stage_name: STAGES[ep.stage],
        video_url: f && f.video ? await urlOf(f.video) : null, cover_url: f && f.cover ? await urlOf(f.cover) : null, kontrol_url: f && f.kontrol ? await urlOf(f.kontrol).catch(() => null) : null });
    }
    if (sc && sc.teknik) {   // teknik atölye: sahne verisi tarayıcıya sade gider
      const { tek, ...S } = sc; return send(res, 200, { ...ep, script: { ...S, scenes: S.scenes.map(s => ({ say: s.say, ust: s.ust })), kat: tek.kat }, teknik: true, maliyet, channel: { id: ch.id, name: ch.name, data: ch.data }, stage_name: STAGES[ep.stage], est_sec: Math.round(S.scenes.reduce((a, s) => a + s.say.split(/\s+/).length, 0) / 2.5), onizleme_url: tek.onizleme ? await urlOf(tek.onizleme).catch(() => null) : null,
        video_url: f && f.video ? await urlOf(f.video) : null, cover_url: f && f.cover ? await urlOf(f.cover) : null, kontrol_url: f && f.kontrol ? await urlOf(f.kontrol).catch(() => null) : null });
    }
    if (sc && sc.yapi) {   // büyük yapılar: sahne kodu tarayıcıya gönderilmez
      const { yp, ...S } = sc; return send(res, 200, { ...ep, script: { ...S, scenes: S.scenes.map(s => ({ say: s.say, ad: s.ad })) }, yapi: true, maliyet, channel: { id: ch.id, name: ch.name, data: ch.data }, stage_name: STAGES[ep.stage], est_sec: Math.round(S.scenes.reduce((a, s) => a + s.say.split(/\s+/).length, 0) / 2.5), onizleme_url: yp.onizleme ? await urlOf(yp.onizleme).catch(() => null) : null,
        video_url: f && f.video ? await urlOf(f.video) : null, cover_url: f && f.cover ? await urlOf(f.cover) : null, kontrol_url: f && f.kontrol ? await urlOf(f.kontrol).catch(() => null) : null });
    }
    const haber = isHaber(ch) ? { clips: await Promise.all((ep.opts.clips || []).map(async c => ({ id: c.id, name: c.name, sec: c.sec, bad: c.bad, thumb_url: c.thumb ? await urlOf(c.thumb).catch(() => null) : null }))), ana: ep.opts.ana_klip || null, own: !!(ep.opts.kendi_ses && (ep.opts.stt_words || []).length), simge: HBR.SIMGE } : null; if (haber) ep.opts = { ...ep.opts, stt_words: undefined, clips: undefined };
    send(res, 200, { ...ep, haber, teknik: isTeknik(ch), yapi: isYapi(ch), film: isFilm(ch), maliyet, yer, kurgu, masal: !!(sc && 'masal' in sc), channel: { id: ch.id, name: ch.name, data: ch.data }, stage_name: STAGES[ep.stage], types: YP.TYPES, icons: YP.ICONS,
      hook: sc && sc.scenes && sc.scenes.length ? (() => { const L = langOf(ch, sc), h0 = (sc.hooks || []).find(h => h.t === sc.scenes[0].say); return { score: HK.scoreFor(sc.scenes[0].say, L, h0 && h0.puan), audit: HK.auditFor(sc.scenes.map(s => s.say), L), alts: (sc.hooks || []).map(h => ({ ...h, score: HK.scoreFor(h.t, L, h.puan) })) }; })() : null,
      est_sec: sc ? Math.round(sc.scenes.reduce((a, s) => a + s.say.split(/\s+/).length, 0) / 2.5) : null,
      images: sc ? await Promise.all(sc.scenes.map(x => x.image && x.image.path ? urlOf(x.image.path).catch(() => null) : null)) : [],
      credits: sc ? sc.scenes.map(x => x.image && x.image.kind === 'foto' && x.image.credit).filter(Boolean) : [],
      video_url: f && f.video ? await urlOf(f.video) : null, cover_url: f && f.cover ? await urlOf(f.cover) : null, kontrol_url: f && f.kontrol ? await urlOf(f.kontrol).catch(() => null) : null });
  }, 'admin');
  on('POST', '/api/youtube/episodes/:id/action', async (req, res, { id }) => {
    const ep = await oneE(id); if (!ep) return send(res, 404, { error: 'Bölüm yok' }); const b = await readBody(req);
    if (ep.status === 'working' && !['delete'].includes(b.action)) return send(res, 409, { error: 'Bu bölümde süren bir iş var' });
    if (ep.opts && ep.opts.pod && b.action !== 'day') {   // skeç bölümü: işlemler bağlı Podcast projesine gider
      const pid = ep.opts.pod;
      try {
        switch (b.action) {
          case 'produce': skecRun(id, 'produce', 'Skeç videosu hazırlanıyor…'); break;
          case 'replan': skecRun(id, 'replan', 'Kukla sahneleri yeniden planlanıyor…'); break;
          case 'retry': skecRun(id, ep.stage === 'script' ? 'script' : 'produce', 'Tekrar deneniyor…'); break;
          case 'revoice': await podCall(pid, { action: 'voice' }); await setE(id, { stage: 'voice' }); skecRun(id, 'produce', 'Yeniden seslendiriliyor…'); break;
          case 'hook': { const p = await podOne(pid); const h = p && p.script && (p.script.hooks || [])[Math.round(+b.i)]; if (!h) return send(res, 400, { error: 'Açılış seçeneği yok' });
            await podCall(pid, { action: 'save', script: { ...p.script, lines: p.script.lines.map((l, k) => k === 0 ? { ...l, t: h.t } : l), hooks: [h, ...p.script.hooks.filter(x => x !== h)] } }); await setE(id, { stage: 'review' }); break; }
          case 'guclendir': case 'rescript': await podCall(pid, { action: b.action, feedback: b.feedback, extra: b.extra }); await setE(id, { stage: 'script' }); skecRun(id, 'script', 'Claude skeçi düzeltiyor…'); break;
          case 'sync': { const p = await podOne(pid); if (p && p.script) await setE(id, { title: p.script.title || ep.title, ...(ep.stage === 'done' && p.stage !== 'done' ? { stage: 'review' } : {}) }); break; }
          case 'delete': await podCall(pid, { action: 'delete' }).catch(() => {}); await db.remove(TE, `id=eq.${q(id)}`); break;
          default: return send(res, 400, { error: 'Bu işlem skeç bölümünde yok' });
        }
      } catch (e) { return send(res, 400, { error: e.message }); }
      return send(res, 200, { ok: true });
    }
    switch (b.action) {
      case 'save': {
        const lang = ((await oneC(ep.channel_id)) || { data: {} }).data.lang;
        let script; try {
          if (ep.script && ep.script.teknik) {   // teknik atölye: yalnız söz, başlık ve yayın metinleri elle değişir
            const E = ep.script, B = b.script || {}; script = TKP.normalize({ ...E, title: B.title || E.title, kapak: B.kapak === undefined ? E.kapak : B.kapak, muzik: B.muzik || E.muzik, description: B.description === undefined ? E.description : B.description, scenes: E.scenes.map((s, k) => ({ ...s, ...((B.scenes || [])[k] ? { say: String(B.scenes[k].say || s.say), ust: String(B.scenes[k].ust === undefined ? s.ust || '' : B.scenes[k].ust) } : {}) })) });
          } else if (ep.script && ep.script.yapi) script = YAP.duzenle(ep.script, b.script || {});
          else if (ep.script && ep.script.haber) {   // haber: sahne alanları formdan; kendi sesinde konuşma metni değişmez
            const E = ep.script, own = ep.opts.kendi_ses && (ep.opts.stt_words || []).length, B = b.script || {};
            script = HBR.normalize({ ...E, ...B, duzelt: E.duzelt, scenes: (B.scenes || E.scenes).map((x, k) => ({ ...(E.scenes[k] || {}), ...x, ...(own && E.scenes[k] ? { bas: E.scenes[k].bas } : {}) })) }, ep, (ep.opts.clips || []).filter(c => c.thumb));
          } else if (ep.script && ep.script.film) {   // film: yalnız yayın metinleri elle değişir
            const B = b.script || {}; script = { ...ep.script, title: String(B.title || ep.script.title).slice(0, 100), description: String(B.description === undefined ? ep.script.description : B.description).slice(0, 3000) };
            await setE(id, { script, title: script.title || ep.title }); return send(res, 200, { ok: true });
          }
          if (script) { /* haber */ } else if (ep.script && ep.script.parcalar) {   // kurgu: parça seçimleri ve başlık
            const tut = Array.isArray(b.script && b.script.tut) ? b.script.tut : null;
            script = { ...ep.script, title: String((b.script && b.script.title) || ep.script.title).slice(0, 100), parcalar: ep.script.parcalar.map((p, k) => ({ ...p, tut: tut ? tut[k] !== false : p.tut !== false })) };
          } else if (ep.opts.clips) {   // yer tanıtımı: harita değişmediyse önceki harita verisi korunur
            script = { ...ep.script, ...GZ.normalize({ ...ep.script, ...b.script }, (ep.opts.clips || []).filter(c => c.thumb)) };
            script.scenes = script.scenes.map((x, k) => { const o = (ep.script.scenes || []).find(y => y.ov && y.ov.type === 'harita' && y.geo && JSON.stringify(y.ov.map) === JSON.stringify(x.ov.map)); return o && x.ov.type === 'harita' ? { ...x, geo: o.geo } : x; });
          } else if (ep.script && ep.script.rig) script = MP.mekNormalize({ ...ep.script, ...b.script });
          else if (ep.script && 'masal' in ep.script) { const m = { ...ep.script, ...b.script }; script = { ...MSP.senaryoNormalize({ ...m, scenes: (m.scenes || []).map((x, k) => ({ ...(ep.script.scenes[k] || {}), ...x })) }), masal: ep.script.masal }; }
          else script = YP.normalize({ ...ep.script, ...b.script }, lang);
        } catch (e) { return send(res, 400, { error: e.message }); }
        const said = s => JSON.stringify((s.scenes || []).map(x => x.say));
        const changed = said(script) !== said(ep.script || {});
        await setE(id, { script, title: script.title || ep.title, ...(changed ? { voice: null, stage: 'review' } : ep.stage === 'done' ? { stage: 'review' } : {}), status: 'idle', error: null });
        break;
      }
      case 'hook': {   // açılış seçeneğini ilk sahnenin seslendirmesi yap
        const h = ep.script && (ep.script.hooks || [])[Math.round(+b.i)]; if (!h) return send(res, 400, { error: 'Açılış seçeneği yok' });
        const script = { ...ep.script, scenes: ep.script.scenes.map((s, k) => k === 0 ? { ...s, say: h.t } : s), hooks: [h, ...ep.script.hooks.filter(x => x !== h)] };
        await setE(id, { script, voice: null, stage: 'review' }); break;
      }
      case 'guclendir': b.feedback = HK.GUCLENDIR;
      // fallthrough
      case 'rescript': if (!String(b.feedback || '').trim()) return send(res, 400, { error: 'Ne değişsin, yazın' }); await setE(id, { stage: 'script' }); start(TE, id, x => scriptStage(x, String(b.feedback).slice(0, 2000)), 'Claude senaryoyu düzeltiyor…'); break;
      case 'produce': if (!ep.script) return send(res, 400, { error: 'Senaryo yok' }); if (!ep.voice) await setE(id, { stage: 'voice' }); else await setE(id, { stage: 'render' }); start(TE, id, produce, 'Video hazırlanıyor…'); break;
      case 'images': { const k = b.scene == null ? null : Math.round(+b.scene);
        if (k != null && ep.script.scenes[k] && ep.script.scenes[k].image) { const sc2 = ep.script.scenes.slice(); sc2[k] = { ...sc2[k], image: { ...sc2[k].image, path: null, credit: null, kind: null } }; await setE(id, { script: { ...ep.script, scenes: sc2 } }); }
        start(TE, id, x => imagesStage(x, k), 'Görseller hazırlanıyor…'); break; }
      case 'teknikbastan': { if (!isTeknik(await oneC(ep.channel_id))) return send(res, 400, { error: 'Bu bölüm teknik atölye değil' }); await setE(id, { stage: 'script', opts: { ...ep.opts, teknik_istek: null }, script: null, voice: null }); start(TE, id, x => teknikScript(x), 'Claude videoyu baştan hazırlıyor…'); break; }
      case 'yapibastan': { if (!isYapi(await oneC(ep.channel_id))) return send(res, 400, { error: 'Bu bölüm büyük yapılar tarzında değil' }); await setE(id, { stage: 'script', opts: { ...ep.opts, yapi_istek: null }, script: null, voice: null }); start(TE, id, x => yapiScript(x), 'Claude videoyu baştan hazırlıyor…'); break; }
      case 'filmbastan': { if (!isFilm(await oneC(ep.channel_id))) return send(res, 400, { error: 'Bu bölüm kısa film değil' }); await setE(id, { stage: 'script', opts: { ...ep.opts, film_istek: null }, script: null, voice: null }); start(TE, id, x => filmScript(x), 'Claude filmi baştan yapıyor…'); break; }
      case 'revoice': await setE(id, { voice: null, stage: 'voice', ...(ep.opts && ep.opts.music_path ? { opts: { ...ep.opts, music_path: null } } : {}) }); start(TE, id, produce, 'Yeniden seslendiriliyor…'); break;
      case 'charvoice': {   // karakterin ElevenLabs sesi (boş = anlatıcı okur)
        if (!ep.script || !('masal' in ep.script)) return send(res, 400, { error: 'Bu bölüm çizgi film değil' });
        const v = String(b.voice_id || '').replace(/[^\w]/g, '').slice(0, 60);
        const karakterler = (ep.script.karakterler || []).map(k => k.id === b.id ? { ...k, ses: v } : k);
        await setE(id, { script: { ...ep.script, karakterler }, voice: null, ...(ep.stage === 'done' || ep.stage === 'render' ? { stage: 'review' } : {}) }); break;
      }
      case 'savechar': {   // karakteri kanalın kütüphanesine kaydet (sonraki bölümlerde aynı çizim)
        const ch = await oneC(ep.channel_id); const c = ep.script && ep.script.masal && ep.script.masal.karakterler.find(x => x.id === b.id); if (!c) return send(res, 400, { error: 'Karakter yok' });
        const k = (ep.script.karakterler || []).find(x => x.id === b.id) || {};
        const entry = { id: c.id, ad: c.ad || k.ad || c.id, iskelet: c.iskelet, olcek: c.olcek, parcalar: c.parcalar, yuz: c.yuz, ses: k.ses || '', tarif: k.tarif || '', at: now() };
        const lib = ((ch.data || {}).masal_kutuphane || []).filter(x => x.id !== c.id); lib.unshift(entry);
        await setC(ch.id, { data: { ...ch.data, masal_kutuphane: lib.slice(0, 40) } });
        await setE(id, { script: { ...ep.script, karakterler: (ep.script.karakterler || []).map(x => x.id === c.id ? { ...x, kayitli: true } : x) } }); break;
      }
      case 'butceok': { const T = (ep.opts || {}).butce_tahmin; if (!T) return send(res, 400, { error: 'Onay bekleyen maliyet yok' });
        await setE(id, { opts: { ...ep.opts, butce_onay: +(T.usd + 0.001).toFixed(3), butce_tahmin: null } });
        const fn = T.adim === 'stt' ? x => scriptStage(x) : produce; start(TE, id, fn, 'Onaylandı, devam ediliyor…'); break; }
      case 'qc': if (!ep.video || !ep.video.files || !ep.video.files.kontrol) return send(res, 400, { error: 'Önce video çizilmeli' }); start(TE, id, masalDenetim, 'Claude videoyu kontrol ediyor…'); break;
      case 'redesign': if (!ep.script || !('masal' in ep.script)) return send(res, 400, { error: 'Bu bölüm çizgi film değil' }); start(TE, id, x => masalDesign(x, String(b.feedback || '').trim().slice(0, 2000) || null, String(b.feedback || '').trim() ? ep.script.masal : null), 'Çizim tasarımı yeniden yapılıyor…'); break;
      case 'retry': { const fn = { script: x => ep.script && 'masal' in ep.script && !ep.script.masal ? masalDesign(x) : scriptStage(x), voice: produce, render: produce }[ep.stage]; if (!fn) return send(res, 400, { error: 'Tekrarlanacak adım yok' }); start(TE, id, fn, 'Tekrar deneniyor…'); break; }
      case 'clips': { if (!ep.opts.clips) return send(res, 400, { error: 'Bu bölüm klipli değil' }); const add = cleanClips(b.clips, ep.opts.clips); if (!add.length) return send(res, 400, { error: 'Klip yok' });
        await setE(id, { opts: { ...ep.opts, clips: [...ep.opts.clips, ...add] } }); break; }
      case 'day': await setE(id, { day: Math.max(1, Math.min(9999, Math.round(+b.day || ep.day || 1))) }); break;
      case 'delete': {
        const files = [...(ep.opts.clips || []).flatMap(c => [c.path, c.thumb]), ...((ep.script && ep.script.scenes) || []).flatMap(x => [x.image && x.image.path, x.efekt_path]), ...((ep.voice && ep.voice.clips) || []).map(c => c.path), ep.opts.music_path, ep.script && ep.script.film && ep.script.film.onizleme, ep.script && ep.script.tek && ep.script.tek.onizleme, ep.script && ep.script.yp && ep.script.yp.onizleme, ep.opts.ses_kaydi, ep.video && ep.video.files && ep.video.files.video, ep.video && ep.video.files && ep.video.files.cover, ep.video && ep.video.files && ep.video.files.kontrol].filter(Boolean);
        if (files.length) storage.remove(files).catch(() => {});
        await db.remove(TE, `id=eq.${q(id)}`); break;
      }
      default: return send(res, 400, { error: 'Bilinmeyen işlem' });
    }
    send(res, 200, { ok: true });
  }, 'admin');

  on('GET', '/api/youtube/keys', async (req, res) => { const k = await keys(); send(res, 200, { api: tail(k.api_key), client_id: k.client_id ? k.client_id.replace(/^(.{6}).*(.{18})$/, '$1…$2') : '', secret: tail(k.client_secret), redirect: redirect(), linked: Object.keys(k.tokens || {}).length }); }, 'admin');
  on('POST', '/api/youtube/keys', async (req, res) => {
    const b = await readBody(req); const k = await keys(); const v = { ...k };
    const chk = (x, re, msg) => { const s = String(x || '').trim(); if (!s) return null; if (!re.test(s)) throw new Error(msg); return s; };
    try {
      const a = chk(b.api_key, /^AIza[\w-]{30,}$/, 'API anahtarı "AIza…" ile başlamalı; tamamını kopyalayın'); if (a) v.api_key = a;
      const c = chk(b.client_id, /^[\w-]+\.apps\.googleusercontent\.com$/, 'İstemci kimliği "….apps.googleusercontent.com" ile bitmeli'); if (c) v.client_id = c;
      const s = chk(b.client_secret, /^[\w-]{20,}$/, 'İstemci gizli anahtarı hatalı görünüyor'); if (s) v.client_secret = s;
    } catch (e) { return send(res, 400, { error: e.message }); }
    if (b.clear === 'api') delete v.api_key; if (b.clear === 'oauth') { delete v.client_id; delete v.client_secret; delete v.tokens; }
    await saveKeys(v); send(res, 200, { ok: true });
  }, 'admin');
  on('GET', '/api/youtube/meta', async (req, res) => send(res, 200, { langs: Object.fromEntries(Object.entries(YP.LANGS).map(([k, v]) => [k, v[0]])), hosts: await podcastHosts().then(h => h.map(x => ({ i: x.i, name: x.name, voice: !!x.voice_id, kukla: !!x.kukla }))), themes: { kirmizi: 'Kırmızı', turuncu: 'Turuncu', mavi: 'Mavi', yesil: 'Yeşil', mor: 'Mor', sari: 'Sarı' } }), 'admin');
};
