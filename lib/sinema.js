// Sinematik film modülü (yalnızca yönetici): konu yazılır, gerisi sırayla yapılır ve her aşamada onay istenir.
// senaryo + karakterler (Claude) → karakter görselleri (fal) → sahne planı (Claude) → sahne kareleri (fal, karakter referanslı)
// → anlatım + müzik (ElevenLabs) → video klipler (fal görselden video) → kurgu (GitHub Actions sinema.yml + ffmpeg) → MP4
// Anahtarlar platformun ortak ortam değişkenlerinden gelir: FAL_KEY, ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID, GITHUB_TOKEN.
// Model seçimleri ve kurgu ayarları settings tablosunda key='sinema' satırında durur.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const P = require('./sinema-prompts');
const A = require('./ajan-prompts');
const TR = require('./tr-sayi');
const { parseReady } = require('./sinema-hazir');

module.exports = function sinema({ on, db, q, send, readBody, storage, ctxFor, logClaude, logUsage, dispatch, publicBase, now }) {
  const T = 'sinema_projects';
  const sleep = ms => new Promise(ok => setTimeout(ok, ms));
  const stamp = () => Date.now().toString(36);
  const STAGES = ['script', 'chars', 'board', 'frames', 'audio', 'videos', 'edit', 'done'];
  const STAGE_NAMES = { script: 'Senaryo ve karakterler', chars: 'Karakter görselleri', board: 'Sahne planı', frames: 'Sahne kareleri', audio: 'Anlatım ve müzik', videos: 'Video klipler', edit: 'Kurgu', done: 'Tamamlandı' };

  /* ---------- tablo: kendi sunucuda açılışta otomatik oluşturulur ---------- */
  function migrate() {
    if (!process.env.DB_REST_URL) return;
    const r = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', process.env.PGDATABASE || 'egitim', '-f', path.join(__dirname, '..', 'deploy', 'sinema.sql')], { encoding: 'utf8', timeout: 30000 });
    if (r.status === 0) console.log('Sinema: tablo hazır');
    else console.error('Sinema: tablo oluşturulamadı —', (r.stderr || (r.error && r.error.message) || '').slice(0, 300));
  }
  migrate();

  /* ---------- panelden girilen API anahtarları (settings key='anahtarlar') ----------
     Sunucudaki .env'e elle yazmaya gerek kalmasın diye: kayıtlı anahtar process.env'e konur,
     böylece platformun tamamı (eğitim videolarının sinematik stili dahil) aynı anahtarı kullanır. */
  const KEY_NAMES = { fal_key: 'FAL_KEY', cf_account: 'CF_ACCOUNT_ID', cf_token: 'CF_API_TOKEN', pollinations_key: 'POLLINATIONS_KEY' };
  async function loadKeys() {
    try {
      const row = await db.one('settings', 'key=eq.anahtarlar');
      const v = (row && row.value) || {};
      for (const [k, env] of Object.entries(KEY_NAMES)) if (v[k]) process.env[env] = v[k];
    } catch (e) { console.error('Anahtarlar okunamadı:', e.message); }
  }
  setTimeout(loadKeys, 1000);

  /* ---------- ayarlar ---------- */
  const FIELDS = [
    { k: 'claude_model', label: 'Claude modeli', group: 'claude', def: () => process.env.CLAUDE_MODEL || 'claude-opus-5-5', options: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], help: 'Senaryo, karakter ve sahne planını yazar (aboneliğinizle, GitHub Actions).' },
    { k: 'image_model', label: 'Görsel modeli (metinden)', group: 'fal', def: 'fal-ai/nano-banana-pro', options: ['fal-ai/nano-banana-pro', 'fal-ai/nano-banana-2', 'fal-ai/nano-banana', 'fal-ai/flux/dev', 'fal-ai/flux-pro/v1.1-ultra'], help: 'Nano Banana Pro ≈ 0,15 $/görsel (sinematik kalite) · Nano Banana 2 ≈ 0,08–0,12 $ (ekonomik).' },
    { k: 'edit_model', label: 'Görsel modeli (karakter referanslı)', group: 'fal', def: 'fal-ai/nano-banana-pro/edit', options: ['fal-ai/nano-banana-2/edit', 'fal-ai/nano-banana/edit', 'fal-ai/nano-banana-pro/edit'], help: 'Karakterlerin her sahnede aynı görünmesi için referans görselleri kullanır.' },
    { k: 'image_resolution', label: 'Görsel çözünürlüğü', group: 'fal', def: '2K', options: ['1K', '2K'] },
    { k: 'video_model', label: 'Video modeli', group: 'fal', def: 'fal-ai/kling-video/v3/pro/image-to-video',
      options: ['fal-ai/kling-video/v3/pro/image-to-video', 'fal-ai/kling-video/v3/standard/image-to-video', 'fal-ai/kling-video/v2.5-turbo/pro/image-to-video', 'fal-ai/veo3.1/fast/image-to-video', 'fal-ai/veo3.1/image-to-video', 'fal-ai/minimax/hailuo-2.3/standard/image-to-video', 'fal-ai/bytedance/seedance/v1.5/pro/image-to-video'],
      help: 'Kling 3 Pro · 1080p ≈ 0,112 $/sn · Kling 3 Standard · 720p ≈ 0,084 $/sn (örnek belgeseller 720p; görüntü dili aynı, %25 ucuz) · Kling 2.5 Turbo ≈ 0,07 $/sn (ekonomik) · Veo 3.1 Fast ≈ 0,10 $/sn · Veo 3.1 ≈ 0,20 $/sn.' },
    { k: 'camera', label: 'Kamera hareketi', group: 'fal', def: 'sakin', options: ['sakin', 'serbest'], help: 'Sakin: yavaş yaklaşma/kaydırma, figüranlar doğal kıpırdar; sert ve hızlı kamera hareketi yok (belgesel-dram dili).' },
    { k: 'video_price', label: 'Video saniye fiyatı ($, boşsa modele göre)', group: 'fal', def: '', help: 'Boş bırakın: fiyat seçilen video modelinden hesaplanır.' },
    { k: 'lipsync', label: 'Dudak senkronu (konuşan karakter)', group: 'fal', def: 'açık', options: ['açık', 'kapalı'], help: 'Karakter konuştuğu sahnelerde video, sese göre ağız hareketiyle yeniden işlenir (Kling LipSync, ≈ 0,07 $ / 5 sn). Konuşmayan sahnelerde karakterlerin ağzı kapalı istenir.' },
    { k: 'parallel', label: 'Aynı anda üretilecek sahne', group: 'fal', def: '3', options: ['1', '2', '3', '4', '6'] },
    { k: 'eleven_voice', label: 'Anlatıcı sesi', group: 'eleven', def: () => process.env.ELEVENLABS_VOICE_ID || '', help: '“Sesleri getir” ile listeden seçin. Boşsa platformun varsayılan sesi kullanılır.' },
    { k: 'eleven_voice_radio', label: 'Radyo spikeri sesi', group: 'eleven', def: '', help: 'Radyo/anons sahneleri. Boşsa anlatıcı sesi, eski radyo filtresiyle.' },
    { k: 'eleven_voice_erkek', label: 'Karakter sesi: erkek', group: 'eleven', def: '' },
    { k: 'eleven_voice_yasli_erkek', label: 'Karakter sesi: yaşlı erkek', group: 'eleven', def: '' },
    { k: 'eleven_voice_kadin', label: 'Karakter sesi: kadın', group: 'eleven', def: '' },
    { k: 'eleven_voice_yasli_kadin', label: 'Karakter sesi: yaşlı kadın', group: 'eleven', def: '' },
    { k: 'eleven_voice_cocuk', label: 'Karakter sesi: çocuk', group: 'eleven', def: '', help: 'Boş bırakılan karakter sesleri için anlatıcı sesi kullanılır.' },
    { k: 'tts_speed', label: 'Okuma hızı (anlatıcı)', group: 'eleven', def: '0.92', options: ['0.85', '0.88', '0.92', '0.96', '1.0', '1.05'], help: '1.0 ElevenLabs\'in normal hızı. Belgesel anlatımı için 0.88–0.92 daha ağır ve anlaşılır. Filme özel hız seslendirme ekranından seçilebilir.' },
    { k: 'eleven_tts_model', label: 'Seslendirme modeli', group: 'eleven', def: () => process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2', options: ['eleven_multilingual_v2', 'eleven_v3', 'eleven_turbo_v2_5'] },
    { k: 'eleven_music_model', label: 'Müzik modeli', group: 'eleven', def: 'music_v1', options: ['music_v1', 'music_v2', 'music_v2_5'] },
    { k: 'title_font', label: 'Ekran yazısı yazı tipi', group: 'kurgu', def: 'daktilo', options: ['daktilo', 'serif', 'sans', 'mono'], help: 'Daktilo: açılış/kapanış kartları ve zaman-yer damgaları eski daktilo yazısıyla.' },
    { k: 'crossfade', label: 'Sahne geçişi (saniye)', group: 'kurgu', def: '0.4', options: ['0', '0.25', '0.4', '0.6', '1'] },
    { k: 'grade', label: 'Renk tonu', group: 'kurgu', def: 'sinematik', options: ['sinematik', 'yok', 'sepya', 'soluk', 'siyah-beyaz'], help: 'Sinematik: hafif soluk, yumuşak kontrastlı film tonu (tarih dramaları). Sepya: eski fotoğraf tonu.' },
    { k: 'grain', label: 'Film greni ve kenar kararması', group: 'kurgu', def: 'yok', options: ['yok', 'hafif', 'belirgin'] },
    { k: 'subtitles', label: 'Konuşma altyazısı', group: 'kurgu', def: 'açık', options: ['açık', 'iki dilli (TR + EN)', 'kelime grupları', 'renkli kelime (karaoke)', 'tek kelime (sarı)', 'kapalı'], help: 'Kelime grupları: konuşma 2–4 kelimelik parçalar hâlinde, sesle eş zamanlı, ortada büyük harflerle (Reels tarzı).' },
    { k: 'sfx', label: 'Ses efektleri (ElevenLabs)', group: 'kurgu', def: 'açık', options: ['açık', 'kapalı'], help: 'Saat tıkırtısı, radyo cızırtısı, kalabalık uğultusu gibi sahne sesleri.' },
    { k: 'sfx_volume', label: 'Ses efekti seviyesi', group: 'kurgu', def: '0.5', options: ['0.25', '0.4', '0.5', '0.7', '1'] },
    { k: 'music_volume', label: 'Müzik seviyesi', group: 'kurgu', def: '0.8', options: ['0.3', '0.5', '0.8', '1'], help: 'Anlatım varsa müzik konuşma sırasında otomatik kısılır.' },
  ];
  let SCACHE = null, SAT = 0;
  async function S() {
    if (SCACHE && Date.now() - SAT < 10000) return SCACHE;
    const row = await db.one('settings', 'key=eq.sinema').catch(() => null);
    const v = (row && row.value) || {};
    const out = {}; for (const f of FIELDS) out[f.k] = v[f.k] != null && v[f.k] !== '' ? String(v[f.k]) : (typeof f.def === 'function' ? f.def() : f.def);
    SCACHE = out; SAT = Date.now(); return out;
  }
  async function saveSettings(patch) {
    const row = await db.one('settings', 'key=eq.sinema').catch(() => null);
    const v = { ...((row && row.value) || {}) };
    for (const f of FIELDS) if (patch[f.k] !== undefined) v[f.k] = String(patch[f.k]).trim();
    if (row) await db.update('settings', 'key=eq.sinema', { value: v, updated_at: now() }); else await db.insert('settings', { key: 'sinema', value: v });
    SCACHE = null;
  }

  /* ---------- fal.ai (kuyruk API) ---------- */
  const falBroke = { at: 0, msg: '' }; // son "bakiye bitti" hatasının zamanı
  function falErr(status, body) {
    const d = body && (body.detail || body.error || body.message);
    const msg = typeof d === 'string' ? d : d ? JSON.stringify(d).slice(0, 400) : 'HTTP ' + status;
    if (status === 402 || /balance|credit|exhausted/i.test(msg)) { falBroke.at = Date.now(); falBroke.msg = 'fal.ai bakiyesi bitti; fal.ai/dashboard/billing adresinden kredi yükleyin.'; return falBroke.msg + ' ' + msg; }
    if (status === 401 || status === 403) return 'fal.ai anahtarı geçersiz (FAL_KEY). ' + msg;
    if (status === 404) return 'fal.ai modeli bulunamadı (model adını Sinema ayarlarından kontrol edin). ' + msg;
    if (/content|safety|policy|nsfw|flagged/i.test(msg)) return 'İçerik filtresine takıldı; sahne tarifini değiştirip tekrar deneyin. ' + msg;
    return 'fal.ai: ' + msg;
  }
  const falKey = () => { if (!process.env.FAL_KEY) throw new Error('fal.ai anahtarı girilmemiş (Sinema → Ayarlar → fal.ai anahtarı)'); return process.env.FAL_KEY; };
  async function falSubmit(model, input) {
    const r = await fetch(`https://queue.fal.run/${model}`, { method: 'POST', headers: { Authorization: 'Key ' + falKey(), 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(falErr(r.status, j));
    return { status_url: j.status_url, response_url: j.response_url, request_id: j.request_id, model };
  }
  async function falWait(h, timeoutMs = 20 * 60 * 1000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const r = await fetch(h.status_url, { headers: { Authorization: 'Key ' + falKey() } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok && r.status !== 202) throw new Error(falErr(r.status, j));
      if (j.status === 'COMPLETED') {
        const rr = await fetch(h.response_url, { headers: { Authorization: 'Key ' + falKey() } });
        const out = await rr.json().catch(() => ({}));
        if (!rr.ok) throw new Error(falErr(rr.status, out));
        if (out.detail && !out.images && !out.video) throw new Error(falErr(422, out));
        return out;
      }
      await sleep(j.status === 'IN_QUEUE' ? 5000 : 4000);
    }
    throw new Error('fal.ai yanıtı zaman aşımına uğradı');
  }
  const falRun = async (m, i) => falWait(await falSubmit(m, i));
  const NEG = 'no text, no captions, no letters, no watermark, no logo, no subtitles';
  const FLUX_SIZE = { '16:9': 'landscape_16_9', '9:16': 'portrait_16_9', '1:1': 'square_hd' };
  const imageInput = (model, prompt, aspect, res) => /flux/.test(model)
    ? { prompt: `${prompt}. ${NEG}`, image_size: FLUX_SIZE[aspect] || 'square_hd', num_images: 1, output_format: 'jpeg', enable_safety_checker: true, ...(/ultra/.test(model) ? { aspect_ratio: aspect } : {}) }
    : { prompt: `${prompt}. ${NEG}`, aspect_ratio: aspect, num_images: 1, output_format: 'jpeg', resolution: res || '1K' };
  const pickImage = out => { const i = out.images && out.images[0]; if (!i || !i.url) throw new Error('fal.ai görsel döndürmedi' + (out.description ? ': ' + String(out.description).slice(0, 200) : '')); return i.url; };
  // Görsel dil: gerçekçi fotoğraf ya da çizim tarzları (karakter, sahne ve mekân görsellerine aynı biçimde uygulanır)
  const LOOKS = {
    cizgi_roman: 'Graphic novel illustration like a modern European comic book: bold clean black ink outlines, cel shading with painterly texture, rich saturated warm colors, dramatic cinematic lighting, highly detailed backgrounds, expressive faces. A drawn illustration, NOT a photograph.',
    sulu_boya: 'Soft watercolor illustration with visible paper texture, loose ink linework, gentle washes of color, delicate light. A painting, NOT a photograph.',
    oyun3d: 'Life-simulation video game 3D render look: glossy stylized 3D game characters with smooth flawless skin, slightly oversized expressive eyes and full lips, clean game-asset hair and clothing, bright even daylight, tidy colorful modern homes, gardens and streets, crisp game-engine render with soft ambient occlusion, in-game camera angles. A video game screenshot, NOT a photograph, no user interface.',
    animasyon: 'Stylized 3D animated feature film look: appealing stylized characters, soft global illumination, rich colors, clean shapes. A 3D animation frame, NOT a photograph.',
    anime: 'Classic hand-drawn 2D animated feature film look: clean expressive character linework, cel-shaded characters, lush hand-painted watercolor-like backgrounds, warm nostalgic cinematic lighting, rich saturated colors, detailed period settings. A 2D animation frame, NOT a photograph, NOT 3D.',
    karikatur: 'Photorealistic cinematic photo with gently exaggerated caricature features: oversized nose, very thick mustache or bushy hair, expressive big eyes and comic facial expressions, but realistic skin texture, real clothing, real objects, real cars and real locations, natural daylight, shallow depth of field, shot on a 35mm lens. Looks like a real comedy film still, not a cartoon, not 3D animation.',
    masal: 'Flat 2D vector storybook cartoon like a modern YouTube story animation: clean bold dark outlines, flat colors with simple soft cel shading, warm saturated palette, expressive cartoon animals and people with consistent designs, tidy detailed flat backgrounds (circus tents, forests, mountains, villages, sunsets), clear staging and readable silhouettes. A flat vector illustration, NOT a photograph, no text.',
    duz_cizgi: 'Flat 2D vector cartoon like a modern animated webcomic: simple flat shapes, clean dark outlines, no gradients, muted teal, beige and brown palette, slightly caricatured characters with big noses and simple dot eyes, clear side-view staging, tidy uncluttered flat backgrounds. A flat cartoon illustration, NOT a photograph, NOT 3D.',
    gravur: 'Vintage engraving / woodcut style black-and-white illustration with fine hatching and cross-hatching, old book plate look. NOT a photograph.',
  };
  const lookOf = p => LOOKS[(p.opts && p.opts.look) || ''] || '';
  const TR_CTX = /t[üu]rk|ankara|[iİı]stanbul|anadolu|cumhuriyet|osmanl|atat[üu]rk|eski[şs]ehir|[iİ]zmir|kad[ıi]k[öo]y/i;
  const flagNote = (p, text) => {
    if (!/\bflags?\b|bunting|pennant|banner/i.test(text || '')) return '';
    if (!TR_CTX.test(JSON.stringify([p.title, p.opts, p.script && { t: p.script.title, e: p.script.era }]))) return '';
    return ' IMPORTANT: every flag in the image is the national flag of Turkey: a plain bright red field with one white crescent moon and one white five-pointed star near the pole side. No stripes, no other colors, no other countries\' flags, no other emblems.';
  };
  const imgUsd = (model, res) => /nano-banana-pro/.test(model) ? 0.15 : /nano-banana-2/.test(model) ? (res === '2K' ? 0.12 : 0.08) : /flux\/dev/.test(model) ? 0.03 : 0.04;
  // Gerçekçi filmlerde ortak sinema dili: örnek tarih belgesellerindeki gibi derinlik, doğal ışık, soluk film tonu, yaşayan arka plan
  const CINE = 'Cinematic film still from a high-budget historical drama, shot on ARRI Alexa with a 35mm lens, shallow depth of field with a softly blurred foreground element framing the shot, natural motivated light, muted slightly desaturated period color palette, soft contrast, subtle film grain, believable background people engaged in everyday activity, authentic period detail.';
  // Ücretsiz görsel: Cloudflare Workers AI (FLUX.1 schnell, günde ~170 görsel bedava; kare üretir, kurgu 16:9'a kırpar)
  // yoksa / kota dolunca Pollinations (FLUX, anahtarsız da çalışır; anahtarsızda 15 sn'de bir istek)
  let pollLast = 0, pollQ = Promise.resolve();
  const pollGate = () => { const prev = pollQ; let rel; pollQ = new Promise(r => rel = r); return prev.then(() => rel); }; // Pollinations istekleri sırayla
  async function freeImage(prompt, aspect) {
    const P = String(prompt).replace(/\s+/g, ' ').slice(0, 1800);
    const wide = aspect === '16:9' ? ' Wide cinematic composition with the main subject in the vertical middle third, important details away from the top and bottom edges.' : aspect === '9:16' ? ' Tall vertical composition, main subject centered.' : '';
    let cfErr = null;
    if (process.env.CF_ACCOUNT_ID && process.env.CF_API_TOKEN) {
      try {
        const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CF_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.CF_API_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: (P + wide).slice(0, 2048), steps: 8 }) });
        const j = await r.json().catch(() => ({}));
        const b64 = j && j.result && j.result.image;
        if (!r.ok || !b64) throw new Error('Cloudflare: ' + ((j.errors && j.errors[0] && j.errors[0].message) || r.status));
        return { url: 'data:image/jpeg;base64,' + b64, usd: 0, note: 'ücretsiz: Cloudflare FLUX schnell' };
      } catch (e) { cfErr = e; console.error('[sinema] ücretsiz görsel (Cloudflare):', e.message); }
    }
    const [w, h] = aspect === '16:9' ? [1280, 720] : aspect === '9:16' ? [720, 1280] : [1024, 1024];
    const key = process.env.POLLINATIONS_KEY;
    for (let i = 0; i < 3; i++) {
      const release = await pollGate(); let r;
      try {
        const wait = (key ? 3000 : 16000) - (Date.now() - pollLast); if (wait > 0) await sleep(wait); // anahtarsız: 15 sn'de bir istek
        const qs = new URLSearchParams({ width: String(w), height: String(h), model: 'flux', seed: String(Math.floor(Math.random() * 1e9)), nologo: 'true', private: 'true', ...(key ? { token: key } : {}) });
        r = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(P)}?${qs}`, key ? { headers: { Authorization: `Bearer ${key}` } } : {}).catch(e => ({ ok: false, status: e.message }));
        if (r.ok && /image/.test(r.headers.get('content-type') || '')) r.buf = Buffer.from(await r.arrayBuffer());
      } finally { pollLast = Date.now(); release(); }
      if (r.buf) return { url: 'data:image/jpeg;base64,' + r.buf.toString('base64'), usd: 0, note: 'ücretsiz: Pollinations FLUX' };
      if (i === 2) throw new Error(`Ücretsiz görsel üretilemedi (${cfErr ? cfErr.message + '; ' : ''}Pollinations: ${r.status}). Ayarlar → Ücretsiz üretim bölümünden Cloudflare bilgilerini girin ya da biraz sonra yeniden deneyin.`);
      await sleep(5000 * (i + 1));
    }
  }
  const charLooks = (p, ids) => (ids || []).map(id => (p.characters || []).find(c => c.id === id)).filter(Boolean).map(c => `${c.name}: ${c.look_en}`).join('; ');
  async function textToImage(prompt, aspect) {
    const s = await S();
    try { return { url: pickImage(await falRun(s.image_model, imageInput(s.image_model, prompt, aspect, s.image_resolution))), usd: imgUsd(s.image_model, s.image_resolution) }; }
    catch (e) {
      if (!/bulunamadı|422|Unprocessable/i.test(e.message) || s.image_model === 'fal-ai/flux/dev') throw e;
      return { url: pickImage(await falRun('fal-ai/flux/dev', imageInput('fal-ai/flux/dev', prompt, aspect))), usd: 0.03, note: 'yedek model: flux/dev' };
    }
  }
  async function imageWithRefs(prompt, refUrls, aspect, look) {
    if (!refUrls.length) return textToImage(look ? `${prompt}. STYLE: ${look}` : prompt, aspect);
    const s = await S();
    const p = look ? `${prompt}. Use the reference image(s) only for the identity, face, hair and costume of the character(s); create a completely new image with new composition, pose and setting as described. STYLE: ${look}`
      : `${prompt}. Use the reference image(s) only for the identity, face, hair and costume of the character(s); create a completely new cinematic photograph with new composition, pose and setting as described. Photorealistic film still.`;
    return { url: pickImage(await falRun(s.edit_model, { ...imageInput(s.edit_model, p, aspect, s.image_resolution), image_urls: refUrls.slice(0, 6) })), usd: imgUsd(s.edit_model, s.image_resolution) };
  }
  // Kullanıcının yüklediği karakter referansı (fotoğraf ya da çizim): kimliği koruyarak filmin görsel diline göre yeniden çizilir
  async function restyleChar(srcUrl, c, p) {
    const s = await S(); const lk = lookOf(p);
    const prompt = `Create a character reference portrait, waist-up, facing the viewer at a slight three-quarter angle, of the person in the reference image. Keep their identity recognizable: face shape, eyes, hair, facial hair, glasses, skin tone and distinctive features. ${c.look_en ? 'Costume and details: ' + c.look_en + '.' : ''} Plain simple background. ${lk ? 'STYLE: ' + lk : 'Cinematic photorealistic portrait, soft natural light, ' + ((p.script && p.script.look) || '')}`;
    return { url: pickImage(await falRun(s.edit_model, { ...imageInput(s.edit_model, prompt, '1:1', s.image_resolution), image_urls: [srcUrl] })), usd: 0.08 };
  }
  // Kullanıcının gerçek mekân görseli: mekân aynen korunur, ölçü/etiket işaretleri silinir, içine kişiler yerleştirilir
  async function imageInPlace(prompt, placeUrl, refUrls, aspect, look) {
    const s = await S();
    const p = `${prompt}. The FIRST image is the exact real location: keep its architecture, layout, materials, colors, furniture, lighting, signage and logos exactly as they are, from a similar camera viewpoint. Completely remove any dimension lines, arrows, measurement numbers, annotation labels and info boxes drawn on top of the image. Place the described people naturally inside this space with correct scale, perspective, shadows and lighting. ${refUrls.length ? 'The other images are character references for faces and clothing only. ' : ''}${look ? 'Render the whole image (place and people) in this style: ' + look : 'Photorealistic photograph, natural candid moment.'}`;
    return { url: pickImage(await falRun(s.edit_model, { ...imageInput(s.edit_model, p, aspect, s.image_resolution), image_urls: [placeUrl, ...refUrls].slice(0, 6) })), usd: 0.08 };
  }
  // Mevcut görseli kullanıcının Türkçe düzeltme isteğine göre değiştirir (gerisi aynı kalır)
  async function fixImage(srcUrl, fix, refUrls, aspect, extra = '') {
    const s = await S();
    const prompt = `Edit the FIRST image according to this instruction, written in Turkish: "${fix}". Change only what the instruction asks for; keep the composition, camera angle, characters, faces, art style, colors and everything else exactly the same.${refUrls.length ? ' The other images are character references: keep those characters looking exactly like them.' : ''}${extra}`;
    return { url: pickImage(await falRun(s.edit_model, { ...imageInput(s.edit_model, prompt, aspect, s.image_resolution), image_urls: [srcUrl, ...refUrls].slice(0, 6) })), usd: 0.08 };
  }
  let CAM = 'sakin';
  function videoInput(model, prompt, imageUrl, sec, aspect, neg = '') {
    const p = `${prompt}. ${CAM === 'sakin' ? 'Slow, steady cinematic camera movement only (gentle push-in or slow drift), no fast pans, no handheld shake, no zoom bursts; people and background figures move naturally and subtly. ' : ''}Cinematic, realistic motion, stable faces, no text.`;
    if (/veo/.test(model)) return { prompt: p, image_url: imageUrl, duration: sec <= 4 ? '4s' : sec <= 6 ? '6s' : '8s', aspect_ratio: aspect === '9:16' || aspect === '16:9' ? aspect : 'auto', resolution: '720p', generate_audio: false };
    if (/kling-video\/v3|kling\/v4/.test(model)) return { prompt: p, start_image_url: imageUrl, image_url: imageUrl, duration: String(Math.max(3, Math.min(15, Math.round(sec)))), generate_audio: false, negative_prompt: 'blur, distort, low quality, text, watermark, frozen people, static slideshow, morphing faces' + neg };
    if (/kling/.test(model)) return { prompt: p, image_url: imageUrl, duration: sec > 7 ? '10' : '5', negative_prompt: 'blur, distort, low quality, text, watermark' + neg, cfg_scale: 0.5 };
    if (/hailuo|minimax/.test(model)) return { prompt: p, image_url: imageUrl, duration: sec > 8 ? '10' : '6', prompt_optimizer: false };
    if (/seedance/.test(model)) return { prompt: p, image_url: imageUrl, duration: String(Math.max(4, Math.min(12, Math.round(sec)))), resolution: '720p', generate_audio: false };
    return { prompt: p, image_url: imageUrl, duration: String(Math.round(sec)) };
  }
  // Video saniye fiyatı (ses kapalı): ayarda elle yazılmışsa o, yoksa modelin liste fiyatı
  const VPRICE = [[/kling-video\/v3\/standard/, 0.084], [/kling-video\/v3/, 0.112], [/kling-video\/v2\.5/, 0.07], [/veo3\.1\/fast/, 0.10], [/veo3\.1/, 0.20], [/hailuo|minimax/, 0.045], [/seedance/, 0.05]];
  const priceOf = (model, manual) => +manual > 0 ? +manual : ((VPRICE.find(([re]) => re.test(model || '')) || [0, 0.07])[1]);
  function videoSeconds(model, sec) {
    if (/veo/.test(model)) return sec <= 4 ? 4 : sec <= 6 ? 6 : 8;
    if (/kling-video\/v3|kling\/v4/.test(model)) return Math.max(3, Math.min(15, Math.round(sec)));
    if (/kling/.test(model)) return sec > 7 ? 10 : 5;
    if (/hailuo|minimax/.test(model)) return sec > 8 ? 10 : 6;
    if (/seedance/.test(model)) return Math.max(4, Math.min(12, Math.round(sec)));
    return Math.round(sec);
  }
  const pickVideo = out => { const v = out.video || (out.videos && out.videos[0]); if (!v || !v.url) throw new Error('fal.ai video döndürmedi'); return v.url; };

  /* ---------- ElevenLabs ---------- */
  const elKey = () => { if (!process.env.ELEVENLABS_API_KEY) throw new Error('ELEVENLABS_API_KEY tanımlı değil (sunucudaki .env dosyası)'); return process.env.ELEVENLABS_API_KEY; };
  async function elFail(r, what) {
    const t = await r.text().catch(() => ''); let m = t;
    try { const j = JSON.parse(t); m = (j.detail && (j.detail.message || j.detail.status || JSON.stringify(j.detail))) || t; } catch { }
    if (/quota|credits/i.test(m)) m = 'ElevenLabs kredisi yetersiz. ' + m;
    return new Error(`ElevenLabs ${what}: ${String(m).slice(0, 300)}`);
  }
  // ctx: { prev, next } — komşu planların sözleri. ElevenLabs bunları vurgu ve tonlamayı planlar arasında sürdürmek için kullanır
  // (planlar ayrı ayrı seslendirilse de anlatım tek nefes gibi akar). eleven_v3 bu alanları desteklemediği için orada gönderilmez.
  async function speak(text, voiceId, lexicon, ctx = {}) {
    const s = await S(); const voice = voiceId || s.eleven_voice || process.env.ELEVENLABS_VOICE_ID;
    if (!voice) throw new Error('Anlatıcı sesi seçilmemiş (Sinema → Ayarlar → Sesleri getir)');
    const sp = TR.speakable(text, lexicon);   // sayılar yazıyla, sözlükteki adlar telaffuzuyla okunur; altyazıda özgün yazım korunur
    const speed = Math.max(0.7, Math.min(1.2, +ctx.speed || +s.tts_speed || 1));
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': elKey(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text: sp.text, model_id: s.eleven_tts_model, ...(!/v3/.test(String(s.eleven_tts_model || '')) && ctx.prev ? { previous_text: TR.speakable(ctx.prev, lexicon).text.slice(-1000) } : {}), ...(!/v3/.test(String(s.eleven_tts_model || '')) && ctx.next ? { next_text: TR.speakable(ctx.next, lexicon).text.slice(0, 1000) } : {}), voice_settings: { stability: 0.45, similarity_boost: 0.6, style: 0.3, use_speaker_boost: false, ...(Math.abs(speed - 1) > 0.001 ? { speed } : {}) } }) });
    if (!r.ok) throw await elFail(r, 'seslendirme');
    const j = await r.json(); const al = j.alignment || {}; const ends = al.character_end_times_seconds || [];
    const ws = (al.characters || []).length === sp.text.length ? sp.map.map(m => [(al.character_start_times_seconds || [])[m.start] || 0, m.word]) : null;
    return { buf: Buffer.from(j.audio_base64, 'base64'), seconds: ends.length ? ends[ends.length - 1] : text.length / 14, chunks: chunksOf(al, 4, ws), words: chunksOf(al, 1, ws) };
  }
  // Kelime grubu altyazısı: konuşmayı 2–4 kelimelik parçalara böler, her parçanın sesteki başlangıç zamanıyla
  function chunksOf(al, maxWords = 4, given = null) {
    const ch = al.characters || [], st = al.character_start_times_seconds || []; if (!ch.length && !given) return [];
    const words = given ? given.slice() : []; let cur = '', t0 = null;
    if (!given) ch.forEach((c, i) => { if (/\s/.test(c)) { if (cur) words.push([t0, cur]); cur = ''; t0 = null; } else { if (t0 == null) t0 = st[i] || 0; cur += c; } });
    if (!given && cur) words.push([t0, cur]);
    const out = []; let g = [];
    words.forEach(([t, w], i) => { g.push([t, w]); const len = g.map(x => x[1]).join(' ').length; if (g.length >= maxWords || len > 22 || /[.,;:!?…]$/.test(w) || i === words.length - 1) { out.push({ t: +g[0][0].toFixed(2), txt: g.map(x => x[1]).join(' ') }); g = []; } });
    return out;
  }
  // Ses kaydını yazıya döker (ElevenLabs Scribe): kelime kelime zamanlı metin
  async function transcribe(path) {
    const src = await fetch(await urlOf(path, 2)); if (!src.ok) throw new Error('Ses kaydı okunamadı: HTTP ' + src.status);
    const blob = new Blob([await src.arrayBuffer()], { type: src.headers.get('content-type') || 'application/octet-stream' });
    let last;
    for (const model of ['scribe_v2', 'scribe_v1']) {
      const fd = new FormData();
      fd.append('model_id', model); fd.append('file', blob, path.split('/').pop()); fd.append('language_code', 'tr');
      fd.append('diarize', 'true'); fd.append('timestamps_granularity', 'word'); fd.append('tag_audio_events', 'false');
      const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': elKey() }, body: fd });
      if (r.ok) {
        const j = await r.json();
        const words = (j.words || []).filter(w => w.type === 'word' && String(w.text).trim()).map(w => ({ w: String(w.text).trim(), s: +(+w.start).toFixed(2), e: +(+w.end).toFixed(2), sp: w.speaker_id || '' }));
        if (!words.length) throw new Error('Kayıtta konuşma bulunamadı');
        return { text: j.text || words.map(w => w.w).join(' '), words, sec: words[words.length - 1].e };
      }
      last = await elFail(r, 'yazıya dökme');
      if (!/model|invalid|not found|unprocessable/i.test(last.message)) throw last;
    }
    throw last;
  }
  // Kelimeleri cümle/duraklama sınırlarından kısa parçalara böler (sahne planında her parça numaralanır)
  function segmentsOf(words) {
    const out = []; let g = [];
    words.forEach((w, i) => {
      g.push(i); const nx = words[i + 1];
      const pause = nx ? nx.s - w.e : 9, txt = g.map(k => words[k].w).join(' ');
      if (!nx || /[.!?…]$/.test(w.w) || (/[,;:]$/.test(w.w) && g.length >= 4) || pause > 0.7 || g.length >= 14 || txt.length > 80) { out.push({ i: out.length + 1, a: g[0], b: g[g.length - 1], t0: words[g[0]].s, t1: w.e, text: txt }); g = []; }
    });
    return out;
  }
  // Sahne konuşmasının sesi: radyo spikeri, karakterin türüne göre ses ya da anlatıcı
  function voiceFor(p, sc, s) {
    if (sc.speaker === 'radyo') return s.eleven_voice_radio || null;
    const c = (p.characters || []).find(c => c.id === sc.speaker);
    const cv = (p.opts && p.opts.char_voices) || {};
    if (c && cv[c.id]) return cv[c.id]; // filmde bu karaktere özel seçilen ses
    if (c && c.voice && s['eleven_voice_' + c.voice]) return s['eleven_voice_' + c.voice];
    return (p.opts && p.opts.narrator_voice) || null; // filme özel anlatıcı sesi; yoksa Ayarlar'daki varsayılan
  }
  async function sfxSound(text, seconds) {
    const r = await fetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': elKey(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text, duration_seconds: Math.max(1, Math.min(22, seconds)), prompt_influence: 0.45 }) });
    if (!r.ok) throw await elFail(r, 'ses efekti');
    return Buffer.from(await r.arrayBuffer());
  }
  async function music(prompt, seconds) {
    const s = await S();
    const r = await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': elKey(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, music_length_ms: Math.max(10000, Math.min(300000, Math.round(seconds * 1000))), force_instrumental: true, model_id: s.eleven_music_model }) });
    if (!r.ok) throw await elFail(r, 'müzik');
    return Buffer.from(await r.arrayBuffer());
  }
  async function voices() {
    const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': elKey() } });
    if (!r.ok) throw await elFail(r, 'ses listesi');
    return ((await r.json()).voices || []).map(v => ({ id: v.voice_id, name: v.name, labels: v.labels || {}, category: v.category || '', preview: v.preview_url || '' }));
  }

  /* ---------- depolama: yollar saklanır, arayüze ve fal'a süreli imzalı adres verilir ---------- */
  const URLS = new Map();
  async function urlOf(p, hours = 6) {
    if (!p) return null;
    const c = URLS.get(p); if (c && c.exp > Date.now() + 3600e3) return c.url;
    const url = await storage.signedUrl(p, hours * 3600); URLS.set(p, { url, exp: Date.now() + hours * 3600e3 }); return url;
  }
  async function saveRemote(url, p, type) {
    let buf, last;
    for (let i = 0; i < 4 && !buf; i++) {
      try { const r = await fetch(url); if (!r.ok) throw new Error('Dosya indirilemedi: ' + r.status); buf = Buffer.from(await r.arrayBuffer()); }
      catch (e) { last = e; await sleep(1500 * (i + 1)); }
    }
    if (!buf) throw last;
    return storage.upload(p, buf, type);
  }
  const fp = (id, sub, name) => `sinema/${id}/${sub}/${name}`;

  /* ---------- proje güncelleme kilidi ---------- */
  const locks = new Map();
  async function mutate(id, fn) {
    const prev = locks.get(id) || Promise.resolve();
    let release; const mine = new Promise(r => release = r);
    locks.set(id, prev.then(() => mine));
    await prev;
    try {
      const p = await db.one(T, `id=eq.${q(id)}`);
      if (!p) throw new Error('Proje bulunamadı');
      const before = JSON.stringify(p);
      await fn(p);
      if (JSON.stringify(p) !== before) {
        const patch = {}; for (const k of ['title', 'opts', 'stage', 'status', 'progress', 'error', 'auto', 'script', 'characters', 'scenes', 'audio', 'final']) patch[k] = p[k];
        patch.updated_at = now();
        await db.update(T, `id=eq.${q(id)}`, patch);
      }
      return p;
    } finally { release(); if (locks.get(id) === mine) locks.delete(id); }
  }
  const setState = (id, patch) => mutate(id, p => { Object.assign(p, patch); });
  const progress = (id, text) => setState(id, { progress: { text } }).catch(() => {});
  const usage = (id, provider, what, usd, detail) => logUsage(null, provider, Math.round((+usd || 0) * 1000), 'sinema: ' + what, { sinema_id: id, usd: +(+usd || 0).toFixed(3), ...(detail || {}) });
  // fal.ai bakiyesi biterse kalan öğeler boşuna denenmez: sıra durur, aşama tek bir "bakiye bitti" hatasıyla biter
  async function pool(items, n, fn) {
    const t0 = Date.now(); let i = 0;
    await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => { while (i < items.length && falBroke.at < t0) { const k = i++; await fn(items[k], k); } }));
    if (falBroke.at >= t0) throw new Error(`${falBroke.msg} Kalan ${items.length - i} öğe denenmedi; kredi yükledikten sonra "Tekrar dene"ye basın, çizilmiş olanlar korunur.`);
  }

  async function askClaude(id, system, user, label) {
    await progress(id, `Claude ${label} (GitHub Actions'ta, 1–3 dk)…`);
    const s = await S();
    const [res] = await ctxFor(null, 'sinema').viaActions([{ system, user }], s.claude_model);
    if (!res || res.error) throw new Error('Claude: ' + ((res && res.error) || 'yanıt yok'));
    if (res.usage) logClaude(null, [res.usage], 'sinema').catch(() => {});
    try { return P.extractJson(res.text); } catch (e) { throw new Error('Claude yanıtı okunamadı: ' + e.message); }
  }

  /* ---------- yardımcı ajanlar: kostüm ve teçhizat, isim ve telaffuz ---------- */
  async function askMany(id, items, label) {
    await progress(id, `${label} (GitHub Actions'ta, 1–3 dk)…`);
    const s = await S();
    const res = await ctxFor(null, 'sinema').viaActions(items, s.claude_model);
    logClaude(null, res.map(r => r && r.usage).filter(Boolean), 'sinema: yardımcı ajanlar').catch(() => {});
    return res.map(r => { try { if (!r || r.error) throw new Error((r && r.error) || 'yanıt yok'); return P.extractJson(r.text); } catch (e) { return { error: String(e.message).slice(0, 300) }; } });
  }
  const eraYear = p => { const m = String((p.script && p.script.era) || p.topic || '').match(/\b(1[0-9]{3})\b/); return m ? +m[1] : null; };
  // Kostüm ajanı yalnızca tarihî filmlerde çalışır (araştırma kaynaklı ya da 1950 öncesi dönem); okul/tanıtım filmlerinde gerekmez
  const isHistorical = p => !!(p.opts && p.opts.source) || ((eraYear(p) || 9999) < 1950);
  const seriesRules = p => (p.opts && p.opts.source && p.opts.notes) || '';
  // Senaryodan sonra: henüz çizilmemiş karakterlerin görünüş tariflerini döneme göre denetle ve düzelt
  async function periodCheckChars(id) {
    const p = await one(id);
    if (!isHistorical(p)) return;
    const list = (p.characters || []).filter(c => c.look_en && !c.image).map(c => ({ id: c.id, who: `${c.name} — ${c.role || ''}`, look_en: c.look_en }));
    if (!list.length) return;
    const [j] = await askMany(id, [{ system: A.COSTUME_SYSTEM, user: A.costumeUser(p.script && p.script.era, seriesRules(p), list) }], 'Kostüm ve teçhizat ajanı karakterleri denetliyor');
    if (j.error) return mutate(id, p => { p.script = { ...p.script, period_check: { error: j.error } }; });
    await mutate(id, p => {
      for (const it of j.items || []) { const c = (p.characters || []).find(c => c.id === it.id); if (c && !c.image && it.fixed_en) { c.look_en = String(it.fixed_en).slice(0, 2000); c.period_note = (it.changes || []).join(' · ').slice(0, 600); } }
      p.script = { ...p.script, period_check: { summary: j.summary || '', fixed: (j.items || []).length } };
    });
  }
  // Sahne planından sonra: sahne tariflerini döneme göre denetle (kostüm ajanı) ve anlatımdaki adlar için telaffuz sözlüğü çıkar (isim ajanı)
  async function reviewBoard(id) {
    const p = await one(id);
    const hist = isHistorical(p);
    const scenes = (p.scenes || []).filter(x => !x.card && x.image_en).map(x => ({ id: String(x.n), what: x.what, image_en: x.image_en }));
    const text = (p.scenes || []).map(x => [x.narration, x.overlay].filter(Boolean).join(' ')).filter(Boolean).join('\n');
    const items = [];
    if (hist && scenes.length) items.push({ k: 'costume', system: A.COSTUME_SYSTEM, user: A.costumeUser(p.script && p.script.era, seriesRules(p), scenes) });
    if (p.opts.narration && !p.opts.source_audio && text.trim()) items.push({ k: 'lex', system: A.LEXICON_SYSTEM, user: A.lexiconUser(text, p.opts.lexicon || []) });
    if (!items.length) return;
    const out = await askMany(id, items.map(({ system, user }) => ({ system, user })), items.length > 1 ? 'Kostüm ve telaffuz ajanları sahne planını denetliyor' : items[0].k === 'costume' ? 'Kostüm ve teçhizat ajanı sahneleri denetliyor' : 'İsim ve telaffuz ajanı anlatımı okuyor');
    await mutate(id, p => {
      items.forEach((it, i) => {
        const j = out[i];
        if (it.k === 'costume') {
          if (j.error) { p.opts = { ...p.opts, review: { ...(p.opts.review || {}), costume_error: j.error } }; return; }
          for (const f of j.items || []) { const x = (p.scenes || []).find(x => String(x.n) === String(f.id)); if (x && !x.image && f.fixed_en) { x.image_en = String(f.fixed_en).slice(0, 3000); x.period_note = (f.changes || []).join(' · ').slice(0, 600); } }
          p.opts = { ...p.opts, review: { ...(p.opts.review || {}), costume: j.summary || '', costume_fixed: (j.items || []).length } };
        } else {
          if (j.error) { p.opts = { ...p.opts, review: { ...(p.opts.review || {}), lex_error: j.error } }; return; }
          const lex = [...(p.opts.lexicon || [])];
          for (const e of j.entries || []) if (e && e.w && e.say && !lex.some(x => x.w === e.w)) lex.push({ w: String(e.w).slice(0, 80), say: String(e.say).slice(0, 80) });
          p.opts = { ...p.opts, lexicon: lex.slice(0, 300), review: { ...(p.opts.review || {}), spelling: j.spelling || [] } };
        }
      });
    });
  }

  /* ---------- çeviri ve altyazı ajanı: bitmiş filmin Türkçe / İngilizce / Arapça SRT altyazısı ---------- */
  const srtTime = t => { const ms = Math.max(0, Math.round(t * 1000)); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
  // Altyazı satırları: kurgunun gerçek zaman çizelgesi (render'ın döndürdüğü sahne başlangıçları) + her sahnenin seslendirme süresi.
  // Sahnenin sözü cümlelere bölünür; her cümle, uzunluğu oranında seslendirme süresine yayılır. Uzun cümleler virgülden bölünür.
  function subtitleLines(p) {
    const tl = (p.final && p.final.timeline) || [];
    if (!tl.length) throw new Error('Bu film altyazı özelliğinden önce kurgulanmış; "Kurguyu yeniden yap"tan sonra altyazı hazırlanabilir');
    const rec = !!p.opts.source_audio, out = [];
    for (const t of tl) {
      const x = (p.scenes || []).find(s => s.n === t.n); if (!x || !(x.narration || '').trim() || (!x.voice && !rec)) continue;
      const off = t.start + (rec ? 0 : 0.25), span = Math.max(0.8, Math.min(t.dur - (rec ? 0.05 : 0.3), rec ? t.dur : (x.voice_sec || 2) + 0.3));
      const parts = x.narration.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/).flatMap(c => c.length <= 84 ? [c] : c.split(/(?<=[,;:])\s+/)).filter(Boolean);
      const total = parts.reduce((a, c) => a + c.length, 0) || 1; let acc = 0;
      for (const c of parts) { const a = off + span * acc / total; acc += c.length; out.push({ i: out.length, a, b: off + span * acc / total, text: c }); }
    }
    if (!out.length) throw new Error('Filmde seslendirilmiş söz yok');
    return out;
  }
  const toSrt = lines => lines.map((l, k) => `${k + 1}\n${srtTime(l.a)} --> ${srtTime(Math.max(l.b, l.a + 0.6))}\n${l.text}\n`).join('\n');
  async function makeSubtitles(id, lang) {
    const p = await one(id);
    const lines = subtitleLines(p);
    let tr = lines;
    if (lang !== 'tr') {
      const names = ((p.opts.review && p.opts.review.spelling) || []).map(x => x.use);
      const j = await askClaude(id, A.SUBTITLE_SYSTEM, A.subtitleUser(lang, lines.map(l => ({ i: l.i, text: l.text })), names), `altyazıyı ${A.LANG_NAME[lang]}ye çeviriyor`);
      const by = Object.fromEntries((j.lines || []).map(l => [+l.i, String(l.text || '').trim()]));
      const missing = lines.filter(l => !by[l.i]).length;
      if (missing > lines.length / 5) throw new Error(`Çeviri eksik döndü (${missing}/${lines.length} satır); tekrar deneyin`);
      tr = lines.map(l => ({ ...l, text: by[l.i] || l.text }));
    }
    const srt = (lang === 'ar' ? '\ufeff' : '') + toSrt(tr);
    const path = fp(id, 'subs', `film-${lang}-${stamp()}.srt`);
    await storage.upload(path, Buffer.from(srt, 'utf8'), 'application/x-subrip');
    await mutate(id, p => { if (!p.final) return; p.final = { ...p.final, subs: { ...(p.final.subs || {}), [lang]: { path, at: now(), lines: tr.length } } }; });
  }

  /* ---------- aşamalar ---------- */
  const running = new Set();
  // Sahnede seslendirmeyi sahnedeki bir karakter mi yapıyor (anlatıcı / radyo değil)?
  const speaks = x => !!(x.voice && x.speaker && x.speaker !== 'anlatici' && x.speaker !== 'radyo' && (x.chars || []).includes(x.speaker));
  const LIPSYNC_MODEL = 'fal-ai/kling-video/lipsync/audio-to-video';
  // Konuşan karakterin ağzını seslendirmeye göre yeniden işler (Kling LipSync). Hata olursa orijinal klip kalır.
  async function lipsyncScene(id, n) {
    const p = await one(id); const x = p.scenes.find(x => x.n === n);
    if (!x || !x.video || !speaks(x)) return;
    const note = t => mutate(id, p => { const y = p.scenes.find(y => y.n === n); y.lip_note = t; });
    const vsec = x.video_sec || x.sec || 5;
    if ((x.voice_sec || 0) < 2) return note('Replik 2 saniyeden kısa; dudak senkronu atlandı.');
    if ((x.voice_sec || 0) > vsec + 0.1) return note(`Replik (${x.voice_sec} sn) klipten (${vsec} sn) uzun; dudak senkronu atlandı. Sahne süresini uzatıp klibi yeniden üretin.`);
    const raw = x.video_raw || x.video;
    try {
      const h = await falSubmit(LIPSYNC_MODEL, { video_url: await urlOf(raw, 24), audio_url: await urlOf(x.voice, 24) });
      const out = await falWait(h);
      const saved = await saveRemote(pickVideo(out), fp(id, 'clips', `s${n}-lip-${stamp()}.mp4`), 'video/mp4');
      usage(id, 'fal', 'dudak senkronu', Math.ceil(vsec / 5) * 5 * 0.014, { model: LIPSYNC_MODEL, sec: vsec });
      await mutate(id, p => { const y = p.scenes.find(y => y.n === n); y.video_raw = raw; y.video = saved; y.lipsync = true; y.lip_note = null; });
    } catch (e) { await note('Dudak senkronu yapılamadı: ' + e.message.slice(0, 200)); }
  }
  function start(id, stage, args) {
    const key = id + ':' + stage;
    if (running.has(key)) return;
    running.add(key);
    (async () => {
      try {
        await setState(id, { stage, status: 'working', error: null, progress: { text: 'Başlıyor…' } });
        await RUN[stage](id, args || {});
        const p = await mutate(id, p => { p.status = 'review'; p.progress = null; });
        if (p.auto && stage !== 'done' && !hasErrors(p, stage)) await advance(id);
      } catch (e) {
        console.error(`[sinema ${id}] ${stage}:`, e.message);
        await setState(id, { status: 'error', error: e.message, progress: null }).catch(() => {});
      } finally { running.delete(key); }
    })();
  }
  function hasErrors(p, stage) {
    if (stage === 'audio' && p.audio && p.audio.error) return true;
    const list = stage === 'chars' ? p.characters : ['frames', 'audio', 'videos'].includes(stage) ? p.scenes : null;
    return !!(list && list.some(x => x.error));
  }
  async function advance(id) {
    const p = await db.one(T, `id=eq.${q(id)}&select=stage`);
    let next = STAGES[STAGES.indexOf(p.stage) + 1];
    if (!next) return;
    if (next === 'videos') { const f = await db.one(T, `id=eq.${q(id)}&select=opts`); if (f && f.opts && (f.opts.motion === 'kamera' || f.opts.ready)) next = 'edit'; }
    if (next === 'done') return setState(id, { stage: 'done', status: 'review' });
    start(id, next);
  }
  const one = id => db.one(T, `id=eq.${q(id)}`);

  // Anlatıcı önce: senaryodaki anlatımı (monologue) tek ses olarak seslendir; kelime zamanlarıyla kayıt gibi kullan (sahneler sese göre kurgulanır)
  // Doğrulama ajanı: senaryonun "doğrulayın" listesini web'de kaynaklarla denetler (GitHub Actions'ta, web araması açık)
  async function factCheck(id) {
    const p = await one(id);
    const claims = ((p.script && p.script.check) || []).map(c => String(c).replace(/\s*[—-]\s*(kaynağı )?doğrulay[ıi]n\.?$/i, '').trim()).filter(Boolean).slice(0, 15);
    if (!claims.length) return;
    await progress(id, `Doğrulama ajanı ${claims.length} bilgiyi web'de kaynaklarla denetliyor (3–8 dk)…`);
    const sc = p.script || {};
    const text = [sc.synopsis, ...((sc.monologue || []).map(m => m.text)), ...((sc.beats || []).map(b => `${b.name}: ${b.summary}`))].filter(Boolean).join('\n');
    const s = await S();
    const [res] = await ctxFor(null, 'sinema_dogrulama').viaActions([{ system: A.FACTCHECK_SYSTEM, user: A.factcheckUser(sc.title, sc.era, text, claims), web: true, max_turns: 60, timeout_min: 25 }], s.claude_model, { timeoutMin: 40 });
    if (!res || res.error) throw new Error('Doğrulama ajanı: ' + ((res && res.error) || 'yanıt yok'));
    if (res.usage) logClaude(null, [res.usage], 'sinema').catch(() => {});
    const j = P.extractJson(res.text);
    const V = ['dogru', 'kismen', 'yanlis', 'belirsiz'];
    const norm = (x, claim) => ({ claim: String(claim || x.claim || '').slice(0, 400), verdict: V.includes(x.verdict) ? x.verdict : 'belirsiz', note: String(x.note || '').slice(0, 600), fix: String(x.fix || '').slice(0, 400), sources: (Array.isArray(x.sources) ? x.sources : []).filter(u => u && /^https?:\/\//.test(u.url)).slice(0, 3).map(u => ({ title: String(u.title || u.url).slice(0, 160), url: String(u.url).slice(0, 500) })) });
    const items = claims.map((c, k) => norm((j.items || []).find(x => +x.i === k + 1) || (j.items || [])[k] || {}, c));
    const extra = (j.extra || []).slice(0, 5).map(x => norm(x));
    await mutate(id, x => { x.opts = { ...x.opts, factcheck: { at: new Date().toISOString(), items, extra } }; });
  }
  const SIL = require('fs').readFileSync(require('path').join(__dirname, 'assets', 'sessiz-035.mp3')); // 0,35 sn sessizlik birimi
  // Duraklama: anlatım parçalara bölünür, parçalar arasına sessizlik konur (birim = 0,35 sn)
  //  paragraf (boş satır) > konu (satır başı) > cümle (yalnız "cümle" modunda)
  const PAUSES = { kisa: { para: 2, line: 1, sent: 0 }, orta: { para: 3, line: 2, sent: 1 }, uzun: { para: 4, line: 3, sent: 1 } };
  function monoChunks(paras, mode) {
    const out = [];
    paras.forEach((para, pi) => para.split(/\n+/).map(x => x.trim()).filter(Boolean).forEach((line, li) => {
      const sents = mode === 'cumle' ? line.split(/(?<=[.!?…])\s+(?=[^a-zçğıöşü])/).map(x => x.trim()).filter(Boolean) : [line];
      sents.forEach((t, si) => out.push({ text: t, gap: !out.length ? null : si > 0 ? 'sent' : li > 0 ? 'line' : 'para' }));
    }));
    return out;
  }
  // Seslendirme ajanı: satır başı olmayan anlatımı konu satırlarına böler; kelimeler aynen kalmazsa sonucu kullanmaz
  async function paceMonologue(id, p) {
    const mono = ((p.script && p.script.monologue) || []).map(m => String((m && m.text) || '').trim());
    const need = mono.some(t => !t.includes('\n') && (t.match(/[.!?…](\s|$)/g) || []).length >= 3);
    if (!need || p.opts.pace === false) return p;
    try {
      await progress(id, 'Seslendirme ajanı konu aralarını ve duraklamaları ayarlıyor…');
      const j = await askClaude(id, A.PACING_SYSTEM, A.pacingUser(mono), 'anlatımı satırlara bölüyor');
      const out = (j && j.paragraphs) || [];
      const norm = x => String(x).replace(/\s+/g, ' ').trim();
      if (out.length !== mono.length) throw new Error('paragraf sayısı değişti');
      const paced = out.map((lines, i) => { const t = (Array.isArray(lines) ? lines : [lines]).map(x => String(x).trim()).filter(Boolean).join('\n'); if (norm(t) !== norm(mono[i])) throw new Error(`${i + 1}. paragrafta metin değişti`); return t; });
      return await mutate(id, x => { const old = (x.script && x.script.monologue) || []; x.script = { ...x.script, monologue: old.map((m, i) => ({ ...m, text: paced[i] ?? m.text })) }; });
    } catch (e) { console.error('[sinema] seslendirme ajanı:', e.message); return p; }
  }
  async function synthMonologue(id, p) {
    p = await paceMonologue(id, p);
    const mono = ((p.script && p.script.monologue) || []).map(m => String((m && m.text) || '').trim()).filter(Boolean);
    if (!mono.length) throw new Error('Senaryoda anlatım metni yok; senaryoyu düzeltmeyle yeniden yazdırın');
    const s = await S();
    // Önce telaffuz sözlüğü (isim ajanı): ses bir kez üretileceği için adlar doğru okunsun
    try {
      await progress(id, 'İsim ve telaffuz ajanı anlatımı denetliyor…');
      const j = await askClaude(id, A.LEXICON_SYSTEM, A.lexiconUser(mono.join('\n'), p.opts.lexicon || []), 'telaffuz sözlüğünü hazırlıyor');
      const lex = [...(p.opts.lexicon || [])];
      for (const e of (j && j.entries) || []) if (e && e.w && e.say && !lex.some(x => x.w === e.w)) lex.push({ w: String(e.w).slice(0, 80), say: String(e.say).slice(0, 80) });
      p = await mutate(id, x => { x.opts = { ...x.opts, lexicon: lex.slice(0, 300), review: { ...(x.opts.review || {}), spelling: (j && j.spelling) || [] } }; });
    } catch (e) { console.error('[sinema] anlatım sözlüğü:', e.message); }
    const nar = (p.characters || []).find(c => c.id === 'n1');
    const voice = p.opts.narrator_voice || (nar && nar.voice && s['eleven_voice_' + nar.voice]) || null;
    const bufs = [], words = []; let off = 0, chars = 0;
    const pz = PAUSES[p.opts.pause_len] || PAUSES.orta;
    const parts = monoChunks(mono, p.opts.pause_mode === 'cumle' ? 'cumle' : 'konu');
    for (let i = 0; i < parts.length; i++) {
      await progress(id, `Anlatım seslendiriliyor (${i + 1}/${parts.length})…`);
      const n = parts[i].gap ? pz[parts[i].gap] || 0 : 0;
      for (let k = 0; k < n; k++) { bufs.push(SIL); off += SIL.length * 8 / 128000; } // konu/paragraf arası nefes
      const v = await speak(parts[i].text, voice, p.opts.lexicon || [], { speed: p.opts.tts_speed, prev: ((parts[i - 1] || {}).text || ''), next: ((parts[i + 1] || {}).text || '') });
      const dur = v.buf.length * 8 / 128000; // mp3_44100_128 (CBR): gerçek süre, parçalar uç uca eklenirken kayma olmasın
      const ws = v.words || [];
      ws.forEach((w, k) => words.push({ w: w.txt, s: +(off + w.t).toFixed(2), e: +(off + (k + 1 < ws.length ? ws[k + 1].t : Math.min(dur, v.seconds + 0.05))).toFixed(2), sp: 'anlatici' }));
      bufs.push(v.buf); off += dur; chars += parts[i].text.length;
    }
    if (!words.length) throw new Error('Seslendirmeden kelime zamanları alınamadı');
    const saved = await storage.upload(fp(id, 'voice', `anlatim-${stamp()}.mp3`), Buffer.concat(bufs), 'audio/mpeg');
    usage(id, 'elevenlabs', 'anlatım', 0, { chars });
    await mutate(id, x => { x.opts = { ...x.opts, source_audio: saved, transcript: { text: mono.join('\n\n'), words, sec: +off.toFixed(2) } }; });
  }
  const RUN = {
    async script(id, { feedback }) {
      let p = await one(id);
      if (!feedback && p.script) return;
      if (p.opts.source_audio && !p.opts.transcript) {
        await progress(id, 'Ses kaydı yazıya dökülüyor (ElevenLabs)…');
        const tr = await transcribe(p.opts.source_audio);
        usage(id, 'elevenlabs', 'yazıya dökme', 0, { sec: tr.sec });
        p = await mutate(id, p => { p.opts = { ...p.opts, transcript: tr, duration: Math.round(tr.sec) }; });
      }
      const prev = feedback && p.script ? { ...p.script, characters: p.characters } : null;
      const j = await askClaude(id, P.SCRIPT_SYSTEM, P.scriptUser(p, prev, feedback), 'senaryoyu yazıyor');
      if (!j.title || !Array.isArray(j.characters)) throw new Error('Claude eksik senaryo döndürdü; tekrar deneyin');
      const chars = j.characters.map((c, i) => ({ id: c.id || 'c' + (i + 1), name: c.name, role: c.role, about: c.about, look_en: c.look_en, ref: c.ref !== false, voice: ['erkek', 'yasli_erkek', 'kadin', 'yasli_kadin', 'cocuk', 'spiker'].includes(c.voice) ? c.voice : 'erkek' }));
      // Kullanıcının kendi karakterleri (referans görselli): kimlikle eşleştir, referansı bağla; eskiden bağlanmış referansları koru
      for (const k of (p.opts.cast || [])) { const ch = chars.find(c => c.id === k.id); if (ch) { ch.src_ref = k.path || null; ch.ref = true; if (k.image) { ch.image = k.image; ch.status = 'done'; if (k.look_en) ch.look_en = k.look_en; if (k.voice) ch.voice = k.voice; } } }
      for (const ch of chars) { const old = (p.characters || []).find(o => o.id === ch.id && o.src_ref); if (old && !ch.src_ref) { ch.src_ref = old.src_ref; if (old.portrait) ch.portrait = old.portrait; } }
      delete j.characters;
      await mutate(id, p => {
        const old = Object.fromEntries((p.characters || []).map(c => [c.id, c]));
        p.characters = chars.map(c => old[c.id] && old[c.id].look_en === c.look_en && old[c.id].image ? { ...c, image: old[c.id].image } : c);
        p.script = j; p.title = j.title;
        if (p.opts.voice_first) { p.opts = { ...p.opts, transcript: null, source_audio: null }; p.scenes = []; } // yeni anlatım: ses ve plan yeniden üretilecek
      });
      await periodCheckChars(id).catch(e => console.error('[sinema] kostüm ajanı:', e.message));
      await mutate(id, x => { if (x.opts.factcheck) { const o = { ...x.opts }; delete o.factcheck; x.opts = o; } });
      await factCheck(id).catch(async e => { console.error('[sinema] doğrulama ajanı:', e.message); await mutate(id, x => { x.opts = { ...x.opts, factcheck: { error: e.message.slice(0, 300) } }; }); });
    },
    async chars(id, { only }) {
      const p = await one(id);
      const list = (p.characters || []).filter(c => c.ref && (only ? c.id === only : !c.image));
      const par = +(await S()).parallel || 3; let done = 0;
      await progress(id, `Karakter görselleri üretiliyor (0/${list.length})`);
      await pool(list, par, async c => {
        await mutate(id, p => { const x = p.characters.find(x => x.id === c.id); x.status = 'working'; x.error = null; });
        try {
          const lk = lookOf(p);
          const prompt = lk ? `Character reference sheet portrait, waist-up, facing the viewer at a slight three-quarter angle, ${c.look_en}. Period setting: ${(p.script && p.script.era) || ''}. Plain simple background. STYLE: ${lk}` : `Cinematic character reference photo, waist-up, facing camera at a slight three-quarter angle, ${c.look_en}. Period setting: ${(p.script && p.script.era) || ''}. Plain softly blurred period background, soft natural daylight, sharp focus on face, photorealistic, ${(p.script && p.script.look) || ''}`;
          const img = p.opts.free ? await freeImage(prompt, '1:1') : c.fix_from && c.fix_now ? await fixImage(await urlOf(c.fix_from, 24), c.fix_now, [], '1:1') : c.src_ref ? await restyleChar(await urlOf(c.src_ref, 24), c, p) : await textToImage(prompt, '1:1');
          const saved = await saveRemote(img.url, fp(id, 'chars', `${c.id}-${stamp()}.jpg`), 'image/jpeg');
          if (img.usd) usage(id, 'fal', 'karakter', img.usd);
          await mutate(id, p => { const x = p.characters.find(x => x.id === c.id); x.image = saved; x.status = 'done'; x.note = img.note || null; x.fix_from = null; x.fix_now = null; });
        } catch (e) { await mutate(id, p => { const x = p.characters.find(x => x.id === c.id); x.status = 'error'; x.error = e.message; }); }
        await progress(id, `Karakter görselleri üretiliyor (${++done}/${list.length})`);
      });
    },
    async board(id, { feedback }) {
      let p = await one(id);
      if (!feedback && p.scenes && p.scenes.length) return;
      if (p.opts.voice_first && !p.opts.transcript) { await synthMonologue(id, p); p = await one(id); }
      const prev = feedback && p.scenes ? { scenes: p.scenes.map(s => ({ n: s.n, beat: s.beat, what: s.what, shot: s.shot, image_en: s.image_en, motion_en: s.motion_en, chars: s.chars, sec: s.sec, card: !!s.card, still: !!s.still, place: s.place, narration: s.narration, speaker: s.speaker, sfx_en: s.sfx_en, overlay: s.overlay })) } : null;
      const st = await S(); const maxSec = videoSeconds(st.video_model, 15);
      const tr = p.opts.transcript; const segs = tr ? segmentsOf(tr.words) : null;
      const j = await askClaude(id, P.BOARD_SYSTEM, P.boardUser({ ...p, maxSec, segs }, prev, feedback), 'sahne planını hazırlıyor');
      if (!Array.isArray(j.scenes) || !j.scenes.length) throw new Error('Claude sahne listesi döndürmedi; tekrar deneyin');
      const ids = new Set((p.characters || []).map(c => c.id));
      if (segs) {
        // Ses kaydı modu: her sahne kayıttaki ardışık parçaları kapsar; süre kayıttaki zamandan gelir (boşluk/çakışma olmaz)
        const firsts = [...new Set(j.scenes.map(s => Math.max(1, Math.min(segs.length, Math.round(+s.seg) || 0))).filter(Boolean))].sort((a, b) => a - b);
        if (firsts[0] !== 1) firsts.unshift(1);
        const byFirst = Object.fromEntries(j.scenes.map(s => [Math.round(+s.seg), s]));
        await mutate(id, p => {
          p.scenes = firsts.map((f, k) => {
            const s = byFirst[f] || {}; const lastSeg = (firsts[k + 1] || segs.length + 1) - 1;
            const a = segs[f - 1].a, b = segs[lastSeg - 1].b;
            const t0 = k === 0 ? 0 : segs[f - 1].t0 - 0.05, t1 = firsts[k + 1] ? segs[firsts[k + 1] - 1].t0 - 0.05 : tr.sec + 0.8;
            const words = tr.words.slice(a, b + 1);
            return { n: k + 1, beat: s.beat || '', what: s.what || '', shot: s.shot || '', image_en: s.image_en || '', motion_en: s.motion_en || '', chars: (s.chars || []).filter(c => ids.has(c)), seg: f, seg_to: lastSeg, t0: +t0.toFixed(2), sec: +Math.max(0.8, t1 - t0).toFixed(2), card: false, still: p.opts.motion === 'karma' ? !!s.still : false, place: (p.opts.places || []).some(m => m.id === s.place) ? s.place : '', narration: words.map(w => w.w).join(' '), speaker: 'kayit', sfx_en: String(s.sfx_en || '').slice(0, 300), overlay: s.overlay || '', stamp: String(s.stamp || '').slice(0, 120), words: words.map(w => ({ t: +(w.s - t0).toFixed(2), txt: w.w })) };
          });
        });
        await reviewBoard(id).catch(e => console.error('[sinema] sahne denetimi:', e.message));
        return;
      }
      await mutate(id, p => {
        p.scenes = j.scenes.map((s, i) => ({ n: i + 1, beat: s.beat || '', what: s.what || '', shot: s.shot || '', image_en: s.image_en || '', motion_en: s.motion_en || '', chars: (s.chars || []).filter(c => ids.has(c)), sec: Math.max(3, Math.min(maxSec, Math.round(+s.sec || 5))), card: !!s.card, still: p.opts.motion === 'karma' ? !!s.still : false, place: (p.opts.places || []).some(m => m.id === s.place) ? s.place : '', narration: p.opts.narration ? (s.narration || '') : '', speaker: s.speaker === 'radyo' || ids.has(s.speaker) ? s.speaker : 'anlatici', sfx_en: String(s.sfx_en || '').slice(0, 300), overlay: s.overlay || '', stamp: String(s.stamp || '').slice(0, 120) }));
      });
      await reviewBoard(id).catch(e => console.error('[sinema] sahne denetimi:', e.message));
    },
    async frames(id, { only }) {
      const p = await one(id);
      if (p.opts.ready) return; // hazır senaryo: kareler/klipler kullanıcı tarafından yüklenir
      const list = p.scenes.filter(s => !s.card && (only ? s.n === only : !s.image));
      const charPath = Object.fromEntries((p.characters || []).filter(c => c.image).map(c => [c.id, c.image]));
      const par = +(await S()).parallel || 3; let done = 0;
      await progress(id, `Sahne kareleri üretiliyor (0/${list.length})`);
      await pool(list, par, async s => {
        await mutate(id, p => { const x = p.scenes.find(x => x.n === s.n); x.status = 'working'; x.error = null; });
        try {
          const refs = []; for (const c of s.chars || []) if (charPath[c]) refs.push(await urlOf(charPath[c], 24));
          const place = s.place && (p.opts.places || []).find(m => m.id === s.place);
          const desc = `${s.shot ? s.shot + '. ' : ''}${s.image_en}${flagNote(p, s.image_en)} ${(p.script && p.script.look) || ''}${lookOf(p) ? '' : ' ' + CINE}`;
          const img = p.opts.free ? await freeImage(`${desc}${(s.chars || []).length ? ' Characters (keep exactly this look): ' + charLooks(p, s.chars) + '.' : ''}${s.fix_now ? ' Change: ' + s.fix_now : ''}`, p.opts.aspect || '1:1') : s.fix_from && s.fix_now ? await fixImage(await urlOf(s.fix_from, 24), s.fix_now, refs, p.opts.aspect || '1:1', flagNote(p, s.image_en)) : place ? await imageInPlace(desc, await urlOf(place.path, 24), refs, p.opts.aspect || '1:1', lookOf(p)) : await imageWithRefs(desc, refs, p.opts.aspect || '1:1', lookOf(p));
          const saved = await saveRemote(img.url, fp(id, 'frames', `s${s.n}-${stamp()}.jpg`), 'image/jpeg');
          if (img.usd) usage(id, 'fal', 'sahne karesi', img.usd);
          await mutate(id, p => { const x = p.scenes.find(x => x.n === s.n); x.image = saved; x.status = 'done'; x.video = null; x.vreq = null; x.video_raw = null; x.lipsync = false; x.fix_from = null; x.fix_now = null; });
        } catch (e) { await mutate(id, p => { const x = p.scenes.find(x => x.n === s.n); x.status = 'error'; x.error = e.message; }); }
        await progress(id, `Sahne kareleri üretiliyor (${++done}/${list.length})`);
      });
    },
    async audio(id, { only, musicOnly, sfxOnly }) {
      const p = await one(id); const s = await S();
      if (p.opts.narration && !p.opts.source_audio && !musicOnly && !sfxOnly) {
        const list = p.scenes.filter(x => x.narration && (only ? x.n === only : !x.voice)); let done = 0;
        await progress(id, `Anlatım seslendiriliyor (0/${list.length})`);
        await pool(list, 3, async sc => {
          await mutate(id, p => { const x = p.scenes.find(x => x.n === sc.n); x.status = 'working'; x.error = null; });
          try {
            // Aynı konuşmacının komşu planlardaki sözleri: tonlama planlar arasında kopmasın
            const same = p.scenes.filter(x => x.narration && (x.speaker || 'anlatici') === (sc.speaker || 'anlatici'));
            const k = same.findIndex(x => x.n === sc.n);
            const v = await speak(sc.narration, voiceFor(p, sc, s), p.opts.lexicon || [], { speed: p.opts.tts_speed, prev: k > 0 ? same[k - 1].narration : '', next: k >= 0 && k < same.length - 1 ? same[k + 1].narration : '' });
            const saved = await storage.upload(fp(id, 'voice', `s${sc.n}-${stamp()}.mp3`), v.buf, 'audio/mpeg');
            usage(id, 'elevenlabs', 'anlatım', 0, { chars: sc.narration.length });
            await mutate(id, p => {
              const x = p.scenes.find(x => x.n === sc.n); x.voice = saved; x.voice_sec = +v.seconds.toFixed(2); x.chunks = v.chunks; x.words = v.words; x.status = 'done';
              // Ses plana sığmıyorsa plan yalnızca gerektiği kadar uzar (saniye saniye süreli modellerde tam; 5/10 sn'lik modellerde bir üst süre). Yüklenen klipte kurgu son kareyi bekletir.
              if (x.voice_sec > x.sec - 0.4 && !x.upload && !p.opts.ready) { const need = Math.ceil(x.voice_sec + 0.6); let ns = videoSeconds(s.video_model, need); if (ns < need) ns = videoSeconds(s.video_model, need + 3); ns = Math.min(10, ns); if (ns > x.sec) { x.sec = ns; x.video = null; x.vreq = null; } }
            });
          } catch (e) { await mutate(id, p => { const x = p.scenes.find(x => x.n === sc.n); x.status = 'error'; x.error = e.message; }); }
          await progress(id, `Anlatım seslendiriliyor (${++done}/${list.length})`);
        });
      }
      if (s.sfx !== 'kapalı' && !musicOnly) {
        const cur = await one(id);
        const fx = cur.scenes.filter(x => x.sfx_en && (only ? x.n === only && (sfxOnly || !x.sfx) : !x.sfx)); let done = 0;
        if (fx.length) await progress(id, `Ses efektleri üretiliyor (0/${fx.length})`);
        await pool(fx, 3, async sc => {
          try {
            const buf = await sfxSound(sc.sfx_en, Math.max(sc.sec, (sc.voice_sec || 0) + 1));
            const saved = await storage.upload(fp(id, 'sfx', `s${sc.n}-${stamp()}.mp3`), buf, 'audio/mpeg');
            usage(id, 'elevenlabs', 'ses efekti', 0, { sec: sc.sec });
            await mutate(id, p => { const x = p.scenes.find(x => x.n === sc.n); x.sfx = saved; x.sfx_error = null; });
          } catch (e) { await mutate(id, p => { const x = p.scenes.find(x => x.n === sc.n); x.sfx_error = e.message; }); }
          await progress(id, `Ses efektleri üretiliyor (${++done}/${fx.length})`);
        });
      }
      if (only) return;
      const f = await one(id);
      if (f.audio && (f.audio.music || f.audio.skipped) && !musicOnly) return;
      if (f.audio && f.audio.uploaded && musicOnly !== 'force') return;
      if (f.opts.source_audio && !f.opts.music && !musicOnly) { await mutate(id, p => { p.audio = { ...(p.audio || {}), skipped: true }; }); return; }
      const xf = +s.crossfade || 0;
      const total = f.opts.transcript ? f.opts.transcript.sec + 1 : f.scenes.reduce((a, x) => a + (f.opts.ready || x.upload ? Math.max(x.sec, (x.voice_sec || 0) + 0.6) : videoSeconds(s.video_model, x.sec)), 0) - xf * (f.scenes.length - 1);
      await progress(id, 'Müzik besteleniyor (ElevenLabs)…');
      try {
        const buf = await music(f.script.music || 'cinematic emotional orchestral score, instrumental', total + 2);
        const saved = await storage.upload(fp(id, 'music', `music-${stamp()}.mp3`), buf, 'audio/mpeg');
        usage(id, 'elevenlabs', 'müzik', 0, { sec: total });
        await mutate(id, p => { p.audio = { music: saved, music_sec: Math.round(total + 2), prompt: p.script.music }; });
      } catch (e) { await mutate(id, p => { p.audio = { ...(p.audio || {}), error: e.message }; }); }
    },
    async videos(id, { only, lipOnly }) {
      const p = await one(id); const s = await S(); CAM = s.camera || 'sakin';
      if (p.opts.ready) return;
      const lipOn = s.lipsync !== 'kapalı';
      if (lipOnly) {
        const ls = p.scenes.filter(x => x.video && !x.still && !x.card && speaks(x) && !x.lipsync);
        let d = 0; await progress(id, `Dudak senkronu (0/${ls.length})`);
        await pool(ls, +s.parallel || 3, async x => { await lipsyncScene(id, x.n); await progress(id, `Dudak senkronu (${++d}/${ls.length})`); });
        return;
      }
      const list = p.scenes.filter(x => x.image && !x.card && (only ? x.n === only : !x.video && !x.still));
      let done = 0;
      await progress(id, `Video klipler üretiliyor (0/${list.length}) — her biri birkaç dakika sürebilir`);
      await pool(list, +s.parallel || 3, async sc => {
        try {
          let h = !only && sc.vreq;
          if (!h) {
            const talk = speaks(sc);
            const motion = (sc.motion_en || 'slow cinematic camera push-in, subtle natural movement').replace(/[.\s]+$/, '') + (talk ? '. The speaking character talks with natural mouth movement; everyone else keeps the mouth closed' : '. Nobody speaks in this shot: every character keeps the mouth closed, no talking, no lip movement');
            h = await falSubmit(s.video_model, videoInput(s.video_model, motion, await urlOf(sc.image, 24), sc.sec, p.opts.aspect || '1:1', talk ? '' : ', talking, speaking, mouth moving, lip movement'));
            await mutate(id, p => { const x = p.scenes.find(x => x.n === sc.n); x.vreq = h; x.status = 'working'; x.error = null; });
          } else await mutate(id, p => { const x = p.scenes.find(x => x.n === sc.n); x.status = 'working'; x.error = null; });
          const out = await falWait(h);
          const saved = await saveRemote(pickVideo(out), fp(id, 'clips', `s${sc.n}-${stamp()}.mp4`), 'video/mp4');
          const sec = videoSeconds(h.model || s.video_model, sc.sec);
          usage(id, 'fal', 'video', sec * priceOf(h.model || s.video_model, s.video_price), { model: h.model, sec });
          await mutate(id, p => { const x = p.scenes.find(x => x.n === sc.n); x.video = saved; x.video_sec = sec; x.vreq = null; x.video_raw = null; x.lipsync = false; x.lip_note = null; x.status = 'done'; });
          if (lipOn && speaks(sc)) await lipsyncScene(id, sc.n);
        } catch (e) { await mutate(id, p => { const x = p.scenes.find(x => x.n === sc.n); x.status = 'error'; x.error = e.message; x.vreq = null; }); }
        await progress(id, `Video klipler üretiliyor (${++done}/${list.length})`);
      });
    },
    async edit(id) {
      const p = await one(id); const s = await S();
      const allStill = p.opts.motion === 'kamera';
      const isStill = x => allStill || (x.still && !x.video);
      const scenes = p.scenes.filter(x => x.card || (isStill(x) ? x.image : x.video));
      if (!scenes.length) throw new Error('Kurgu için hiç video klip yok');
      const outPath = fp(id, 'final', `film-${stamp()}.mp4`);
      const target = await storage.uploadTarget(outPath);
      const rec = !!p.opts.source_audio;
      // Ses kaydı modu: kelimeleri altyazı biçimine göre grupla (zamanlar sahne başına göre)
      const group = (ws, n) => { const out = []; let g = []; (ws || []).forEach((w, i) => { g.push(w); if (g.length >= n || g.map(x => x.txt).join(' ').length > 22 || /[.,;:!?…]$/.test(w.txt) || i === ws.length - 1) { out.push({ t: g[0].t, txt: g.map(x => x.txt).join(' ') }); g = []; } }); return out; };
      const capsOf = x => ['tek kelime (sarı)', 'renkli kelime (karaoke)'].includes(s.subtitles) ? (x.words || []) : group(x.words, 4);
      // İki dilli altyazı: söz cümlelere bölünür, kelime zamanlarıyla eşlenir; İngilizcesi bir kez çevrilip sahnede saklanır
      const bi = s.subtitles === 'iki dilli (TR + EN)';
      const biLines = {};
      if (bi) {
        const need = [];
        for (const x of scenes) {
          if (!(x.voice || rec) || !(x.narration || '').trim()) continue;
          const vsec = x.voice_sec || (rec && (x.words || []).length ? x.words[x.words.length - 1].t + 0.4 : 2);
          const parts = x.narration.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/).flatMap(c => c.length <= 70 ? [c] : c.split(/(?<=[,;:])\s+/)).filter(Boolean);
          const ws = (x.words || []).map(w => w.t), nw = parts.map(c => c.split(' ').length), total = nw.reduce((a, b) => a + b, 0);
          let k = 0;
          biLines[x.n] = parts.map((c, j) => {
            const a = ws.length === total ? ws[k] : vsec * k / total; k += nw[j];
            const b = j + 1 < parts.length ? (ws.length === total ? ws[k] : vsec * k / total) : vsec + (rec ? 0.2 : 0.35);
            return { a: +a.toFixed(2), b: +b.toFixed(2), tr: c, en: '' };
          });
          const cache = x.subs_en && x.subs_en.key === x.narration ? x.subs_en.lines : null;
          if (cache && cache.length === parts.length) biLines[x.n].forEach((l, j) => l.en = cache[j]);
          else biLines[x.n].forEach((l, j) => need.push({ i: need.length, n: x.n, j, text: l.tr }));
        }
        if (need.length) {
          try {
            await progress(id, 'İki dilli altyazı için İngilizce çeviri hazırlanıyor…');
            const names = ((p.opts.review && p.opts.review.spelling) || []).map(x => x.use);
            const j = await askClaude(id, A.SUBTITLE_SYSTEM, A.subtitleUser('en', need.map(l => ({ i: l.i, text: l.text })), names), 'altyazıyı İngilizceye çeviriyor');
            const by = Object.fromEntries((j.lines || []).map(l => [+l.i, String(l.text || '').trim()]));
            need.forEach(l => { biLines[l.n][l.j].en = by[l.i] || ''; });
            await mutate(id, f => { for (const n of new Set(need.map(l => l.n))) { const y = f.scenes.find(y => y.n === n); if (y) y.subs_en = { key: y.narration, lines: biLines[n].map(l => l.en) }; } });
          } catch (e) { await progress(id, 'İngilizce çeviri alınamadı, altyazı yalnız Türkçe: ' + e.message.slice(0, 120)); }
        }
      }
      const manifest = {
        master_audio: rec ? await urlOf(p.opts.source_audio, 8) : null,
        title: p.title, look: p.opts.look || '', aspect: p.opts.aspect || '1:1', fps: 24, crossfade: rec ? 0 : +s.crossfade || 0, font: s.title_font || 'serif', music_volume: +s.music_volume || 0.8, grade: s.grade || 'yok', grain: s.grain || 'yok', subtitles: s.subtitles !== 'kapalı', sub_mode: bi ? 'bi' : p.opts.sub_style === 'kutu' && s.subtitles !== 'kapalı' ? 'kutu' : p.opts.sub_style === 'vurgulu' && s.subtitles !== 'kapalı' ? 'vurgulu' : s.subtitles === 'kelime grupları' ? 'chunks' : s.subtitles === 'tek kelime (sarı)' ? 'words' : s.subtitles === 'renkli kelime (karaoke)' ? 'karaoke' : 'line', sfx_volume: +s.sfx_volume || 0.5, vurgu: p.opts.sub_style === 'vurgulu' ? ((p.script && p.script.vurgu) || []).map(x => String(x)).slice(0, 60) : [], outro: p.opts.voice_first === 'kissa' && (p.opts.handle || p.opts.series) ? { handle: p.opts.handle || '', series: p.opts.series || '' } : null,
        music: p.audio && p.audio.music ? await urlOf(p.audio.music, 8) : null, upload: target,
        scenes: await Promise.all(scenes.map(async x => ({ n: x.n, card: !!x.card, still: isStill(x) && !x.card ? await urlOf(x.image, 8) : null, video: x.card || isStill(x) ? null : await urlOf(x.video, 8), video_sec: x.card || isStill(x) || x.upload === 'video' ? x.sec : (x.video_sec || x.sec), voice: x.voice ? await urlOf(x.voice, 8) : null, voice_sec: x.voice_sec || 0, radio: x.speaker === 'radyo', dur: rec ? x.sec : null, cap: rec && !!(x.words || []).length, cap_end: rec && (x.words || []).length ? x.words[x.words.length - 1].t + 0.4 : 0, text: x.voice || rec ? (x.narration || '') : '', chunks: rec ? capsOf(x) : x.voice ? (['tek kelime (sarı)', 'renkli kelime (karaoke)'].includes(s.subtitles) ? (x.words || x.chunks || []) : (x.chunks || [])) : [], sfx: x.sfx && s.sfx !== 'kapalı' ? await urlOf(x.sfx, 8) : null, overlay: x.overlay || '', stamp: x.stamp || '', bi: biLines[x.n] || [] }))),
      };
      const token = crypto.randomBytes(24).toString('hex');
      const task = await db.insert('gen_tasks', { project_id: null, kind: 'sinema_edit', items: [manifest], token, meta: { sinema_id: id } });
      try { await dispatch('sinema.yml', { task_id: task.id, token }); }
      catch (e) { await db.update('gen_tasks', `id=eq.${task.id}`, { status: 'failed', error: e.message.slice(0, 500), consumed: true }).catch(() => {}); throw e; }
      await progress(id, 'Kurgu GitHub Actions\'ta sıraya alındı…');
      const t0 = Date.now();
      while (Date.now() - t0 < 55 * 60 * 1000) {
        await sleep(5000);
        const t = await db.one('gen_tasks', `id=eq.${task.id}&select=status,results,error,progress`);
        if (t.status === 'running') await progress(id, 'Video kurgulanıyor (ffmpeg)…' + (t.progress && t.progress.total ? ` ${t.progress.done}/${t.progress.total} sahne` : ''));
        if (t.status === 'done') {
          await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true });
          const r = (t.results && t.results[0]) || {};
          await mutate(id, p => { p.final = { path: target.path, sec: r.sec || null, mb: r.mb || null, timeline: r.timeline || null, at: now() }; p.stage = 'done'; });
          return;
        }
        if (t.status === 'failed') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); throw new Error('Kurgu başarısız: ' + (t.error || '')); }
        if (t.status === 'queued' && Date.now() - t0 > 8 * 60 * 1000) throw new Error('Kurgu işi 8 dakikada başlamadı. Depoda sinema.yml var mı, Actions açık mı kontrol edin.');
      }
      throw new Error('Kurgu 55 dakikada bitmedi');
    },
    async done() { },
  };

  async function resume() {
    try { for (const r of await db.select(T, 'select=id,stage&status=eq.working')) { console.log('Sinema sürdürülüyor:', r.id, r.stage); start(r.id, r.stage); } }
    catch (e) { console.error('Sinema resume:', e.message); }
  }
  setTimeout(resume, 3000);

  /* ---------- arayüze gönderilen proje (dosya yolları → imzalı adres) ---------- */
  async function view(p) {
    const s = await S();
    const chars = await Promise.all((p.characters || []).map(async c => ({ ...c, image: await urlOf(c.image), src_ref_url: c.src_ref ? await urlOf(c.src_ref) : null })));
    const scenes = await Promise.all((p.scenes || []).map(async x => ({ ...x, vreq: undefined, image: await urlOf(x.image), video: await urlOf(x.video), voice: await urlOf(x.voice), sfx: await urlOf(x.sfx) })));
    const audio = p.audio ? { ...p.audio, music: await urlOf(p.audio.music) } : null;
    const narration_url = p.opts && p.opts.voice_first && p.opts.source_audio ? await urlOf(p.opts.source_audio) : null;
    const final = p.final ? { ...p.final, url: await urlOf(p.final.path), subs: Object.fromEntries(await Promise.all(Object.entries(p.final.subs || {}).map(async ([k, v]) => [k, { ...v, url: v.path ? await urlOf(v.path) : null }]))) } : null;
    const rows = await db.select('usage', `select=detail&note=like.sinema*&detail->>sinema_id=eq.${q(p.id)}`).catch(() => []);
    const cost = rows.reduce((a, r) => a + (+(r.detail && r.detail.usd) || 0), 0);
    const videoEst = (p.opts && p.opts.motion === 'kamera' ? [] : (p.scenes || []).filter(x => !x.video && !x.card && !x.still)).reduce((a, x) => a + videoSeconds(s.video_model, x.sec), 0) * priceOf(s.video_model, s.video_price);
    const places = await Promise.all(((p.opts && p.opts.places) || []).map(async m => ({ ...m, url: await urlOf(m.path) })));
    const cast = await Promise.all(((p.opts && p.opts.cast) || []).map(async m => ({ ...m, url: await urlOf(m.path) })));
    return { ...p, narration_url, opts: { ...p.opts, places, cast }, characters: chars, scenes, audio, final, stages: STAGES.map(k => ({ k, name: STAGE_NAMES[k] })), cost: +cost.toFixed(2), video_estimate: +videoEst.toFixed(2), video_model: s.video_model, running: [...running].some(k => k.startsWith(p.id)) };
  }
  const readRaw = (req, limit) => new Promise((ok, no) => { const ch = []; let n = 0; req.on('data', c => { n += c.length; if (n > limit) { no(new Error('Dosya çok büyük')); req.destroy(); } else ch.push(c); }); req.on('end', () => ok(Buffer.concat(ch))); req.on('error', no); });
  const pathsOf = p => [...(p.characters || []).map(c => c.image), ...(p.scenes || []).flatMap(s => [s.image, s.video, s.video_raw, s.voice, s.sfx]), p.audio && p.audio.music, p.final && p.final.path, p.opts && p.opts.source_audio].filter(x => x && !String(x).startsWith('r2:'));

  /* ---------- API (yalnızca yönetici) ---------- */
  on('GET', '/api/sinema/settings', async (req, res) => {
    const s = await S();
    send(res, 200, {
      fields: FIELDS.map(f => ({ k: f.k, label: f.label, group: f.group, options: f.options, help: f.help, value: s[f.k] })),
      keys: { cf: !!(process.env.CF_ACCOUNT_ID && process.env.CF_API_TOKEN), poll: !!process.env.POLLINATIONS_KEY, fal: !!process.env.FAL_KEY, fal_tail: process.env.FAL_KEY ? process.env.FAL_KEY.slice(-4) : '', eleven: !!process.env.ELEVENLABS_API_KEY, github: !!process.env.GITHUB_TOKEN, repo: process.env.GITHUB_REPO || 'onurcoskun616/egitimapi' },
    });
  }, 'admin');
  on('POST', '/api/sinema/settings', async (req, res) => { await saveSettings(await readBody(req)); send(res, 200, { ok: true }); }, 'admin');
  on('POST', '/api/sinema/keys', async (req, res) => {
    const b = await readBody(req);
    const row = await db.one('settings', 'key=eq.anahtarlar').catch(() => null);
    const v = { ...((row && row.value) || {}) };
    for (const [k, env] of Object.entries(KEY_NAMES)) {
      const val = String(b[k] || '').trim(); if (!val) continue;
      if (val.length < (k === 'pollinations_key' ? 8 : 20) || /\s/.test(val)) return send(res, 400, { error: 'Anahtar biçimi hatalı görünüyor; tamamını kopyalayıp yapıştırın' });
      v[k] = val; process.env[env] = val;
    }
    if (row) await db.update('settings', 'key=eq.anahtarlar', { value: v, updated_at: now() }); else await db.insert('settings', { key: 'anahtarlar', value: v });
    send(res, 200, { ok: true });
  }, 'admin');
  // ElevenLabs ses kütüphanesi (paylaşılan sesler): dile, cinsiyete, yaşa göre arama ve hesaba ekleme
  on('GET', '/api/sinema/voices/library', async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x'); const qs = new URLSearchParams({ page_size: '60', language: u.searchParams.get('lang') || 'tr' });
      for (const k of ['gender', 'age']) if (u.searchParams.get(k)) qs.set(k, u.searchParams.get(k));
      if (u.searchParams.get('q')) qs.set('search', u.searchParams.get('q'));
      const r = await fetch('https://api.elevenlabs.io/v1/shared-voices?' + qs, { headers: { 'xi-api-key': elKey() } });
      if (!r.ok) throw await elFail(r, 'ses kütüphanesi');
      const j = await r.json();
      send(res, 200, (j.voices || []).map(v => ({ voice_id: v.voice_id, owner: v.public_owner_id, name: v.name, gender: v.gender, age: v.age, accent: v.accent, use_case: v.use_case, descriptive: v.descriptive, description: String(v.description || '').slice(0, 160), preview: v.preview_url, users: v.cloned_by_count })));
    } catch (e) { send(res, 400, { error: e.message }); }
  }, 'admin');
  on('POST', '/api/sinema/voices/add', async (req, res) => {
    try {
      const b = await readBody(req);
      if (!/^[A-Za-z0-9]+$/.test(String(b.owner || '')) || !/^[A-Za-z0-9]+$/.test(String(b.voice_id || ''))) return send(res, 400, { error: 'Geçersiz ses' });
      const r = await fetch(`https://api.elevenlabs.io/v1/voices/add/${b.owner}/${b.voice_id}`, { method: 'POST', headers: { 'xi-api-key': elKey(), 'Content-Type': 'application/json' }, body: JSON.stringify({ new_name: String(b.name || 'Ses').slice(0, 60) }) });
      if (!r.ok) { const t = await r.text(); throw new Error(/voices_write|missing_permission/i.test(t) ? 'ElevenLabs API anahtarınızın ses ekleme izni yok. Sesi ElevenLabs sitesinde kütüphaneden ⊕ ile ekleyin, sonra burada “Sesleri getir”e basın. (Ya da ElevenLabs’te “Voices: Write” izinli yeni bir API anahtarı oluşturun.)' : /limit|slot/i.test(t) ? 'ElevenLabs hesabınızdaki ses sınırı dolu. ElevenLabs → My Voices’tan kullanmadığınız bir sesi silip tekrar deneyin.' : `Ses eklenemedi (HTTP ${r.status}): ${t.slice(0, 200)}`); }
      const j = await r.json(); send(res, 200, { ok: true, id: j.voice_id || b.voice_id });
    } catch (e) { send(res, 400, { error: e.message }); }
  }, 'admin');
  on('GET', '/api/sinema/voices', async (req, res) => { try { send(res, 200, await voices()); } catch (e) { send(res, 400, { error: e.message }); } }, 'admin');
  on('POST', '/api/sinema/test/:what', async (req, res, { what }) => {
    try {
      if (what === 'fal') {
        const r = await fetch('https://queue.fal.run/fal-ai/flux/requests/00000000-0000-0000-0000-000000000000/status', { headers: { Authorization: 'Key ' + falKey() } });
        if (r.status === 401 || r.status === 403) throw new Error('FAL_KEY geçersiz (HTTP ' + r.status + ')');
        return send(res, 200, { ok: true, msg: 'fal.ai anahtarı kabul edildi' });
      }
      if (what === 'eleven') return send(res, 200, { ok: true, msg: `Bağlandı, ${(await voices()).length} ses bulundu` });
      if (what === 'github') {
        const repo = process.env.GITHUB_REPO || 'onurcoskun616/egitimapi';
        if (!process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN tanımlı değil');
        const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows`, { headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'egitimapi' } });
        if (!r.ok) throw new Error('GitHub ' + r.status);
        const names = ((await r.json()).workflows || []).map(w => path.basename(w.path));
        const miss = ['generate.yml', 'sinema.yml'].filter(n => !names.includes(n));
        if (miss.length) throw new Error('Depoda eksik iş akışı: ' + miss.join(', '));
        return send(res, 200, { ok: true, msg: 'Depo ve iş akışları hazır' });
      }
      send(res, 404, { error: 'Bilinmeyen test' });
    } catch (e) { send(res, 200, { ok: false, msg: e.message }); }
  }, 'admin');

  // Görsel dil örnekleri: her tarz için aynı sahneyi bir kez üretir, saklar; yeni film formunda küçük önizleme olarak gösterilir
  const SAMPLE_SUBJECT = 'A cheerful teenage student with a backpack and a kind old man with a white mustache and a fur hat, talking and walking together on a cobblestone street of an old Istanbul neighborhood with small shops, warm late-afternoon light';
  let sampling = false;
  async function makeSamples() {
    if (sampling) return; sampling = true;
    try {
      for (const lk of ['', ...Object.keys(LOOKS)]) {
        const row = await db.one('settings', 'key=eq.sinema_ornek').catch(() => null); const cur = (row && row.value) || {};
        if (cur[lk || 'gercekci']) continue;
        try {
          const img = await textToImage(lk ? `${SAMPLE_SUBJECT}. STYLE: ${LOOKS[lk]}` : `Cinematic photorealistic film still, ${SAMPLE_SUBJECT}, shallow depth of field`, '1:1');
          const saved = await saveRemote(img.url, `sinema/ornek/${lk || 'gercekci'}-${stamp()}.jpg`, 'image/jpeg');
          usage(null, 'fal', 'görsel dil örneği', img.usd);
          const r2 = await db.one('settings', 'key=eq.sinema_ornek').catch(() => null); const v = { ...((r2 && r2.value) || {}), [lk || 'gercekci']: saved };
          if (r2) await db.update('settings', 'key=eq.sinema_ornek', { value: v, updated_at: now() }); else await db.insert('settings', { key: 'sinema_ornek', value: v });
        } catch (e) { console.error('Sinema örnek görsel', lk, e.message); }
      }
    } finally { sampling = false; }
  }
  on('GET', '/api/sinema/look-samples', async (req, res) => {
    const row = await db.one('settings', 'key=eq.sinema_ornek').catch(() => null); const cur = (row && row.value) || {};
    const out = {}; for (const k of ['gercekci', ...Object.keys(LOOKS)]) out[k] = cur[k] ? await urlOf(cur[k], 24) : null;
    const missing = Object.values(out).some(v => !v);
    if (missing) makeSamples().catch(() => {});
    send(res, 200, { samples: out, generating: missing });
  }, 'admin');
  on('POST', '/api/sinema/look-samples/reset', async (req, res) => {
    await db.update('settings', 'key=eq.sinema_ornek', { value: {}, updated_at: now() }).catch(() => {}); makeSamples().catch(() => {}); send(res, 200, { ok: true });
  }, 'admin');
  on('GET', '/api/sinema/projects', async (req, res) => {
    const rows = await db.select(T, 'select=id,title,topic,stage,status,created_at,updated_at,scenes,characters&order=created_at.desc&limit=100');
    send(res, 200, await Promise.all(rows.map(async p => { const f = (p.scenes || []).find(s => s.image); return { ...p, scenes: undefined, thumb: f ? await urlOf(f.image) : null, characters: await Promise.all((p.characters || []).filter(c => c.image).map(async c => ({ id: c.id, name: c.name, image: await urlOf(c.image) }))) }; })));
  }, 'admin');
  on('POST', '/api/sinema/projects', async (req, res) => {
    const b = await readBody(req);
    const srcAudio = typeof b.source_audio === 'string' && /^sinema\/yuklenen\/[0-9a-f-]+\.(mp3|m4a|wav|ogg|webm|mp4|aac)$/.test(b.source_audio) ? b.source_audio : null;
    if (srcAudio && !(b.topic && String(b.topic).trim())) b.topic = 'Ses kaydından film';
    if (typeof b.ready_text === 'string' && b.ready_text.trim()) {
      // Hazır senaryo: planlar kullanıcıdan gelir; Claude senaryo/plan yazmaz, görüntü ve klipler sahnelere yüklenir
      let r; try { r = parseReady(b.ready_text); } catch (e) { return send(res, 400, { error: e.message }); }
      const title = String(b.topic || '').trim().slice(0, 120) || 'Hazır senaryo';
      const opts = { ready: true, duration: Math.round(r.scenes.reduce((a, x) => a + x.sec, 0)), aspect: ['1:1', '16:9', '9:16'].includes(b.aspect) ? b.aspect : '16:9', narration: r.scenes.some(x => x.narration), motion: 'video', tone: '', tempo: 'dengeli', look: '', notes: '', cast: [], places: [], ready_text: b.ready_text.slice(0, 20000) };
      const p = await db.insert(T, { owner_id: req.user.id, topic: title, title, opts, auto: false, stage: 'board', status: 'review', script: { title, music: r.music || 'cinematic historical trailer score, building tension, instrumental', era: '', look: '' }, characters: [], scenes: r.scenes });
      return send(res, 200, p);
    }
    if (!b.topic || String(b.topic).trim().length < 5) return send(res, 400, { error: 'Konu en az birkaç kelime olmalı' });
    const opts = { duration: Math.max(20, Math.min(300, +b.duration || 90)), aspect: ['1:1', '16:9', '9:16'].includes(b.aspect) ? b.aspect : '1:1', tone: String(b.tone || '').slice(0, 200), narration: !!b.narration, bridge: !!b.bridge, tempo: ['hizli', 'dengeli', 'uzun'].includes(b.tempo) ? b.tempo : 'dengeli', look: Object.keys(LOOKS).includes(b.look) ? b.look : '', motion: ['kamera', 'karma'].includes(b.motion) ? b.motion : 'video', notes: String(b.notes || '').slice(0, 2000) };
    if (b.free) { opts.free = true; opts.motion = 'kamera'; } // ücretsiz taslak: ücretsiz görsel + kurguda kamera hareketi (video üretilmez)
    if (srcAudio) { opts.source_audio = srcAudio; opts.music = !!b.music; opts.narration = false; }
    else if (['tanik', 'belgesel', 'sen', 'kissa'].includes(b.voice_first)) { opts.voice_first = b.voice_first; opts.narration = true; opts.music = true; if (b.voice_first === 'sen') opts.sub_style = 'kutu'; if (b.voice_first === 'kissa') { opts.sub_style = 'vurgulu'; opts.handle = String(b.handle || '').trim().slice(0, 40); opts.series = String(b.series || '').trim().slice(0, 40); } } // Anlatıcı önce: tek parça anlatım yazılır, seslendirilir; görüntüler sese göre kurgulanır
    opts.cast = (Array.isArray(b.cast) ? b.cast : []).filter(m => m && /^sinema\/yuklenen\/[0-9a-f-]+\.(jpg|png|webp)$/.test(m.path)).slice(0, 6)
      .map((m, i) => ({ id: 'k' + (i + 1), name: String(m.name || `Karakter ${i + 1}`).slice(0, 60), desc: String(m.desc || '').slice(0, 300), path: m.path }));
    // Seri: önceki bir filmin karakterleri (çizilmiş görselleriyle) aynen alınır; yeniden üretilmez, böylece bölümler arasında aynı görünürler
    if (b.from_id && Array.isArray(b.from_chars) && b.from_chars.length) {
      const src = await one(String(b.from_id));
      for (const c of (src && src.characters || []).filter(c => b.from_chars.includes(c.id) && c.image)) {
        if (opts.cast.length >= 6) break;
        opts.cast.push({ id: 'k' + (opts.cast.length + 1), name: c.name, desc: [c.role, c.about].filter(Boolean).join(' — ').slice(0, 300), look_en: c.look_en, path: c.src_ref || null, image: c.image, voice: c.voice });
      }
    }
    opts.places = (Array.isArray(b.places) ? b.places : []).filter(m => m && /^sinema\/yuklenen\/[0-9a-f-]+\.(jpg|png|webp)$/.test(m.path)).slice(0, 8)
      .map((m, i) => ({ id: 'm' + (i + 1), name: String(m.name || `Mekân ${i + 1}`).slice(0, 60), desc: String(m.desc || '').slice(0, 300), path: m.path }));
    const topic = String(b.topic).trim().slice(0, 2000);
    const p = await db.insert(T, { owner_id: req.user.id, topic, title: topic.slice(0, 60), opts, auto: !!b.auto, stage: 'script', status: 'working' });
    start(p.id, 'script');
    send(res, 200, p);
  }, 'admin');
  on('GET', '/api/sinema/projects/:id', async (req, res, { id }) => {
    const p = await one(id); if (!p) return send(res, 404, { error: 'Proje bulunamadı' });
    send(res, 200, await view(p));
  }, 'admin');
  on('DELETE', '/api/sinema/projects/:id', async (req, res, { id }) => {
    const p = await one(id); if (!p) return send(res, 404, { error: 'Proje bulunamadı' });
    await storage.remove(pathsOf(p)).catch(() => {});
    await db.remove(T, `id=eq.${q(id)}`); send(res, 200, { ok: true });
  }, 'admin');
  // Mekân görseli yükleme (film oluşturulmadan önce); dönen yol yeni film isteğinde "places" içinde gönderilir
  on('POST', '/api/sinema/upload', async (req, res) => {
    const type = String(req.headers['content-type'] || '');
    const ext = /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /jpe?g/.test(type) ? 'jpg'
      : /audio\/(mpeg|mp3)/.test(type) ? 'mp3' : /audio\/(mp4|x-m4a|m4a)/.test(type) ? 'm4a' : /aac/.test(type) ? 'aac' : /wav/.test(type) ? 'wav' : /ogg/.test(type) ? 'ogg' : /webm/.test(type) ? 'webm' : /video\/mp4/.test(type) ? 'mp4' : null;
    if (!ext) return send(res, 400, { error: 'Yalnızca görsel (JPG, PNG, WEBP) ya da ses/video kaydı (MP3, M4A, WAV, OGG, MP4) yüklenebilir' });
    const media = /audio|video/.test(type);
    const buf = await readRaw(req, media ? 200e6 : 15e6);
    const saved = await storage.upload(`sinema/yuklenen/${crypto.randomUUID()}.${ext}`, buf, type);
    send(res, 200, { path: saved, url: await urlOf(saved) });
  }, 'admin');
  // Sahneye kendi klibini (MP4) ya da görselini yükle: video o planın klibi olur, görsel durağan kare olarak (kamera kaydırmasıyla) kullanılır
  on('POST', '/api/sinema/projects/:id/scenes/:n/media', async (req, res, { id, n }) => {
    const p = await one(id); if (!p) return send(res, 404, { error: 'Proje bulunamadı' });
    const sc = (p.scenes || []).find(x => x.n === +n); if (!sc) return send(res, 404, { error: 'Sahne bulunamadı' });
    if (sc.card) return send(res, 400, { error: 'Siyah karta görüntü yüklenmez; önce sahne planında "Siyah kart" işaretini kaldırın' });
    const type = String(req.headers['content-type'] || '');
    const video = /video\/(mp4|quicktime|webm)/.test(type);
    const ext = video ? (/webm/.test(type) ? 'webm' : /quicktime/.test(type) ? 'mov' : 'mp4') : /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /jpe?g/.test(type) ? 'jpg' : null;
    if (!ext) return send(res, 400, { error: 'Yalnızca video (MP4, MOV, WEBM) ya da görsel (JPG, PNG, WEBP) yüklenebilir' });
    let buf; try { buf = await readRaw(req, video ? 300e6 : 20e6); } catch (e) { return send(res, 413, { error: e.message }); }
    const saved = await storage.upload(fp(id, video ? 'clips' : 'frames', `s${sc.n}-yuklenen-${stamp()}.${ext}`), buf, type);
    await mutate(id, x => {
      const y = x.scenes.find(y => y.n === sc.n);
      if (video) { y.video = saved; y.video_sec = y.sec; y.still = false; y.upload = 'video'; }
      else { y.image = saved; y.video = null; y.still = true; y.upload = 'image'; }
      y.vreq = null; y.video_raw = null; y.lipsync = false; y.status = 'done'; y.error = null;
    });
    send(res, 200, await view(await one(id)));
  }, 'admin');
  on('POST', '/api/sinema/projects/:id/music', async (req, res, { id }) => {
    const buf = await readRaw(req, 30e6); const type = String(req.headers['content-type'] || 'audio/mpeg');
    const ext = /wav/.test(type) ? 'wav' : /ogg/.test(type) ? 'ogg' : /mp4|m4a|aac/.test(type) ? 'm4a' : 'mp3';
    const saved = await storage.upload(fp(id, 'music', `yuklenen-${stamp()}.${ext}`), buf, type);
    await mutate(id, p => { p.audio = { music: saved, uploaded: true }; });
    send(res, 200, { ok: true });
  }, 'admin');
  on('POST', '/api/sinema/projects/:id/action', async (req, res, { id }) => {
    const b = await readBody(req); const p = await one(id);
    if (!p) return send(res, 404, { error: 'Proje bulunamadı' });
    const a = b.action;
    if (a === 'auto') { await setState(id, { auto: !!b.value }); return send(res, 200, { ok: true }); }
    if (p.status === 'working') return send(res, 409, { error: 'Bu aşama hâlâ çalışıyor, bitmesini bekleyin' });
    switch (a) {
      case 'approve': await advance(id); break;
      case 'retry': start(id, p.stage); break;
      case 'lipsync': start(id, 'videos', { lipOnly: true }); break;
      case 'regenerate':
        if (!['script', 'board'].includes(p.stage)) return send(res, 400, { error: 'Bu aşamada kullanılamaz' });
        if (p.opts && p.opts.ready) return send(res, 400, { error: 'Hazır senaryoda Claude planı yeniden yazmaz; planları doğrudan düzenleyin' });
        start(id, p.stage, { feedback: String(b.feedback || 'Daha iyi bir versiyon yaz.').slice(0, 3000) }); break;
      case 'goto':
        if (!STAGES.includes(b.stage) || STAGES.indexOf(b.stage) > STAGES.indexOf(p.stage)) return send(res, 400, { error: 'Geçersiz aşama' });
        await setState(id, { stage: b.stage, status: 'review', error: null }); break;
      case 'save': await mutate(id, x => {
        if (['1:1', '16:9', '9:16'].includes(b.aspect)) x.opts = { ...x.opts, aspect: b.aspect };
        if (b.script) x.script = { ...x.script, ...b.script };
        if (b.title) x.title = String(b.title).slice(0, 120);
        if (Array.isArray(b.characters)) x.characters = b.characters.map(c => { const o = (x.characters || []).find(y => y.id === c.id) || {}; const m = { ...o, ...c, image: o.image, src_ref: o.src_ref }; delete m.src_ref_url; if (c.look_en !== undefined && c.look_en !== o.look_en) m.image = null; return m; });
        if (Array.isArray(b.scenes)) x.scenes = b.scenes.map((s, i) => { const o = (x.scenes || []).find(y => y.n === s.n) || {}; const m = { ...o, ...s, n: i + 1, image: o.image, video: o.video, voice: o.voice }; if ((s.image_en !== undefined && s.image_en !== o.image_en) || (s.place !== undefined && (s.place || '') !== (o.place || ''))) { m.image = null; m.video = null; } if (s.motion_en !== undefined && s.motion_en !== o.motion_en) m.video = null; if ((s.narration !== undefined && s.narration !== o.narration) || (s.speaker !== undefined && s.speaker !== o.speaker)) { m.voice = null; m.voice_sec = 0; } if (s.sfx_en !== undefined && s.sfx_en !== o.sfx_en) m.sfx = null; if (+s.sec && +s.sec !== +o.sec && o.upload !== 'video') m.video = null; return m; });
      }); break;
      case 'subtitles': {
        const lang = ['tr', 'en', 'ar'].includes(b.lang) ? b.lang : null;
        if (!lang) return send(res, 400, { error: 'Dil: tr, en ya da ar' });
        const p0 = await one(id); if (!p0.final) return send(res, 400, { error: 'Önce filmin kurgusu bitmeli' });
        try { subtitleLines(p0); } catch (e) { return send(res, 400, { error: e.message }); }
        await mutate(id, x => { x.final = { ...x.final, subs: { ...(x.final.subs || {}), [lang]: { working: true, at: now() } } }; });
        makeSubtitles(id, lang).catch(e => mutate(id, x => { x.final = { ...x.final, subs: { ...(x.final.subs || {}), [lang]: { error: String(e.message).slice(0, 300), at: now() } } }; }).catch(() => {}));
        break;
      }
      case 'lexicon': await mutate(id, x => { x.opts = { ...x.opts, lexicon: (Array.isArray(b.lexicon) ? b.lexicon : []).filter(e => e && e.w && e.say).map(e => ({ w: String(e.w).trim().slice(0, 80), say: String(e.say).trim().slice(0, 80) })).slice(0, 300) }; }); break;
      case 'charref': {
        if (b.path && !/^sinema\/yuklenen\/[0-9a-f-]+\.(jpg|png|webp)$/.test(b.path)) return send(res, 400, { error: 'Geçersiz görsel' });
        const pt = b.path && b.portrait && typeof b.portrait === 'object' ? Object.fromEntries(['title', 'artist', 'date', 'license', 'page', 'person'].map(k => [k, String(b.portrait[k] || '').slice(0, 300)])) : null;
        await mutate(id, x => { const c = (x.characters || []).find(c => c.id === b.id); if (!c) return; c.src_ref = b.path || null; c.portrait = pt; c.image = null; c.ref = true; c.status = null; });
        return send(res, 200, await view(await one(id)));
      }
      case 'redo': {
        const map = { char: 'chars', frame: 'frames', voice: 'audio', video: 'videos', sfx: 'audio' }; const stage = map[b.kind];
        if (!stage) return send(res, 400, { error: 'Geçersiz tür' });
        const fix = String(b.fix || '').trim().slice(0, 500);
        if (b.kind === 'char') await mutate(id, x => { const c = x.characters.find(c => c.id === b.id); if (fix) { c.fix_from = c.image; c.fix_now = c.image ? fix : null; c.look_en = `${c.look_en || ''} Ek ayrıntı: ${fix}.`.trim(); } else if (b.look_en) c.look_en = b.look_en; c.image = null; });
        if (b.kind === 'frame') await mutate(id, x => { const s = x.scenes.find(s => s.n === +b.id); if (fix) { s.fix_from = s.image; s.fix_now = s.image ? fix : null; s.image_en = `${s.image_en || ''} Ek ayrıntı: ${fix}.`.trim(); } else if (b.prompt) s.image_en = b.prompt; s.image = null; s.video = null; s.video_raw = null; s.lipsync = false; });
        if (b.kind === 'video') await mutate(id, x => { const s = x.scenes.find(s => s.n === +b.id); if (b.prompt) s.motion_en = b.prompt; s.video = null; s.vreq = null; s.video_raw = null; s.lipsync = false; });
        if (b.kind === 'voice') await mutate(id, x => { const s = x.scenes.find(s => s.n === +b.id); if (b.prompt !== undefined) s.narration = b.prompt; if (b.speaker) s.speaker = b.speaker; s.voice = null; if (s.video_raw) { s.video = s.video_raw; s.video_raw = null; s.lipsync = false; } });
        if (b.kind === 'sfx') await mutate(id, x => { const s = x.scenes.find(s => s.n === +b.id); if (b.prompt !== undefined) s.sfx_en = String(b.prompt).slice(0, 300); s.sfx = null; });
        start(id, stage, { only: b.kind === 'char' ? b.id : +b.id, sfxOnly: b.kind === 'sfx' }); break;
      }
      case 'speakmono': {
        // Anlatıcı önce: anlatımı senaryo aşamasında seslendir, dinlenebilsin (sahne planı bu sesi kullanır, yeniden üretmez)
        if (!p.opts.voice_first) return send(res, 400, { error: 'Bu film anlatıcı önce modunda değil' });
        if (!['script', 'chars'].includes(p.stage)) return send(res, 400, { error: 'Anlatım senaryo ve karakter aşamalarında seslendirilir' });
        const key = id + ':speakmono'; if (running.has(key)) return send(res, 409, { error: 'Seslendirme zaten sürüyor' });
        if (b.pace !== undefined) await mutate(id, x => { x.opts = { ...x.opts, pace: b.pace !== false }; });
        if (b.pause_len !== undefined || b.pause_mode !== undefined) await mutate(id, x => { x.opts = { ...x.opts, ...(['kisa', 'orta', 'uzun'].includes(b.pause_len) ? { pause_len: b.pause_len } : {}), ...(['konu', 'cumle'].includes(b.pause_mode) ? { pause_mode: b.pause_mode } : {}) }; });
        if (b.speed !== undefined) { const sp = +b.speed; if (sp && (sp < 0.7 || sp > 1.2)) return send(res, 400, { error: 'Geçersiz hız' }); await mutate(id, x => { x.opts = { ...x.opts, tts_speed: sp || null }; }); }
        if (typeof b.text === 'string' && b.text.trim()) {
          const paras = b.text.replace(/\r/g, '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).slice(0, 80);
          const cur = ((p.script && p.script.monologue) || []).map(m => m.text).join('\n\n');
          if (paras.join('\n\n') !== cur) await mutate(id, x => { const old = (x.script && x.script.monologue) || []; x.script = { ...x.script, monologue: paras.map((t, i) => ({ ...(old[i] || {}), text: t.slice(0, 3000) })) }; x.opts = { ...x.opts, transcript: null, source_audio: null }; x.scenes = []; });
        }
        running.add(key);
        await setState(id, { status: 'working', error: null, progress: { text: 'Anlatım seslendiriliyor…' } });
        (async () => {
          let err = null;
          try { const q2 = await mutate(id, x => { x.opts = { ...x.opts, transcript: null, source_audio: null }; x.scenes = []; }); await synthMonologue(id, q2); }
          catch (e) { err = e.message; console.error('[sinema] anlatım seslendirme:', e.message); }
          finally { running.delete(key); await mutate(id, x => { x.status = err ? 'error' : 'review'; x.error = err; x.progress = null; }).catch(() => {}); }
        })();
        break;
      }
      case 'factcheck': {
        // Doğrulama ajanını elle çalıştır (senaryo aşamasında)
        if (p.stage !== 'script') return send(res, 400, { error: 'Doğrulama senaryo aşamasında yapılır' });
        const key = id + ':factcheck'; if (running.has(key)) return send(res, 409, { error: 'Doğrulama zaten çalışıyor' });
        running.add(key);
        await setState(id, { status: 'working', error: null, progress: { text: 'Doğrulama ajanı başlıyor…' } });
        (async () => { try { await factCheck(id); } catch (e) { await mutate(id, x => { x.opts = { ...x.opts, factcheck: { error: e.message.slice(0, 300) } }; }).catch(() => {}); } finally { running.delete(key); await mutate(id, x => { x.status = 'review'; x.progress = null; }).catch(() => {}); } })();
        break;
      }
      case 'factfix': {
        // Doğrulama sonucundaki düzeltmeleri Claude'a senaryoya işlet
        if (p.stage !== 'script') return send(res, 400, { error: 'Bu işlem senaryo aşamasında yapılır' });
        const fc = p.opts.factcheck || {}; const bad = [...(fc.items || []), ...(fc.extra || [])].filter(x => x.verdict !== 'dogru' && (x.fix || x.note));
        if (!bad.length) return send(res, 400, { error: 'Düzeltilecek bilgi yok' });
        start(id, 'script', { feedback: 'DOĞRULAMA AJANININ BULGULARINA GÖRE DÜZELT (yalnız bu noktaları değiştir, gerisini koru; düzeltilen bilgileri check listesinden çıkar):\n' + bad.map(x => `- ${x.claim} → ${x.verdict === 'yanlis' ? 'YANLIŞ' : x.verdict === 'kismen' ? 'KISMEN DOĞRU' : 'BELİRSİZ'}: ${x.note}${x.fix ? ' Doğrusu/ihtiyatlı ifade: ' + x.fix : ''}`).join('\n') });
        break;
      }
      case 'monologue': {
        // Anlatıcı önce: anlatım metnini elle düzelt (boş satırla ayrılmış paragraflar); ses ve sahne planı yeniden üretilir
        if (!p.opts.voice_first) return send(res, 400, { error: 'Bu film anlatıcı önce modunda değil' });
        if (!['script', 'chars', 'board'].includes(p.stage)) return send(res, 400, { error: 'Anlatım yalnız senaryo, karakter ve sahne planı aşamalarında değiştirilebilir' });
        const paras = String(b.text || '').replace(/\r/g, '').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).slice(0, 80);
        if (!paras.length) return send(res, 400, { error: 'Anlatım boş olamaz' });
        await mutate(id, x => { const old = (x.script && x.script.monologue) || []; x.script = { ...x.script, monologue: paras.map((t, i) => ({ ...(old[i] || {}), text: t.slice(0, 3000) })) }; x.opts = { ...x.opts, transcript: null, source_audio: null }; x.scenes = []; });
        if (p.stage === 'board') start(id, 'board', {});
        break;
      }
      case 'narrator':
      case 'voices': {
        if (p.opts.voice_first && (b.narrator !== undefined || b.action === 'narrator') && !['script', 'chars', 'board'].includes(p.stage)) return send(res, 400, { error: 'Anlatıcı önce filmlerde anlatıcı sesi senaryo/sahne planı aşamasında seçilir (anlatım tek parça seslendirilir, planlar ona göre kurulur)' });
        // Filmin seslerini değiştir: anlatıcı ve/veya karakterler. Yalnız sesi gerçekten değişen planlar yeniden seslendirilir.
        const ok = v => !v || /^[A-Za-z0-9]{8,40}$/.test(v);
        const nv = b.action === 'narrator' ? String(b.voice_id || '').trim() : b.narrator === undefined ? undefined : String(b.narrator || '').trim();
        const chars = b.chars && typeof b.chars === 'object' ? Object.fromEntries(Object.entries(b.chars).map(([k, v]) => [String(k), String(v || '').trim()])) : {};
        if (!ok(nv) || !Object.values(chars).every(ok)) return send(res, 400, { error: 'Geçersiz ses' });
        const s = await S(); let n = 0, restartBoard = false;
        await mutate(id, x => {
          const before = Object.fromEntries(x.scenes.map(sc => [sc.n, voiceFor(x, sc, s)]));
          const cv = { ...((x.opts && x.opts.char_voices) || {}) };
          for (const [k, v] of Object.entries(chars)) { if (!(x.characters || []).some(c => c.id === k)) continue; if (v) cv[k] = v; else delete cv[k]; }
          x.opts = { ...x.opts, char_voices: cv, ...(nv !== undefined ? { narrator_voice: nv || null } : {}) };
          if (x.opts.voice_first && nv !== undefined && x.opts.transcript) { x.opts = { ...x.opts, transcript: null, source_audio: null }; x.scenes = []; restartBoard = x.stage === 'board'; }
          for (const sc of x.scenes) {
            if (!(sc.narration || '').trim() || voiceFor(x, sc, s) === before[sc.n]) continue;
            sc.voice = null; n++;
            if (sc.video_raw) { sc.video = sc.video_raw; sc.video_raw = null; sc.lipsync = false; }
          }
        });
        if (restartBoard) start(id, 'board', {});
        else if (n && !p.opts.voice_first) start(id, 'audio', {});
        break;
      }
      case 'music': await mutate(id, x => { if (b.prompt) x.script = { ...x.script, music: b.prompt }; x.audio = null; }); start(id, 'audio', { musicOnly: 'force' }); break;
      case 'nomusic': await mutate(id, x => { x.audio = { music: null, skipped: true }; }); break;
      case 'cleanup': {
        const keep = new Set([p.final && p.final.path, ...(p.scenes || []).map(s => s.image), ...(p.characters || []).map(c => c.image)]);
        const del = pathsOf(p).filter(x => !keep.has(x));
        try { await storage.remove(del); } catch (e) { return send(res, 200, { ok: false, error: e.message }); }
        await mutate(id, x => { x.scenes = x.scenes.map(s => ({ ...s, video: null, video_raw: null, lipsync: false, voice: null })); x.audio = x.audio ? { ...x.audio, music: null } : x.audio; x.final = { ...x.final, cleaned: true }; });
        return send(res, 200, { ok: true, removed: del.length });
      }
      default: return send(res, 400, { error: 'Bilinmeyen işlem' });
    }
    send(res, 200, { ok: true });
  }, 'admin');
  return { start, freeImage, textToImage, transcribe };   // podcast kukla arka plan kütüphanesi de kullanır
};
