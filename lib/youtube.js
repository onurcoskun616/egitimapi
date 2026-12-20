// YouTube Stüdyosu: kanal ve niş planlama, günlük seri bölümleri ("GÜN N"), hareketli yazı + konuşan avatar dikey video,
// kanal istatistikleri (YouTube Data API anahtarı ve isteğe bağlı Google hesabı bağlantısıyla YouTube Analytics).
// Anahtarlar kullanıcı tarafından panelden girilir (settings key='youtube_keys'); hiçbir anahtar arayüze geri gönderilmez.
const crypto = require('crypto');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const GZ = require('./gezi');   // yer tanıtımı: kendi klipleri + harita
const YP = require('./youtube-prompts');
const MP = require('./mek3d-prompts');   // 3D mekanizma kanalı
const MSP = require('./masal-prompts');   // kıssa / kodla çizgi film kanalı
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
  async function claude(item, label, id, table) {
    const [r] = await ctxFor(null, 'youtube').viaActions([item], process.env.CLAUDE_MODEL || undefined, { timeoutMin: item.masal ? 95 : 60 });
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
    if (isMasal(ch)) return masalScript(id, feedback);
    const mek = isMek(ch);
    const prevs = (await db.select(TE, `channel_id=eq.${q(ep.channel_id)}&day=lt.${ep.day || 0}&order=day.desc&limit=6&select=day,title,topic,script`)).map(p => ({ day: p.day, title: p.title, topic: p.topic, next: p.script && p.script.next }));
    await setE(id, { progress: feedback ? 'Claude senaryoyu düzeltiyor…' : 'Claude senaryoyu yazıyor (sahne sahne, ilk 3 saniye kuralıyla; 1–4 dk)…' });
    const j = mek ? await claude({ system: MP.MEK_SYSTEM, user: MP.mekPrompt(ch, ep, prevs, feedback, ep.script), web: ep.opts.web !== false, max_turns: 24, timeout_min: 40 }, 'Senaryo')
      : await claude({ system: YP.EP_SYSTEM, user: YP.epPrompt(ch, ep, prevs, feedback, ep.script), web: ep.opts.web !== false, max_turns: 24, timeout_min: 40 }, 'Senaryo');
    const script = mek ? MP.mekNormalize(j) : YP.normalize(j, (ch.data || {}).lang);
    await setE(id, { script, title: script.title || ep.title, stage: 'review', voice: null });
  }

  /* ---------- MASAL (kıssa / kodla çizgi film): senaryo → Claude karakter, mekân ve sahne tasarımı (çizip bakarak) ---------- */
  async function masalScript(id, feedback) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id);
    const prevs = (await db.select(TE, `channel_id=eq.${q(ep.channel_id)}&day=lt.${ep.day || 0}&order=day.desc&limit=6&select=day,title,topic`));
    await setE(id, { progress: feedback ? 'Claude hikâyeyi düzeltiyor…' : 'Claude hikâyeyi yazıyor, sahnelere bölüyor (1–4 dk)…' });
    const j = await claude({ system: MSP.SENARYO_SYSTEM, user: MSP.senaryoPrompt(ch, ep, prevs, feedback, ep.script), web: false, max_turns: 1, timeout_min: 30 }, 'Hikâye');
    const script = MSP.senaryoNormalize(j);
    const eski = ep.script && ep.script.masal;
    await setE(id, { script: { ...script, masal: null }, title: script.title || ep.title, voice: null });
    await masalDesign(id, feedback && eski ? 'Hikâye değişti; mevcut karakter ve mekân çizimlerini olabildiğince KORU, yalnızca yeni/çıkan karakter ve mekânları ekle/çıkar ve sahne planını yeni sahnelere göre baştan yap.' : null, eski);
  }
  async function masalDesign(id, feedback, onceki) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id); const sc = ep.script;
    await setE(id, { stage: 'script', progress: (feedback ? 'Claude tasarımı düzeltiyor' : 'Claude karakterleri, mekânları ve sahneleri çiziyor') + ' — çizip bakarak düzeltir (GitHub Actions, 10–40 dk)…' });
    const kutuphane = ((ch.data || {}).masal_kutuphane || []).filter(k => (sc.karakterler || []).some(x => x.id === k.id));
    const girdi = MSP.tasarimGirdi(sc, feedback, onceki || null, kutuphane);
    const j = await claude({ system: MSP.tasarimSystem(), user: MSP.tasarimUser(sc, feedback), masal: girdi, max_turns: 120, timeout_min: 85 }, 'Çizim tasarımı');
    const masal = MSP.tasarimNormalize(j, sc);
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

  /* ---------- görseller: Wikimedia Commons'tan lisanslı gerçek fotoğraf ya da yapay zekâ teknik çizim ---------- */
  const UA = 'EgitimStudyosu/1.0 (YouTube Studio; educational videos)';
  const needsImg = x => x.type === 'gorsel' || (x.type === 'madde' && x.visual === 'gorsel');
  const stripHtml = h => String(h || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/\s+/g, ' ').trim();
  async function commonsFind(q, used) {
    const u = 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', generator: 'search', gsrsearch: q + ' filetype:bitmap', gsrnamespace: '6', gsrlimit: '15', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1280' });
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
  async function aiImage(prompt, quality, tarz) {
    if (!sinema) throw new Error('Görsel üretimi hazır değil (Sinema modülü yüklenmedi)');
    const st = TZ.BY[tarz] && tarz !== 'varsayilan' ? TZ.BY[tarz].prompt : '';
    const P = `${prompt}. ${st ? st + ', centered subject' : 'Clean technical illustration, cutaway / exploded view style, high detail, dark charcoal background, dramatic rim light, centered subject'}. No text, no letters, no numbers, no labels, no logos, no watermark.`;
    const r = quality === 'fal' ? await sinema.textToImage(P, '1:1') : await sinema.freeImage(P, '1:1');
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
          const f = await commonsFind(im.q, used).catch(e => { console.error('Commons', e.message); return null; });
          if (f) { const r = await fetch(f.url, { headers: { 'User-Agent': UA } }); if (r.ok) { buf = Buffer.from(await r.arrayBuffer()); credit = f.credit; kind = 'foto'; used.add(f.credit.title); } }
        }
        if (!buf) { buf = await aiImage(im.prompt_en || im.q || scenes[k].title || scenes[k].say, quality, (ch.data || {}).tarz); kind = 'cizim'; }
      } catch (e) { fails.push(`${k + 1}. sahne: ${e.message}`); continue; }
      const path = fp(id, 'gorsel', `${stamp()}-${k + 1}.jpg`); await storage.upload(path, buf, 'image/jpeg');
      scenes[k].image = { ...im, path, credit, kind };
      const cur = await oneE(id); const sc2 = cur.script.scenes.slice(); if (sc2[k]) sc2[k] = { ...sc2[k], image: scenes[k].image };
      await setE(id, { script: { ...cur.script, scenes: sc2 } });
    }
    if (fails.length && fails.length === todo.length) throw new Error('Görseller hazırlanamadı: ' + fails.slice(0, 3).join(' · '));
  }

  /* ---------- video: GitHub Actions'ta kukla render'ı (hareketli yazı modu) ---------- */
  async function runRender(id, manifest) {
    const token = crypto.randomBytes(24).toString('hex');
    const task = await db.insert('gen_tasks', { project_id: null, kind: 'youtube_video', items: [manifest], token, meta: { youtube_id: id } });
    try { await dispatch('kukla.yml', { task_id: task.id, token }); }
    catch (e) { await db.update('gen_tasks', `id=eq.${task.id}`, { status: 'failed', error: e.message.slice(0, 500), consumed: true }).catch(() => {}); throw e; }
    await setE(id, { progress: 'Video çiziliyor: GitHub Actions\'ta sıraya alındı…' });
    const t0 = Date.now();
    while (Date.now() - t0 < 60 * 60 * 1000) {
      await sleep(6000);
      const t = await db.one('gen_tasks', `id=eq.${task.id}&select=status,results,error,progress`);
      if (t.status === 'running') await setE(id, { progress: 'Video çiziliyor…' + (t.progress && t.progress.total ? ` %${Math.round(100 * t.progress.done / t.progress.total)}` : ' (kurulum)') });
      if (t.status === 'done') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); return (t.results && t.results[0]) || {}; }
      if (t.status === 'failed') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); throw new Error('Video çizilemedi: ' + (t.error || '')); }
      if (t.status === 'queued' && Date.now() - t0 > 12 * 60 * 1000) throw new Error('Render 12 dakikada başlamadı (GitHub Actions kuyruğu). "Tekrar dene"ye basın.');
    }
    throw new Error('Video 60 dakikada bitmedi');
  }
  async function renderStage(id) {
    const ep = await oneE(id); const ch = await oneC(ep.channel_id); const d = ch.data || {};
    const hs = await podcastHosts(); const h = hs[+d.host || 0];
    const spec = K.clean((h && h.kukla) || K.sample(0));
    const V = ep.voice;
    const SV = V.scenes || V.clips;   // v2: tek parça anlatım + sahne zamanları; eski kayıtlar: sahne başına parça
    const scenes = await Promise.all(ep.script.scenes.map(async (s, k) => ({ ...s, image_url: s.image && s.image.path ? await urlOf(s.image.path, 8) : null, t0: k === 0 ? 0 : +Math.max(0, SV[k].start - 0.12).toFixed(3), line: k })));
    const uploads = { dikey: { video: await storage.uploadTarget(fp(id, `video-${stamp()}.mp4`)), cover: await storage.uploadTarget(fp(id, `kapak-${stamp()}.jpg`)) } };
    if (isMasal(ch)) {   // kıssa: Claude'un tasarladığı SVG karakterler/mekânlar, sahne planı seslendirme zamanına oturur
      if (!ep.script.masal) throw new Error('Çizim tasarımı yok: "Tasarımı yeniden yap" deyin');
      if (d.music !== false && !ep.opts.music_path && process.env.ELEVENLABS_API_KEY) {   // fon müziği: ElevenLabs Music, hikâye süresi kadar (hata olursa müziksiz devam)
        try {
          await setE(id, { progress: 'Fon müziği besteleniyor (ElevenLabs)…' });
          const r = await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: ep.script.music || 'gentle emotional storytelling piano and soft strings, instrumental', music_length_ms: Math.max(10000, Math.min(300000, Math.round((V.sec + 4) * 1000))), force_instrumental: true }) });
          if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
          const mp = fp(id, 'ses', `muzik-${stamp()}.mp3`); await storage.upload(mp, Buffer.from(await r.arrayBuffer()), 'audio/mpeg');
          ep.opts = { ...ep.opts, music_path: mp }; await setE(id, { opts: ep.opts });
        } catch (e) { console.error('Masal müziği üretilemedi:', e.message); }
      }
      const vurgu = ep.script.scenes.map(s => (s.vurgu_kelime || []).map(w => String(w).toLocaleLowerCase('tr')));
      const manifest = { format: 'dikey', sec: +(V.sec + 3.2).toFixed(2), captions: ep.opts.captions !== false,
        audio_clips: await Promise.all(V.clips.map(async c => ({ url: await urlOf(c.path, 8), t0: c.t0 }))),
        timeline: SV.map(c => ({ h: 0, t0: c.start, t1: c.end, w: c.words })),
        music: d.music === false ? null : { prompt: ep.script.music || 'gentle emotional storytelling piano and soft strings, instrumental', path: ep.opts.music_path || null, url: ep.opts.music_path ? await urlOf(ep.opts.music_path, 8) : null },
        masal: { ...ep.script.masal, vurgu, kapanis: { kanal: d.handle || '', seri: d.series || '' }, scenes: ep.script.scenes.map((s, k) => ({ t0: k === 0 ? 0 : +Math.max(0, SV[k].start - 0.12).toFixed(3) })) },
        tight: d.tempo === 'dogal' ? null : { gap: 0.26, speed: d.tempo === 'hizli' ? 1.07 : 1 }, uploads };
      const res = await runRender(id, manifest); const old = ep.video && ep.video.files; const r = res.dikey || {};
      if (old && old.video) storage.remove([old.video, old.cover].filter(Boolean)).catch(() => {});
      return setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb }, at: now() }, stage: 'done' });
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
      motion: { lang: langOf(ch, ep.script), theme: d.theme || 'kirmizi', tarz: TZ.valid(d.tarz), day: d.series && ep.day ? ep.day : null, total: d.series && +d.series_total ? +d.series_total : null, pill: !!d.cta_pill, cta_word: d.cta_word || '', series: d.series || '', handle: d.handle || '', avatar: d.avatar !== false, scenes }, tight: d.tempo === 'dogal' ? null : { gap: 0.26, speed: d.tempo === 'hizli' ? 1.07 : 1 },
      uploads,
    };
    const res = await runRender(id, manifest);
    const old = ep.video && ep.video.files; const r = res.dikey || {};
    if (old && old.video) storage.remove([old.video, old.cover].filter(Boolean)).catch(() => {});
    await setE(id, { video: { files: { video: r.video, cover: r.cover, mb: r.mb }, at: now() }, stage: 'done' });
  }
  /* ---------- SKEÇ kanalları: bölüm Podcast modülünde (format 'skec') yazılır, seslendirilir ve kukla hikâye videosu olur ---------- */
  const isSkec = ch => ((ch && ch.data) || {}).style === 'skec';
  const isMek = ch => ((ch && ch.data) || {}).style === 'mek3d';
  const isMasal = ch => ((ch && ch.data) || {}).style === 'masal';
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

  async function produce(id) { if (isYer(await oneC((await oneE(id)).channel_id))) return yerProduce(id); await imagesStage(id); const ep = await oneE(id); if (!ep.voice || ep.stage === 'voice') { await setE(id, { stage: 'voice' }); await voiceStage(id); } await renderStage(id); }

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
      tarz: b.tarz === undefined ? (cur.tarz || 'varsayilan') : TZ.valid(b.tarz),
      style: ['skec', 'motion', 'yer', 'mek3d', 'masal'].includes(b.style) ? b.style : (cur.style || 'motion'), capstyle: b.capstyle === 'cumle' ? 'cumle' : b.capstyle === 'kelime' ? 'kelime' : (cur.capstyle || 'kelime'),
      music: b.music === undefined ? cur.music !== false : !!b.music,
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
      case 'stats': start(TC, id, statsStage, 'YouTube istatistikleri alınıyor…'); break;
      case 'unlink': { const k = await keys(); if (k.tokens) delete k.tokens[id]; await saveKeys(k); await setC(id, { stats: ch.stats ? { ...ch.stats, daily: null, oauth: false } : null }); break; }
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
    const ext = (String(b.name || '').match(/\.(mp4|mov|m4v|webm)$/i) || [, 'mp4'])[1].toLowerCase();
    send(res, 200, await storage.uploadTarget(['youtube', 'klip', `${stamp()}-${crypto.randomBytes(4).toString('hex')}.${ext}`].join('/')));
  }, 'admin');
  on('POST', '/api/youtube/episodes', async (req, res) => {
    const b = await readBody(req); const ch = await oneC(String(b.channel_id || '')); if (!ch) return send(res, 400, { error: 'Kanal yok' });
    const topic = String(b.topic || '').trim().slice(0, 600); if (topic.length < 5) return send(res, 400, { error: 'Bölüm konusunu yazın' });
    const yerClips = isYer(ch) ? cleanClips(b.clips, []) : null;
    if (yerClips && !yerClips.length) return send(res, 400, { error: 'En az bir klip (video) yükleyin' });
    const eps = await db.select(TE, `channel_id=eq.${q(ch.id)}&select=day`);
    const day = b.day ? Math.max(1, Math.min(9999, Math.round(+b.day))) : Math.max(0, ...eps.map(e => e.day || 0)) + 1;
    const row = await db.insert(TE, { channel_id: ch.id, day, topic, title: topic.slice(0, 100), opts: { hook: String(b.hook || '').slice(0, 200), notes: String(b.notes || '').slice(0, 2000), seconds: Math.max(15, Math.min(180, Math.round(+b.seconds || (ch.data || {}).seconds || 45))), web: b.web !== false, captions: b.captions !== false, ...(isYer(ch) ? { clips: yerClips } : {}), ...(isMasal(ch) && String(b.metin || '').trim() ? { metin: String(b.metin).trim().slice(0, 6000) } : {}) }, stage: 'script' });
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
    const sc = ep.script; const f = ep.video && ep.video.files;
    const yer = isYer(ch) ? { clips: await Promise.all((ep.opts.clips || []).map(async c => ({ id: c.id, name: c.name, sec: c.sec, bad: c.bad, note: c.note, thumb_url: c.thumb ? await urlOf(c.thumb).catch(() => null) : null }))), ovs: GZ.OVS } : null;
    send(res, 200, { ...ep, yer, masal: !!(sc && 'masal' in sc), channel: { id: ch.id, name: ch.name, data: ch.data }, stage_name: STAGES[ep.stage], types: YP.TYPES, icons: YP.ICONS,
      hook: sc && sc.scenes && sc.scenes.length ? (() => { const L = langOf(ch, sc), h0 = (sc.hooks || []).find(h => h.t === sc.scenes[0].say); return { score: HK.scoreFor(sc.scenes[0].say, L, h0 && h0.puan), audit: HK.auditFor(sc.scenes.map(s => s.say), L), alts: (sc.hooks || []).map(h => ({ ...h, score: HK.scoreFor(h.t, L, h.puan) })) }; })() : null,
      est_sec: sc ? Math.round(sc.scenes.reduce((a, s) => a + s.say.split(/\s+/).length, 0) / 2.5) : null,
      images: sc ? await Promise.all(sc.scenes.map(x => x.image && x.image.path ? urlOf(x.image.path).catch(() => null) : null)) : [],
      credits: sc ? sc.scenes.map(x => x.image && x.image.kind === 'foto' && x.image.credit).filter(Boolean) : [],
      video_url: f && f.video ? await urlOf(f.video) : null, cover_url: f && f.cover ? await urlOf(f.cover) : null });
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
          if (ep.opts.clips) {   // yer tanıtımı: harita değişmediyse önceki harita verisi korunur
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
      case 'revoice': await setE(id, { voice: null, stage: 'voice', ...(ep.opts && ep.opts.music_path ? { opts: { ...ep.opts, music_path: null } } : {}) }); start(TE, id, produce, 'Yeniden seslendiriliyor…'); break;
      case 'redesign': if (!ep.script || !('masal' in ep.script)) return send(res, 400, { error: 'Bu bölüm çizgi film değil' }); start(TE, id, x => masalDesign(x, String(b.feedback || '').trim().slice(0, 2000) || null, String(b.feedback || '').trim() ? ep.script.masal : null), 'Çizim tasarımı yeniden yapılıyor…'); break;
      case 'retry': { const fn = { script: x => ep.script && 'masal' in ep.script && !ep.script.masal ? masalDesign(x) : scriptStage(x), voice: produce, render: produce }[ep.stage]; if (!fn) return send(res, 400, { error: 'Tekrarlanacak adım yok' }); start(TE, id, fn, 'Tekrar deneniyor…'); break; }
      case 'clips': { if (!ep.opts.clips) return send(res, 400, { error: 'Bu bölüm klipli değil' }); const add = cleanClips(b.clips, ep.opts.clips); if (!add.length) return send(res, 400, { error: 'Klip yok' });
        await setE(id, { opts: { ...ep.opts, clips: [...ep.opts.clips, ...add] } }); break; }
      case 'day': await setE(id, { day: Math.max(1, Math.min(9999, Math.round(+b.day || ep.day || 1))) }); break;
      case 'delete': {
        const files = [...(ep.opts.clips || []).flatMap(c => [c.path, c.thumb]), ...((ep.script && ep.script.scenes) || []).map(x => x.image && x.image.path), ...((ep.voice && ep.voice.clips) || []).map(c => c.path), ep.video && ep.video.files && ep.video.files.video, ep.video && ep.video.files && ep.video.files.cover].filter(Boolean);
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
