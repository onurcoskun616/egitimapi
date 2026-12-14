// Podcast Stüdyosu (yalnızca yönetici): konu → Claude iki sunuculu sohbet senaryosu (web doğrulamalı) → kullanıcı
// düzenler / onaylar → her satır kendi sunucusunun ElevenLabs sesiyle seslendirilir → MP3'ler sunucuda birleştirilir.
// Hazır metin de yapıştırılabilir ("ERAY: … / ONUR: …"). Değişmeyen satırlar yeniden seslendirilmez (kredi korunur).
// Ayarlar settings tablosunda key='podcast': sunucu adları + ElevenLabs ses kimlikleri, model, satır arası boşluk.
const crypto = require('crypto');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const P = require('./podcast-prompts');
const TR = require('./tr-sayi');
const AL = require('./podcast-align');
const K = require('../public/kukla-char.js');
const SRC = require('./sources');
const HK = require('./hikaye-kurallari');   // açılış (hook) puanı, ama/bu yüzden ve yapay zekâ izi denetimi   // kullanıcının yüklediği PDF / Word / PowerPoint / Excel kaynakları   // kukla karakterler (tarayıcı editörü ve render ile ortak)

/* ---------- MP3: çerçeve ayrıştırma, sessizlik ve birleştirme (ffmpeg gerekmez) ---------- */
const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SR1 = [44100, 48000, 32000];
function head(b, i) {
  if (i + 4 > b.length || b[i] !== 0xFF || (b[i + 1] & 0xE0) !== 0xE0) return null;
  const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, bri = b[i + 2] >> 4, sri = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
  if (ver === 1 || layer !== 1 || bri === 0 || bri === 15 || sri === 3) return null;   // yalnızca Layer III
  const m1 = ver === 3, sr = SR1[sri] / (m1 ? 1 : ver === 2 ? 2 : 4), br = (m1 ? BR1 : BR2)[bri] * 1000;
  const len = Math.floor((m1 ? 144 : 72) * br / sr) + pad;
  return { len, sr, spf: m1 ? 1152 : 576, mono: ((b[i + 3] >> 6) & 3) === 3, m1 };
}
function mp3Frames(b) {
  let i = 0;
  if (b.length > 10 && b.toString('latin1', 0, 3) === 'ID3') i = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127)) + ((b[5] & 16) ? 10 : 0);
  let end = b.length; if (end >= 128 && b.toString('latin1', end - 128, end - 125) === 'TAG') end -= 128;
  const out = []; let first = true;
  while (i < end) {
    const h = head(b, i);
    if (!h || i + h.len > end) { i++; continue; }
    if (first) {   // Xing/Info/VBRI üst bilgi çerçevesi birleştirmede süreyi bozar; atlanır
      first = false; const s = b.toString('latin1', i + 4, Math.min(i + h.len, i + 4 + 40));
      if (/Xing|Info|VBRI/.test(s)) { i += h.len; continue; }
    }
    out.push({ off: i, len: h.len, h }); i += h.len;
  }
  return out;
}
// Örnek çerçevenin başlığıyla sessiz çerçeve (yan bilgi sıfır → çözücü sessizlik üretir)
function silentFrame(b, f) {
  const hd = Buffer.from(b.subarray(f.off, f.off + 4));
  hd[1] |= 1; hd[2] &= ~0x02;   // CRC yok, dolgu yok
  const h = head(hd, 0), fr = Buffer.alloc(h.len); hd.copy(fr, 0); return { buf: fr, h };
}
// gaps: sayı (tüm geçişler) ya da her parçadan önceki sessizlik dizisi (sn)
function stitch(clips, gaps = 0.35) {
  const parts = []; let frames = 0, sr = 44100, spf = 1152, sil = null;
  clips.forEach((buf, k) => {
    const fs = mp3Frames(buf); if (!fs.length) return;
    if (!sil) { sil = silentFrame(buf, fs[0]); sr = fs[0].h.sr; spf = fs[0].h.spf; }
    const g = Array.isArray(gaps) ? (+gaps[k] || 0) : gaps;
    if (k > 0 && g > 0) { const n = Math.round(g * sr / spf); for (let j = 0; j < n; j++) parts.push(sil.buf); frames += n; }
    for (const f of fs) parts.push(buf.subarray(f.off, f.off + f.len));
    frames += fs.length;
  });
  if (!frames) throw new Error('Birleştirilecek ses bulunamadı');
  return { buf: Buffer.concat(parts), sec: +(frames * spf / sr).toFixed(2) };
}

// Diyalog API isteği başına en fazla ~2000 karakter: satırları sınır aşılmadan, mümkünse kısa tepkiden sonra bölmeden gruplar
function chunkLines(texts, max = 1800) {
  const out = []; let cur = [], len = 0;
  texts.forEach((t, i) => {
    if (cur.length && len + t.length > max) { out.push(cur); cur = []; len = 0; }
    cur.push(i); len += t.length;
  });
  if (cur.length) out.push(cur);
  return out;
}

/* ---------- ffmpeg varsa: gerçek karışım (kısa örtüşmeler, sessizlik kırpma, ses seviyesi eşitleme) ---------- */
const SR = 44100;
let FF = null, FF_AT = 0;
function hasFF() { if (FF === null || (!FF && Date.now() - FF_AT > 10 * 60e3)) { FF = spawnSync('ffmpeg', ['-version'], { timeout: 10000 }).status === 0; FF_AT = Date.now(); } return FF; }
// ffmpeg'i sunucuyu kilitlemeden (asenkron) çalıştırır
function runFF(args, input, timeoutMs = 600000) {
  return new Promise((ok, bad) => {
    const pr = spawn('ffmpeg', args); const out = [], err = [];
    const t = setTimeout(() => { pr.kill('SIGKILL'); bad(new Error('ffmpeg zaman aşımı')); }, timeoutMs);
    pr.stdout.on('data', d => out.push(d)); pr.stderr.on('data', d => err.push(d));
    pr.on('error', e => { clearTimeout(t); bad(e); });
    pr.on('close', code => { clearTimeout(t); code === 0 ? ok(Buffer.concat(out)) : bad(new Error('ffmpeg: ' + Buffer.concat(err).toString().slice(0, 200))); });
    pr.stdin.on('error', () => {}); pr.stdin.end(input);
  });
}
async function decodePCM(buf) {
  const b = await runFF(['-v', 'error', '-i', 'pipe:0', '-f', 's16le', '-ac', '1', '-ar', String(SR), 'pipe:1'], buf, 120000);
  const a = new Int16Array(b.length >> 1); for (let k = 0; k < a.length; k++) a[k] = b.readInt16LE(k * 2); return a;
}
// Baştaki ve sondaki sessizliği kırpar (konuşmalar arası boşluğu biz belirleriz)
function trimPCM(pcm) {
  const thr = 260; let a = 0, b = pcm.length - 1;
  while (a < pcm.length && Math.abs(pcm[a]) < thr) a++;
  while (b > a && Math.abs(pcm[b]) < thr) b--;
  if (a >= b) { pcm.off = 0; return pcm; }
  const a0 = Math.max(0, a - Math.round(0.03 * SR)); const sub = pcm.subarray(a0, Math.min(pcm.length, b + Math.round(0.09 * SR)));
  sub.off = a0; return sub;   // off: kırpılan baş (örnek sayısı) — kelime zamanlarını kaydırmak için
}
// Satır başlangıç zamanları: p = n normal · h hemen · o araya girer (örtüşür) · d duraksar
function timeline(lines, durs, gap, overlap) {
  const starts = []; let cursor = 0, ps = 0, pe = 0;
  lines.forEach((l, i) => {
    let st;
    if (i === 0) st = 0;
    else if (l.p === 'o' && overlap) st = Math.max(ps + 0.25, pe - Math.min(0.75, 0.35 * (pe - ps)));
    else {
      const jit = ((i * 7919) % 13 - 6) / 100;   // ±0,06 sn: robotik eşit aralıkları kırar
      const g = l.p === 'h' ? Math.min(gap, 0.12) + jit / 2 : l.p === 'd' ? gap + 0.7 : l.p === 'o' ? 0.04 : gap + jit;
      st = cursor + Math.max(0.02, g);
    }
    starts.push(st);
    const en = st + durs[i];
    if (l.p !== 'o' || !overlap) { ps = st; pe = en; }
    cursor = Math.max(cursor, en);
  });
  return { starts, total: cursor };
}
// Konuşmaları aynı ortalama ses yüksekliğine getirir (satırlar arası seviye zıplamasını önler)
function levelPCM(pcm, target = 0.1) {
  const off = pcm.off || 0; const r = levelPCM0(pcm, target); r.off = off; return r;
}
function levelPCM0(pcm, target) {
  let sum = 0, c = 0; for (let k = 0; k < pcm.length; k++) { const v = pcm[k] / 32768; if (Math.abs(v) > 0.02) { sum += v * v; c++; } }
  if (c < 200) return pcm;
  const g = Math.max(0.4, Math.min(2.5, target / Math.sqrt(sum / c)));
  const out = new Int16Array(pcm.length); for (let k = 0; k < pcm.length; k++) out[k] = Math.max(-32767, Math.min(32767, Math.round(pcm[k] * g)));
  return out;
}
async function mixEncode(pcms, starts, total) {
  const n = Math.ceil((total + 0.6) * SR), out = new Float32Array(n);
  // her parçaya kısa giriş/çıkış yumuşatması: birleşim yerlerinde tık/çıtırtı olmasın
  const fi = Math.round(0.015 * SR), fo = Math.round(0.035 * SR);
  pcms.forEach((pcm, i) => { const o = Math.round(starts[i] * SR), L = pcm.length; for (let k = 0; k < L && o + k < n; k++) { const g = Math.min(1, (k + 1) / fi, (L - k) / fo); out[o + k] += pcm[k] / 32768 * g; } });
  let peak = 0; for (let k = 0; k < n; k++) { const v = Math.abs(out[k]); if (v > peak) peak = v; }
  const g = peak > 0.97 ? 0.97 / peak : 1, i16 = new Int16Array(n);
  for (let k = 0; k < n; k++) i16[k] = Math.max(-32767, Math.min(32767, Math.round(out[k] * g * 32767)));
  const mp3 = await runFF(['-v', 'error', '-f', 's16le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0', '-af', 'highpass=f=60,adeclick,loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', String(SR), '-b:a', '128k', '-f', 'mp3', 'pipe:1'], Buffer.from(i16.buffer), 900000);
  return { buf: mp3, sec: +(n / SR).toFixed(2) };
}
const mp3Sec = buf => { const fs = mp3Frames(buf); return fs.length ? +(fs.length * fs[0].h.spf / fs[0].h.sr).toFixed(2) : 0; };

const TZ = require('../public/tarzlar.js');   // görsel tarzlar (kukla videosuna renk/doku/film efekti)
module.exports = function podcast({ on: on0, db, q, send: send0, readBody: readBody0, storage, ctxFor, logClaude, logUsage, dispatch, now, sinema }) {
  // İç çağrı: başka modüller (YouTube Stüdyosu) aynı uç noktaları HTTP'siz çağırır → { code, body }
  const H = new Map();
  const on = (m, p, fn, ...r) => { H.set(m + ' ' + p, fn); return on0(m, p, fn, ...r); };
  const readBody = (req, ...r) => req && req.__inner ? Promise.resolve(req.body || {}) : readBody0(req, ...r);
  const send = (res, code, body) => res && res.__inner ? (res.out = { code, body }) : send0(res, code, body);
  async function call(method, route, params = {}, body = {}) {
    const fn = H.get(method + ' ' + route); if (!fn) throw new Error('Podcast iç çağrısı yok: ' + route);
    const res = { __inner: true, out: null }; await fn({ __inner: true, body, url: route, headers: {} }, res, params);
    return res.out || { code: 500, body: { error: 'yanıt yok' } };
  }
  const images = require('./images');
  const T = 'podcast_projects';
  const STAGES = { script: 'Senaryo yazılıyor', review: 'Senaryo onayı', voice: 'Seslendirme', video: 'Video', done: 'Hazır' };
  const sleep = ms => new Promise(ok => setTimeout(ok, ms));
  const stamp = () => Date.now().toString(36);

  (function migrate() {
    if (!process.env.DB_REST_URL) return;
    const r = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', process.env.PGDATABASE || 'egitim', '-f', path.join(__dirname, '..', 'deploy', 'podcast.sql')], { encoding: 'utf8', timeout: 30000 });
    if (r.status === 0) console.log('Podcast: tablo hazır'); else console.error('Podcast: tablo oluşturulamadı —', (r.stderr || (r.error && r.error.message) || '').slice(0, 300));
  })();

  const one = id => db.one(T, `id=eq.${q(id)}`);
  const set = (id, patch) => db.update(T, `id=eq.${q(id)}`, { ...patch, updated_at: now() });
  const progress = (id, text) => set(id, { progress: text });
  const fp = (id, ...a) => ['audio', 'podcast', id, ...a].join('/');   // audio/ öneki: R2 açıksa oraya gider
  const URLS = new Map();
  async function urlOf(p, hours = 6) {
    if (!p) return null;
    const c = URLS.get(p); if (c && c.exp > Date.now() + 3600e3) return c.url;
    const url = await storage.signedUrl(p, hours * 3600); URLS.set(p, { url, exp: Date.now() + hours * 3600e3 }); return url;
  }

  /* ---------- ayarlar (settings key='podcast') ---------- */
  const MAXH = 40, HCOL = ['#e0a458', '#7fa8d6', '#8fc28a', '#d98bb5', '#c9a0f0', '#e6d36b', '#e07a5f', '#81b29a', '#f2cc8f', '#9fa8da'];
  const DEF = { hosts: [{ name: 'Eray', voice_id: '', speed: 1 }, { name: 'Onur', voice_id: '', speed: 1 }], model: 'eleven_v3', engine: 'diyalog', seed: 0, gap: 0.35, stability: 0.5, similarity: 0.8, style: 0.2, show: '' };
  const ENGINES = { diyalog: 'Diyalog (önerilen): ElevenLabs sohbeti bütün olarak üretir, ses tonu tutarlı kalır (Eleven v3)', satir: 'Satır satır: her konuşma ayrı üretilir, kısa örtüşme yapılabilir, tek satır yeniden okutulabilir' };
  const MODELS = { eleven_v3: 'Eleven v3 (önerilen: en doğal; gülme, iç çekme etiketlerini okur)', eleven_multilingual_v2: 'Multilingual v2 (en kararlı Türkçe; etiketler okunmaz)', eleven_turbo_v2_5: 'Turbo v2.5 (hızlı, ucuz)', eleven_flash_v2_5: 'Flash v2.5 (en hızlı, en ucuz)' };
  const clamp = (v, a, b, d) => Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d;
  async function getSettings() {
    const row = await db.one('settings', 'key=eq.podcast').catch(() => null); const v = (row && row.value) || {};
    const raw = Array.isArray(v.hosts) && v.hosts.length >= 2 ? v.hosts.slice(0, MAXH) : DEF.hosts;
    const hosts = raw.map((h, i) => ({ name: '', voice_id: '', speed: 1, ...(DEF.hosts[i] || {}), color: HCOL[i % HCOL.length], ...(h || {}) }));
    return { ...DEF, ...v, hosts };
  }
  async function saveSettings(b) {
    const cur = await getSettings();
    const v = {
      hosts: (Array.isArray(b.hosts) && b.hosts.length >= 2 ? b.hosts.slice(0, MAXH) : cur.hosts).map((h0, i) => { const h = (Array.isArray(b.hosts) ? h0 : {}) || {}, c = cur.hosts[i] || { name: '', voice_id: '', speed: 1, photo: null, color: HCOL[i % HCOL.length] }; return { name: String(h.name == null ? c.name : h.name).trim().slice(0, 30) || ((DEF.hosts[i] && DEF.hosts[i].name) || `Konuşmacı ${i + 1}`), voice_id: String(h.voice_id == null ? c.voice_id : h.voice_id).trim().slice(0, 60), speed: clamp(h.speed == null ? c.speed : h.speed, 0.7, 1.2, 1), photo: h.photo === null ? null : (c.photo || null), color: /^#[0-9a-f]{6}$/i.test(String(h.color || '')) ? h.color : (c.color || HCOL[i % HCOL.length]), role: String(h.role == null ? (c.role || '') : h.role).trim().slice(0, 160), kind: ['sunucu', 'anlatici', 'karakter'].includes(h.kind) ? h.kind : (c.kind || 'sunucu'), hidden: h.hidden == null ? !!c.hidden : !!h.hidden, kukla: h.kukla === null ? null : h.kukla ? K.clean(h.kukla) : (c.kukla || null) }; }),
      model: MODELS[b.model] ? b.model : cur.model,
      engine: ['diyalog', 'satir'].includes(b.engine) ? b.engine : (cur.engine || 'diyalog'),
      vs_source: ['elevenlabs', 'panel'].includes(b.vs_source) ? b.vs_source : (cur.vs_source || 'elevenlabs'),
      seed: Math.max(0, Math.min(4294967295, Math.round(+(b.seed == null ? cur.seed : b.seed) || 0))),
      gap: clamp(b.gap == null ? cur.gap : b.gap, 0, 2, DEF.gap),
      stability: clamp(b.stability == null ? cur.stability : b.stability, 0, 1, DEF.stability),
      similarity: clamp(b.similarity == null ? cur.similarity : b.similarity, 0, 1, DEF.similarity),
      style: clamp(b.style == null ? cur.style : b.style, 0, 1, DEF.style),
      show: String(b.show == null ? cur.show : b.show).trim().slice(0, 80),
    };
    const row = await db.one('settings', 'key=eq.podcast').catch(() => null);
    if (row) await db.update('settings', 'key=eq.podcast', { value: v, updated_at: now() }); else await db.insert('settings', { key: 'podcast', value: v });
    return v;
  }
  const elKey = () => { if (!process.env.ELEVENLABS_API_KEY) throw new Error('ELEVENLABS_API_KEY tanımlı değil (sunucudaki .env dosyası)'); return process.env.ELEVENLABS_API_KEY; };
  async function listVoices() {
    const all = []; let token = null;
    for (let k = 0; k < 5; k++) {
      const r = await fetch(`https://api.elevenlabs.io/v2/voices?page_size=100${token ? '&next_page_token=' + encodeURIComponent(token) : ''}`, { headers: { 'xi-api-key': elKey() } });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('ElevenLabs sesleri alınamadı: ' + ((j.detail && (j.detail.message || j.detail)) || r.status));
      for (const v of j.voices || []) all.push({ voice_id: v.voice_id, name: v.name, category: v.category || '', models: v.high_quality_base_model_ids || [], settings: v.settings || null });
      if (!j.has_more || !j.next_page_token) break; token = j.next_page_token;
    }
    const rank = c => c === 'premade' ? 2 : c === 'professional' || c === 'cloned' || c === 'generated' ? 0 : 1;
    return all.sort((a, b) => rank(a.category) - rank(b.category) || a.name.localeCompare(b.name, 'tr'));
  }
  // Ses kimliği boşsa, ElevenLabs hesabındaki aynı adlı sesi (ör. "Eray") otomatik bağlar
  async function autoMatch(s) {
    if (s.hosts.every(h => h.voice_id)) return { s, voices: null };
    let voices; try { voices = await listVoices(); } catch (e) { return { s, voices: null, err: e.message }; }
    const low = x => String(x || '').toLocaleLowerCase('tr');
    let changed = false;
    s.hosts.forEach(h => { if (h.voice_id) return; const v = voices.find(v => low(v.name) === low(h.name)) || voices.find(v => low(v.name).includes(low(h.name))); if (v) { h.voice_id = v.voice_id; changed = true; } });
    if (changed) await saveSettings(s);
    return { s, voices };
  }

  /* ---------- Claude: senaryo ---------- */
  function parseJSON(t) {
    const m = String(t || '').match(/```(?:json)?\s*([\s\S]*?)```/); const s = m ? m[1] : String(t || '');
    try { return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); } catch (e) { throw new Error('Claude yanıtı okunamadı: ' + e.message); }
  }
  function cleanRoles(r, cast) {
    const out = {};
    for (const i of cast) { const x = (r || {})[i]; if (!x) continue; const key = P.ROLES[x.key] ? x.key : ''; const note = String(x.note || '').trim().slice(0, 200); if (key || note) out[i] = { key, note }; }
    return out;
  }
  const castOf = (p, s) => { const c = ((p.opts && p.opts.cast) || [0, 1]).filter(i => s.hosts[i]); return c.length >= 1 ? c : [0, 1]; };
  /* ---------- Video yorumu: kullanıcının videosu parça parça oynar, karakterler her parçayı yorumlar (Kukla animasyonunda) ---------- */
  function ffProbe(url) {   // süre ve boyut (ffmpeg -i çıktısından)
    return new Promise(ok => { const pr = spawn('ffmpeg', ['-hide_banner', '-i', url]); let e = ''; pr.stderr.on('data', d => e += d); pr.on('error', () => ok({})); pr.on('close', () => {
      const d = e.match(/Duration: (\d+):(\d+):([\d.]+)/), v = e.match(/Video:.*?(\d{2,5})x(\d{2,5})/);
      ok({ sec: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, w: v ? +v[1] : 0, h: v ? +v[2] : 0, audio: /Audio:/.test(e) }); }); });
  }
  const fmtT = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  async function yorumAnalyze(id) {
    const p = await one(id); const y = p.opts.yorum; if (!y || !y.path) return;
    if (!hasFF()) throw new Error('Sunucuda ffmpeg yok; video çözümlenemedi (birkaç dakika içinde otomatik kurulur, sonra "Tekrar dene").');
    await progress(id, 'Video inceleniyor: kareler ve konuşma dökümü çıkarılıyor…');
    const url = await storage.signedUrl(y.path, 3600);
    const info = await ffProbe(url);
    if (!info.sec) throw new Error('Video okunamadı; MP4 (H.264) yükleyin');
    if (info.sec > 15 * 60 + 5) throw new Error('Video en fazla 15 dakika olabilir (bu video ' + fmtT(info.sec) + ')');
    const N = Math.max(6, Math.min(16, Math.round(info.sec / 12)));
    const frames = [];
    for (let k = 0; k < N; k++) {
      const t = +((k + 0.5) * info.sec / N).toFixed(2);
      try { const buf = await runFF(['-v', 'error', '-ss', String(t), '-i', url, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', '-f', 'image2', 'pipe:1'], null, 60000);
        frames.push({ t, path: await storage.upload(['podcast', 'yorum', `${id}-kare-${k + 1}.jpg`].join('/'), buf, 'image/jpeg') }); } catch (e) { console.error('Yorum karesi', t, e.message); }
    }
    let transcript = null, tnote = '';
    if (info.audio) {
      try {
        const mp3 = await runFF(['-v', 'error', '-i', url, '-vn', '-ac', '1', '-ar', '22050', '-b:a', '64k', '-f', 'mp3', 'pipe:1'], null, 300000);
        const ap = await storage.upload(['podcast', 'yorum', `${id}-ses.mp3`].join('/'), mp3, 'audio/mpeg');
        if (sinema && sinema.transcribe) {
          const tr = await sinema.transcribe(ap); transcript = []; let g = [];
          tr.words.forEach((w, i) => { g.push(w); const nx = tr.words[i + 1]; if (!nx || nx.s - w.e > 0.7 || g.length >= 16 || /[.!?…]$/.test(w.w)) { transcript.push([g[0].s, g.map(x => x.w).join(' ')]); g = []; } });
        }
        storage.remove([ap]).catch(() => {});
      } catch (e) { tnote = e.message.slice(0, 160); console.error('Yorum dökümü:', e.message); }
    }
    if (!frames.length) throw new Error('Videodan kare çıkarılamadı');
    const cur = await one(id);
    await set(id, { opts: { ...cur.opts, yorum: { ...y, sec: +info.sec.toFixed(2), w: info.w, h: info.h, audio: info.audio, frames, transcript, tnote } } });
  }
  function yorumBlock(y) {
    return `\n\nVİDEO YORUMU BÖLÜMÜ (çok önemli): Bu bölümde konuşmacılar kullanıcının yüklediği bir videoyu birlikte izleyip yorumluyor. Video süresi ${fmtT(y.sec)} (${Math.round(y.sec)} sn).
Videodan eşit aralıklı ${y.frames.length} kare klasörde (gorsel-1 … gorsel-${y.frames.length}); zamanları: ${y.frames.map((f, k) => `${k + 1}) ${fmtT(f.t)}`).join(', ')}. ÖNCE Read aracıyla bütün karelere bak.
${y.transcript && y.transcript.length ? `Videodaki konuşmaların dökümü (zamanlı):\n${y.transcript.map(([t, x]) => `[${fmtT(t)}] ${x}`).join('\n').slice(0, 12000)}` : `Videonun konuşma dökümü yok${y.tnote ? ' (' + y.tnote + ')' : ''}; yalnızca karelere dayan.`}
AKIŞ: video 3–8 PARÇAYA bölünür; her parça oynar, durur, konuşmacılar o parçada GÖRÜLENİ ve SÖYLENENİ yorumlar (tepki, açıklama, eleştiri, merak, espri), sonra sıradaki parça oynar. Açılışta 2–4 satırlık kısa bir giriş yapılabilir (videonun ne olduğunu söyleyin), ilk parça ondan sonra oynar. Son parçadan sonra genel değerlendirme ve kapanış.
Parçalar videonun sırasını izlesin, örtüşmesin; her parça 5–45 sn; videonun tamamını kapsaması gerekmez (en ilginç yerleri seç). Yorumlar videoda gerçekten görünen ya da söylenenlere dayansın; görmediğin şeyi uydurma; emin olmadığın yerde "galiba", "gibi görünüyor" de.
JSON'a ek olarak şu alanı ver: "video": [ { "before": SATIR_NO, "from": BAŞLANGIÇ_SN, "to": BİTİŞ_SN, "what": "parçada ne oluyor, Türkçe kısa" } ] — before: parçanın hemen ÖNÜNDE oynayacağı satırın 0'dan başlayan sırası ("lines" dizisindeki konumu).`;
  }
  function yorumSegs(raw, n, sec) {
    let segs = (Array.isArray(raw) ? raw : []).map(x => ({ before: Math.max(0, Math.min(n, Math.round(+x.before || 0))), from: Math.max(0, Math.min(sec - 1, +x.from || 0)), to: Math.max(0, Math.min(sec, +x.to || 0)), what: String(x.what || '').slice(0, 160) }))
      .filter(x => x.to - x.from >= 2).map(x => ({ ...x, from: +x.from.toFixed(2), to: +Math.min(x.to, x.from + 90).toFixed(2) }));
    segs.sort((a, b) => a.before - b.before || a.from - b.from);
    return segs.slice(0, 12);
  }
  async function claudeScript(id, prev, feedback, noWeb) {
    { const p0 = await one(id); if (p0.opts && p0.opts.yorum && p0.opts.yorum.path && !p0.opts.yorum.frames) await yorumAnalyze(id); }
    const p = await one(id); const s = await getSettings(); const cast = castOf(p, s);
    const roles = (p.opts && p.opts.roles) || {};
    const user = P.userPrompt(p, cast.map(i => { const h = s.hosts[i]; const r = roles[i] && (roles[i].key || roles[i].note) ? roles[i] : { key: '', note: h.role };
      return { i, name: h.name, role: h.kind === 'karakter' && h.role && r.note !== h.role ? { key: r.key, note: [r.note, 'Kimdir: ' + h.role].filter(Boolean).join('. ') } : r }; }), prev, feedback) + SRC.sourcesPrompt(p.opts && p.opts.sources);
    const SYS = p.opts && p.opts.format === 'tarih' ? P.TARIH_SYSTEM : p.opts && p.opts.format === 'hikaye' ? P.HIKAYE_SYSTEM : p.opts && p.opts.format === 'skec' ? P.SKEC_SYSTEM : P.SYSTEM;
    const Y = p.opts.yorum && p.opts.yorum.frames && p.opts.yorum.frames.length ? p.opts.yorum : null;
    const yImgs = Y ? await Promise.all(Y.frames.map(f => storage.signedUrl(f.path, 3 * 3600))) : null;
    const web = p.opts.web !== false && !noWeb && !Y;   // video yorumunda Claude karelere bakar (web araması yok)
    await progress(id, web ? 'Claude senaryoyu yazıyor ve güncel bilgileri web aramasıyla doğruluyor (GitHub Actions, 3–10 dk)…' : 'Claude senaryoyu yazıyor (GitHub Actions, 2–5 dk)…');
    let res, verified = web;
    try {
      [res] = await ctxFor(null, 'podcast').viaActions([Y ? { system: SYS, user: user + yorumBlock(Y), images: yImgs, max_turns: 24, timeout_min: 40 } : { system: SYS, user, web, max_turns: 40, timeout_min: 40 }], process.env.CLAUDE_MODEL || undefined, { timeoutMin: 60 });
      if (!res || res.error) throw new Error((res && res.error) || 'yanıt yok');
    } catch (e) {
      if (!web) throw e;
      console.error('Podcast web doğrulamalı senaryo başarısız, araçsız deneniyor:', e.message); verified = false;
      await progress(id, 'Web araması kullanılamadı; senaryo araçsız yazılıyor…');
      [res] = await ctxFor(null, 'podcast').viaActions([{ system: SYS, user: user + '\n\n(Web araması kullanılamıyor; yalnızca emin olduğun bilgileri yaz, doğrulanması gerekenleri "check" listesine ekle.)' }]);
      if (!res || res.error) throw new Error('Claude: ' + ((res && res.error) || 'yanıt yok'));
    }
    if (res.usage) logClaude(null, [res.usage], 'podcast').catch(() => {});
    const rawJ = parseJSON(res.text);
    let script = P.normalize(rawJ, cast); script.verified = verified;
    if (Y) { const cur = await one(id); await set(id, { opts: { ...cur.opts, yorum: { ...cur.opts.yorum, segs: yorumSegs(rawJ.video, script.lines.length, Y.sec) } } }); }
    // Anlatıcı payı denetimi: hedefi belirgin aşarsa Claude bir kez daha, anlatımı diyaloğa çevirerek yazar
    const narrIdx = cast.filter(i => { const r = roles[i] && roles[i].key; return r === 'anlatici' || r === 'tanik' || (!r && s.hosts[i].kind === 'anlatici'); });
    const target = p.opts.narr || (p.opts.format === 'tarih' ? 0.25 : 0);
    const share = sc => { const w = l => l.t.split(/\s+/).length; const tot = sc.lines.reduce((a, l) => a + w(l), 0) || 1; return sc.lines.filter(l => narrIdx.includes(l.h)).reduce((a, l) => a + w(l), 0) / tot; };
    if (target && narrIdx.length && !feedback) {
      const sh = share(script);
      if (sh > target + 0.07) {
        await progress(id, `Anlatıcı payı %${Math.round(sh * 100)} (hedef %${Math.round(target * 100)}): Claude anlatımı karakter diyaloğuna çeviriyor…`);
        try {
          const [r2] = await ctxFor(null, 'podcast').viaActions([{ system: SYS, user: P.userPrompt(p, cast.map(i => ({ i, name: s.hosts[i].name, role: roles[i] || { key: '', note: s.hosts[i].role } })), script, `Anlatıcı payı şu an %${Math.round(sh * 100)}, hedef en fazla %${Math.round(target * 100)}. Anlatıcının özetlediği olayları karakterlerin konuşmalarına, tartışmalarına, emirlerine ve iç seslerine dönüştür; anlatıcı konuşmalarını en fazla 2 cümleye indir, aralarına en az 3–4 konuşmalık karakter diyaloğu koy. Bilgileri, soğuk açılışı ve kapanış kancasını koru.`), max_turns: 6, timeout_min: 30 }], process.env.CLAUDE_MODEL || undefined, { timeoutMin: 45 });
          if (r2 && !r2.error) { if (r2.usage) logClaude(null, [r2.usage], 'podcast').catch(() => {}); const s2 = P.normalize(parseJSON(r2.text), cast); if (share(s2) < sh) { s2.verified = verified; s2.sources = s2.sources.length ? s2.sources : script.sources; script = s2; } }
        } catch (e) { console.error('Podcast anlatıcı payı düzeltmesi:', e.message); }
      }
    }
    script.narr_share = narrIdx.length ? +share(script).toFixed(2) : null;
    await set(id, { script, title: script.title || p.title, stage: 'review' });
  }

  /* ---------- Claude: telaffuz kontrolü (yabancı adlar, kısaltmalar) ---------- */
  async function lexStage(id) {
    const p = await one(id);
    await progress(id, 'Claude telaffuzu kontrol ediyor: yabancı adlar, kısaltmalar (GitHub Actions, 1–3 dk)…');
    const [res] = await ctxFor(null, 'podcast').viaActions([{ system: P.LEX_SYSTEM, user: P.lexPrompt(p.script) }], process.env.CLAUDE_MODEL || undefined, { timeoutMin: 30 });
    if (!res || res.error) throw new Error('Claude telaffuz: ' + ((res && res.error) || 'yanıt yok'));
    if (res.usage) logClaude(null, [res.usage], 'podcast').catch(() => {});
    const j = parseJSON(res.text);
    const cur = await one(id);
    const merged = new Map((cur.script.lexicon || []).map(e => [e.w, e]));
    for (const e of (j.lexicon || [])) if (e && e.w && e.say && String(e.w).trim() !== String(e.say).trim()) merged.set(String(e.w).trim().slice(0, 60), { w: String(e.w).trim().slice(0, 60), say: String(e.say).trim().slice(0, 80) });
    await set(id, { script: { ...cur.script, lexicon: [...merged.values()].slice(0, 200), lex_words: P.riskyWords(cur.script) } });
  }
  // Seslendirmeden önce: metinde sözlüğün görmediği yeni riskli kelime varsa telaffuz kontrolü
  async function lexIfNeeded(id) {
    const p = await one(id); if (p.opts && p.opts.lang && p.opts.lang !== 'tr') return;   // telaffuz sözlüğü Türkçe seslendirme içindir
    const seen = new Set(p.script.lex_words || []);
    const fresh = P.riskyWords(p.script).filter(w => !seen.has(w) && !(p.script.lexicon || []).some(e => e.w === w));
    if (!fresh.length) return;
    try { await lexStage(id); } catch (e) { console.error('Podcast telaffuz kontrolü atlandı:', e.message); }
  }

  /* ---------- ElevenLabs: satır satır seslendirme ---------- */
  const prepLine = (t, lex, model, lang) => AL.prep(t, lex, /v3|v4/.test(model), lang);
  const speakText = (t, lex, model, lang) => prepLine(t, lex, model, lang).spoken;
  const alOf = j => { const a = j && (j.alignment || j.normalized_alignment); return a && a.characters ? a : null; };
  // Hizalamadan satır zamanları (parçanın kendi saatinde); hizalama yoksa ses süresine orantılı
  function linesTiming(preps, al, sec, segs) {
    let res = al ? AL.alignLines(preps, al.characters, al.character_start_times_seconds, al.character_end_times_seconds) : preps.map(pp => ({ words: pp.map.filter(m => m.len > 0 && !/^\[|\]$/.test(m.word)).map(m => [m.word, NaN, NaN]), ok: 0 }));
    res = res.map((r, j) => {
      if (r.ok >= 0.5) return r;
      const sg = (segs || []).filter(x => x.dialogue_input_index === j);
      const nan = r.words.map(w => [w[0], NaN, NaN]);
      if (sg.length) return { words: nan, t0: Math.min(...sg.map(x => x.start_time_seconds)), t1: Math.max(...sg.map(x => x.end_time_seconds)) };
      if (preps.length === 1) return { words: nan, t0: 0, t1: sec };
      return r;
    });
    // hâlâ zamansız satırlar: komşu satırların arasına yerleştirilir
    return AL.place(res, sec, 0);
  }
  const VSC = new Map();   // sesin ElevenLabs'te kayıtlı ayarları (kısmi voice_settings varsayılanlara dönmesin diye)
  async function savedVS(voiceId) {
    const c = VSC.get(voiceId); if (c && c.at > Date.now() - 600e3) return c.v;
    const r = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}/settings`, { headers: { 'xi-api-key': elKey() } });
    const v = r.ok ? await r.json().catch(() => ({})) : {}; VSC.set(voiceId, { v, at: Date.now() }); return v;
  }
  async function tts(text, voiceId, s, speed, prev, next) {
    const v3 = /v3/.test(s.model);
    // Varsayılan: sesin ElevenLabs'te kayıtlı kendi ayarları kullanılır (voice_settings gönderilmez) — sitedeki sesle aynı çıksın
    const own = s.vs_source !== 'panel';
    const vs = own ? (speed && Math.abs(speed - 1) > 0.01 && !v3 ? { voice_settings: { ...(await savedVS(voiceId)), speed } } : {}) : { voice_settings: { stability: v3 ? (s.stability < 0.25 ? 0 : s.stability < 0.75 ? 0.5 : 1) : s.stability, similarity_boost: s.similarity, style: s.style, use_speaker_boost: true, ...(v3 ? {} : { speed }) } };
    const body = { text, model_id: s.model, ...(s.seed > 0 ? { seed: s.seed } : {}), ...vs, ...(!v3 && prev ? { previous_text: prev.slice(-1000) } : {}), ...(!v3 && next ? { next_text: next.slice(0, 1000) } : {}) };
    for (let k = 0; ; k++) {
      const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': elKey(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.ok) { const j = await r.json(); const buf = Buffer.from(j.audio_base64, 'base64'); buf.al = alOf(j); return buf; }
      const j = await r.json().catch(() => ({})); const d = j.detail || j; const msg = typeof d === 'string' ? d : (d.message || JSON.stringify(d));
      if ((r.status === 429 || r.status >= 500) && k < 3) { await sleep(4000 * (k + 1)); continue; }
      if (/quota|credit/i.test(msg)) throw new Error('ElevenLabs kredisi yetmiyor. ' + msg.slice(0, 200));
      if (r.status === 404 || /voice.*not.*found|voice_not_found/i.test(msg)) throw new Error('ElevenLabs bu ses kimliğini bulamadı (' + voiceId + '). Ayarlar\'dan sunucunun sesini yeniden seçin.');
      throw new Error('ElevenLabs: ' + msg.slice(0, 300));
    }
  }
  const sigOf = (s, h, text) => crypto.createHash('sha1').update([s.model, h.voice_id, h.speed, s.vs_source || 'elevenlabs', s.seed || 0, s.stability, s.similarity, s.style, text].join('|')).digest('hex').slice(0, 16);
  async function fetchBuf(p) { const r = await fetch(await storage.signedUrl(p, 900)); if (!r.ok) throw new Error('Kayıtlı ses okunamadı: HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); }

  /* ---------- Diyalog motoru: /v1/text-to-dialogue (Eleven v3), ~1800 karakterlik parçalar ---------- */
  async function dialogueCall(inputs, s, ctx) {
    const base = { inputs, model_id: /v3|v4/.test(s.model) ? s.model : 'eleven_v3', ...(s.seed > 0 ? { seed: s.seed } : {}), ...(s.vs_source === 'panel' ? { settings: { stability: s.stability < 0.25 ? 0 : s.stability < 0.75 ? 0.5 : 1 } } : {}) };
    const tries = [{ ...base, ...(ctx.prevText ? { previous_text: ctx.prevText.slice(-100) } : {}), ...(ctx.nextText ? { future_text: ctx.nextText.slice(0, 100) } : {}), ...(ctx.prevIds && ctx.prevIds.length ? { previous_request_ids: ctx.prevIds.slice(-3) } : {}) }, base];
    let lastErr;
    for (const body of tries) {
      for (let k = 0; k < 4; k++) {
        const r = await fetch('https://api.elevenlabs.io/v1/text-to-dialogue/with-timestamps?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': elKey(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (r.ok) { const j = await r.json(); return { buf: Buffer.from(j.audio_base64, 'base64'), al: alOf(j), segs: j.voice_segments || [], rid: r.headers.get('request-id') || r.headers.get('x-request-id') || null }; }
        const j = await r.json().catch(() => ({})); const d = j.detail || j; const msg = typeof d === 'string' ? d : (d.message || JSON.stringify(d));
        if ((r.status === 429 || r.status >= 500) && k < 3) { await sleep(5000 * (k + 1)); continue; }
        if (/quota|credit/i.test(msg)) throw new Error('ElevenLabs kredisi yetmiyor. ' + msg.slice(0, 200));
        lastErr = new Error('ElevenLabs diyalog: ' + msg.slice(0, 300)); break;   // bağlam alanları desteklenmiyorsa sade istekle tekrar
      }
      if (body === base) break;
    }
    throw lastErr || new Error('ElevenLabs diyalog yanıt vermedi');
  }
  async function dialogueStage(id, forceLines = []) {
    const p = await one(id); const s = await getSettings();
    const lines = p.script.lines; const lex = p.script.lexicon || [];
    const model = /v3|v4/.test(s.model) ? s.model : 'eleven_v3';
    const preps = lines.map(l => prepLine(l.t, lex, model, p.opts && p.opts.lang)); const texts = preps.map(x => x.spoken);
    const groups = chunkLines(texts);
    const prev = (p.audio && p.audio.engine === 'diyalog' && p.audio.chunks) || [];
    const bySig = new Map(prev.map(c => [c.sig, c]));
    const sigC = g => crypto.createHash('sha1').update([model, s.seed, s.stability, s.vs_source || 'elevenlabs', ...g.map(i => s.hosts[lines[i].h].voice_id + '|' + texts[i])].join('\n')).digest('hex').slice(0, 16);
    const chunks = groups.map(g => { const sig = sigC(g); const c = bySig.get(sig); return c && c.lt && !g.some(i => forceLines.includes(i)) ? c : { sig, lines: g, path: null }; });
    const todo = chunks.filter(c => !c.path);
    const chars = todo.reduce((a, c) => a + c.lines.reduce((b, i) => b + texts[i].length, 0), 0);
    let done = 0; const bufs = new Map(); const ids = [];
    await progress(id, `Diyalog seslendiriliyor 0/${todo.length} parça (${chars.toLocaleString('tr')} karakter)…`);
    for (let k = 0; k < chunks.length; k++) {
      const c = chunks[k];
      if (c.path) { if (c.rid) ids.push(c.rid); continue; }
      const inputs = c.lines.map(i => ({ text: texts[i], voice_id: s.hosts[lines[i].h].voice_id }));
      const prevText = k > 0 ? texts[chunks[k - 1].lines[chunks[k - 1].lines.length - 1]] : '';
      const nextText = k < chunks.length - 1 ? texts[chunks[k + 1].lines[0]] : '';
      const r = await dialogueCall(inputs, s, { prevText, nextText, prevIds: ids });
      c.path = await storage.upload(fp(id, 'parca', `${stamp()}-${k + 1}.mp3`), r.buf, 'audio/mpeg');
      c.sec = mp3Sec(r.buf); c.rid = r.rid; bufs.set(k, r.buf); if (r.rid) ids.push(r.rid);
      c.lt = linesTiming(c.lines.map(i => preps[i]), r.al, c.sec, r.segs);
      const cur = await one(id); await set(id, { audio: { ...(cur.audio || {}), engine: 'diyalog', chunks } });
      await progress(id, `Diyalog seslendiriliyor ${++done}/${todo.length} parça…`);
    }
    await progress(id, 'Parçalar birleştiriliyor ve ses seviyesi eşitleniyor…');
    const all = []; for (let k = 0; k < chunks.length; k++) all.push(bufs.get(k) || await fetchBuf(chunks[k].path));
    let out, mixed = false, offs;
    if (hasFF()) {
      try {
        const pcms = []; for (const b of all) pcms.push(trimPCM(await decodePCM(b)));
        const starts = []; let t = 0; pcms.forEach((x, i) => { if (i) t += s.gap; starts.push(t); t += x.length / SR; });
        out = await mixEncode(pcms, starts, t); mixed = true;
        offs = starts.map((st, k) => st - (pcms[k].off || 0) / SR);
      } catch (e) { console.error('Podcast diyalog birleştirme (ffmpeg):', e.message); }
    }
    if (!out) { out = stitch(all, s.gap); let t = 0; offs = all.map((b, k) => { if (k) t += s.gap; const o = t; t += mp3Sec(b); return o; }); }
    const tlines = new Array(lines.length);
    chunks.forEach((c, k) => c.lines.forEach((li, j) => { const x = c.lt[j]; tlines[li] = { h: lines[li].h, t0: +(x.t0 + offs[k]).toFixed(3), t1: +(x.t1 + offs[k]).toFixed(3), w: x.w.map(w => [w[0], +(w[1] + offs[k]).toFixed(3), +(w[2] + offs[k]).toFixed(3)]) }; }));
    const slug = String(p.script.title || p.title || 'podcast').toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'podcast';
    const final = await storage.upload(fp(id, `${slug}-${stamp()}.mp3`), out.buf, 'audio/mpeg');
    const used = new Set(chunks.map(c => c.path));
    const stale = [...prev.filter(c => c.path && !used.has(c.path)).map(c => c.path), ...((p.audio && p.audio.clips) || []).filter(Boolean).map(c => c.path), ...(p.audio && p.audio.path ? [p.audio.path] : [])];
    if (stale.length) storage.remove(stale).catch(() => {});
    await set(id, { audio: { engine: 'diyalog', chunks, clips: [], path: final, sec: out.sec, bytes: out.buf.length, model, made_at: now(), new_chars: chars, mixed, timeline: tlines }, stage: 'done' });
  }

  // SKEÇ temposu: satırlar arasındaki uzun sessizlikleri (ElevenLabs diyaloğunda 1–2 sn olabiliyor) kısaltır.
  // Gerçek sessizlik PCM'den bulunur (20 ms pencere), her boşluk en fazla GAP sn'ye iner; satır ve kelime zamanları kaydırılır.
  async function tighten(id) {
    const p = await one(id); if (!p.opts || p.opts.format !== 'skec' || !hasFF()) return;
    const a = p.audio, tl = a && a.timeline; if (!a || !a.path || !tl || !tl.length || a.tight) return;
    await progress(id, 'Skeç temposu: satır arası boşluklar kısaltılıyor…');
    const pcm = await decodePCM(await fetchBuf(a.path)); const W = Math.round(0.02 * SR), nW = Math.floor(pcm.length / W);
    const quiet = new Uint8Array(nW); for (let w = 0; w < nW; w++) { let e = 0; for (let k = w * W; k < (w + 1) * W; k++) e += pcm[k] * pcm[k]; quiet[w] = Math.sqrt(e / W) < 420 ? 1 : 0; }
    const cuts = [];   // [başlangıç sn, bitiş sn) silinecek
    const longestQuiet = (t0, t1) => { let best = null, run = -1; const w0 = Math.max(0, Math.floor(t0 / 0.02)), w1 = Math.min(nW, Math.ceil(t1 / 0.02));
      for (let w = w0; w <= w1; w++) { if (w < w1 && quiet[w]) { if (run < 0) run = w; } else if (run >= 0) { if (!best || w - run > best[1] - best[0]) best = [run, w]; run = -1; } }
      return best ? [best[0] * 0.02, best[1] * 0.02] : null; };
    const shrink = (q, keepA, keepB) => { if (q && q[1] - q[0] > keepA + keepB + 0.06) cuts.push([q[0] + keepA, q[1] - keepB]); };
    shrink(longestQuiet(0, Math.max(0.05, tl[0].t0 + 0.05)), 0, 0.12);   // baştaki sessizlik
    for (let i = 0; i + 1 < tl.length; i++) {
      const L = tl[i + 1], G = ((p.script.lines[i + 1] || {}).p === 'd') ? 0.55 : 0.26;
      shrink(longestQuiet(tl[i].t1 - 0.08, L.t0 + 0.08), G * 0.45, G * 0.55);
    }
    shrink(longestQuiet(tl[tl.length - 1].t1 - 0.05, pcm.length / SR), 0.45, 0);   // sondaki sessizlik
    const removed = cuts.reduce((x, c) => x + c[1] - c[0], 0); if (removed < 0.4) { await set(id, { audio: { ...a, tight: true } }); return; }
    cuts.sort((x, y) => x[0] - y[0]);
    const map = t => { let d = 0; for (const [c0, c1] of cuts) { if (t >= c1) d += c1 - c0; else if (t > c0) d += t - c0; } return +(t - d).toFixed(3); };
    const pieces = [], starts = []; let pos = 0, out = 0;
    for (const [c0, c1] of [...cuts, [pcm.length / SR, pcm.length / SR]]) { const s0 = Math.round(pos * SR), s1 = Math.round(c0 * SR); if (s1 > s0) { pieces.push(pcm.subarray(s0, s1)); starts.push(out); out += (s1 - s0) / SR; } pos = c1; }
    const enc = await mixEncode(pieces, starts, out);
    const path = await storage.upload(fp(id, `skec-${stamp()}.mp3`), enc.buf, 'audio/mpeg');
    const timeline = tl.map(x => ({ ...x, t0: map(x.t0), t1: map(x.t1), w: (x.w || []).map(w => [w[0], map(w[1]), map(w[2])]) }));
    await set(id, { audio: { ...a, path, sec: enc.sec, bytes: enc.buf.length, timeline, tight: true, removed: +removed.toFixed(2) } });
    storage.remove([a.path]).catch(() => {});
  }

  async function voiceStage(id, force = []) {
    const p = await one(id); const s = await getSettings();
    for (const i of [...new Set(p.script.lines.map(l => l.h))]) { const h = s.hosts[i]; if (!h) throw new Error(`Senaryoda ${i + 1}. konuşmacı var ama Ayarlar'da tanımlı değil.`); if (!h.voice_id) throw new Error(`${i + 1}. konuşmacının (${h.name}) ElevenLabs sesi seçilmemiş: Ayarlar'dan seçin.`); }
    if (p.opts.lex !== false) { await lexIfNeeded(id); }
    // Diyalog yöntemi yalnızca Eleven v3/v4 ile çalışır; Multilingual v2 / Turbo / Flash seçiliyse satır satır üretilir
    if ((s.engine || 'diyalog') === 'diyalog' && /v3|v4/.test(s.model)) { await dialogueStage(id, force); return tighten(id).catch(e => console.error('Skeç sıkılaştırma:', e.message)); }
    Object.assign(p, await one(id));   // telaffuz kontrolü sözlüğü güncellemiş olabilir
    const lines = p.script.lines; const lex = p.script.lexicon || [];
    const preps = lines.map(l => prepLine(l.t, lex, s.model, p.opts && p.opts.lang)); const texts = preps.map(x => x.spoken);
    const prevClips = (p.audio && p.audio.clips) || [];
    const bySig = new Map(prevClips.filter(Boolean).map(c => [c.sig, c]));
    const clips = lines.map((l, i) => { const sig = sigOf(s, s.hosts[l.h], texts[i]); const c = bySig.get(sig); return c && !force.includes(i) ? c : null; });
    const todo = clips.map((c, i) => c ? -1 : i).filter(i => i >= 0);
    const bufs = new Map(); let done = 0;
    const chars = todo.reduce((a, i) => a + texts[i].length, 0);
    await progress(id, `Seslendiriliyor 0/${todo.length} satır (${chars.toLocaleString('tr')} karakter)…`);
    const queue = [...todo]; const errs = [];
    await Promise.all([0, 1].map(async () => {
      while (queue.length && !errs.length) {
        const i = queue.shift(); const h = s.hosts[lines[i].h];
        try {
          const buf = await tts(texts[i], h.voice_id, s, h.speed, texts[i - 1], texts[i + 1]);
          const path_ = await storage.upload(fp(id, 'satir', `${stamp()}-${i + 1}.mp3`), buf, 'audio/mpeg');
          const sec = mp3Sec(buf);
          clips[i] = { path: path_, sig: sigOf(s, h, texts[i]), sec, h: lines[i].h, lt: linesTiming([preps[i]], buf.al, sec)[0] }; bufs.set(i, buf);
          const cur = await one(id); await set(id, { audio: { ...(cur.audio || {}), clips } });
        } catch (e) { errs.push(`Satır ${i + 1}: ${e.message}`); }
        await progress(id, `Seslendiriliyor ${++done}/${todo.length} satır…`);
      }
    }));
    if (errs.length) throw new Error(errs[0]);
    await progress(id, 'Satırlar birleştiriliyor…');
    const all = [];
    for (let i = 0; i < clips.length; i++) all.push(bufs.get(i) || await fetchBuf(clips[i].path));
    let out, mixed = false, offs;
    if (hasFF()) {
      try {
        await progress(id, 'Konuşmalar karıştırılıyor (doğal geçişler, kısa örtüşmeler, ses seviyesi)…');
        const pcms = []; for (const b of all) pcms.push(levelPCM(trimPCM(await decodePCM(b))));
        const tl = timeline(lines, pcms.map(x => x.length / SR), s.gap, true);
        out = await mixEncode(pcms, tl.starts, tl.total); mixed = true;
        offs = tl.starts.map((st, i) => st - (pcms[i].off || 0) / SR);
      } catch (e) { console.error('Podcast karışım (ffmpeg) başarısız, düz birleştirmeye geçiliyor:', e.message); }
    }
    if (!out) {   // ffmpeg yok: sırayla eklenir, örtüşmeler çok kısa boşluğa dönüşür
      const gaps = lines.map((l, i) => i === 0 ? 0 : l.p === 'h' ? Math.min(s.gap, 0.15) : l.p === 'd' ? s.gap + 0.7 : l.p === 'o' ? 0.05 : s.gap);
      out = stitch(all, gaps); let t = 0; offs = all.map((b, k) => { t += k ? gaps[k] : 0; const o = t; t += mp3Sec(b); return o; });
    }
    const tlines = lines.map((l, i) => { const c = clips[i]; const x = c.lt || linesTiming([preps[i]], null, c.sec)[0]; return { h: l.h, t0: +(x.t0 + offs[i]).toFixed(3), t1: +(x.t1 + offs[i]).toFixed(3), w: x.w.map(w => [w[0], +(w[1] + offs[i]).toFixed(3), +(w[2] + offs[i]).toFixed(3)]) }; });
    const slug = String(p.script.title || p.title || 'podcast').toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'podcast';
    const old = p.audio && p.audio.path;
    const final = await storage.upload(fp(id, `${slug}-${stamp()}.mp3`), out.buf, 'audio/mpeg');
    const used = new Set(clips.map(c => c.path));
    const stale = [...prevClips.filter(c => c && !used.has(c.path)).map(c => c.path), ...(old ? [old] : [])];
    if (stale.length) storage.remove(stale).catch(() => {});
    if (p.audio && p.audio.chunks) storage.remove(p.audio.chunks.map(c => c.path).filter(Boolean)).catch(() => {});
    await set(id, { audio: { engine: 'satir', clips, path: final, sec: out.sec, bytes: out.buf.length, model: s.model, made_at: now(), new_chars: chars, mixed, timeline: tlines }, stage: 'done' });
    await tighten(id).catch(e => console.error('Skeç sıkılaştırma:', e.message));
  }

  /* ---------- Video: ara görsel planı (Claude) → görseller (fal.ai) → GitHub Actions render (podcast.yml) ---------- */
  const vfp = (id, ...a) => ['videos', 'podcast', id, ...a].join('/');   // videos/ öneki: R2 açıksa oraya gider
  async function runRender(id, manifest, label, wf = 'podcast.yml', kind = 'podcast_video') {
    const token = crypto.randomBytes(24).toString('hex');
    const task = await db.insert('gen_tasks', { project_id: null, kind, items: [manifest], token, meta: { podcast_id: id } });
    try { await dispatch(wf, { task_id: task.id, token }); }
    catch (e) { await db.update('gen_tasks', `id=eq.${task.id}`, { status: 'failed', error: e.message.slice(0, 500), consumed: true }).catch(() => {}); throw e; }
    await progress(id, `${label}: GitHub Actions'ta sıraya alındı…`);
    const t0 = Date.now();
    while (Date.now() - t0 < 90 * 60 * 1000) {
      await sleep(6000);
      const t = await db.one('gen_tasks', `id=eq.${task.id}&select=status,results,error,progress`);
      if (t.status === 'running') await progress(id, `${label}…` + (t.progress && t.progress.total ? ` %${Math.round(100 * t.progress.done / t.progress.total)}` : ' (kurulum)'));
      if (t.status === 'done') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); return (t.results && t.results[0]) || {}; }
      if (t.status === 'failed') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); throw new Error(label + ' başarısız: ' + (t.error || '')); }
      if (t.status === 'queued' && Date.now() - t0 > 12 * 60 * 1000) throw new Error('Render 12 dakikada başlamadı (GitHub Actions kuyruğu). "Tekrar dene"ye basın.');
    }
    throw new Error(label + ' 90 dakikada bitmedi');
  }
  // Claude'un grafik tarifini doğrular (türler: list, stat, bars, compare, steps, quote)
  function cleanGraphic(g) {
    if (!g || typeof g !== 'object') return null;
    const T = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
    const it = (a, n, m = 5) => (Array.isArray(a) ? a : []).map(x => typeof x === 'string' ? { text: T(x, n), key: '' } : { text: T(x.text, n), key: T(x.key, 40) }).filter(x => x.text).slice(0, m);
    const num = v => { const t = String(v == null ? '' : v).replace(/[^\d.,-]/g, ''); const f = /,\d{1,2}$/.test(t) ? +t.replace(/\./g, '').replace(',', '.') : +t.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.'); return Number.isFinite(f) ? f : null; };
    switch (g.type) {
      case 'list': case 'steps': { const items = it(g.items, 40); return items.length >= 2 ? { type: g.type, items } : null; }
      case 'stat': return g.value ? { type: 'stat', value: T(g.value, 16), num: num(g.value), unit: T(g.unit, 16), label: T(g.label, 60), key: T(g.key, 40) } : null;
      case 'bars': { const items = (Array.isArray(g.items) ? g.items : []).map(x => ({ label: T(x.label, 24), value: num(x.value), key: T(x.key, 40) })).filter(x => x.label && x.value != null && x.value >= 0).slice(0, 6); return items.length >= 2 ? { type: 'bars', unit: T(g.unit, 16), items } : null; }
      case 'compare': { const side = x => x && { title: T(x.title, 28), items: it(x.items, 34, 4) }; const l = side(g.left), r = side(g.right); return l && r && (l.items.length || r.items.length) ? { type: 'compare', left: l, right: r } : null; }
      case 'quote': return g.text ? { type: 'quote', text: T(g.text, 110), key: T(g.key, 40) } : null;
      default: return null;
    }
  }
  // Grafik maddelerinin ekrana geliş zamanı: "key" kelimesinin bölüm içinde söylendiği an; bulunamazsa eşit aralık
  function timeGraphic(g, segFrom, segTo, t0, t1, tl) {
    if (!g) return null;
    const nz = w => String(w || '').toLocaleLowerCase('tr').replace(/[^\p{L}\d]/gu, '');
    let last = t0 + 0.4;
    const find = key => {
      const k = nz(key); if (!k) return null;
      for (let i = segFrom; i <= segTo && i < tl.length; i++) for (const w of tl[i].w) if (w[1] >= t0 - 0.05 && nz(w[0]).startsWith(k)) return w[1];
      return null;
    };
    const items = g.type === 'compare' ? [...g.left.items, ...g.right.items] : g.items || [g];
    const n = items.length; let k = 0;
    const stamp_ = x => { const f = find(x.key); const even = t0 + 0.5 + (Math.max(1, t1 - t0 - 1.5)) * k / Math.max(1, n); k++; x.t = +(f != null ? Math.max(f, last) : Math.max(even, last)).toFixed(2); last = x.t + 0.25; };
    const out = JSON.parse(JSON.stringify(g));
    if (out.type === 'compare') { out.left.items.forEach(stamp_); out.right.items.forEach(stamp_); out.left.t = out.left.items[0] ? out.left.items[0].t - 0.3 : t0 + 0.4; out.right.t = out.right.items[0] ? out.right.items[0].t - 0.3 : t0 + 1; }
    else if (out.items) out.items.forEach(stamp_);
    else stamp_(out);
    return out;
  }
  // SVG güvenlik/sağlık süzgeci: yalnızca çizim öğeleri
  function cleanSvg(t) {
    let x = String(t || '').trim(); const a = x.indexOf('<svg'), b = x.lastIndexOf('</svg>');
    if (a < 0 || b < 0) return null; x = x.slice(a, b + 6);
    if (x.length > 40000) return null;
    x = x.replace(/<(script|foreignObject|image|text|a|iframe|style)[\s\S]*?<\/\1>/gi, '').replace(/<(script|foreignObject|image|text|a|iframe)[^>]*\/>/gi, '')
      .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
    if (!/viewBox/i.test(x)) x = x.replace('<svg', '<svg viewBox="0 0 1200 1200"');
    if (!/xmlns=/.test(x)) x = x.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    return x;
  }
  // Ücretsiz mod: sahne görsellerini Claude SVG olarak çizer (6 sahnelik gruplar, GitHub Actions'ta paralel)
  async function svgScenes(id, segs, theme, onSave, retry) {
    const todo = segs.map((x, k) => (!x.svg && (x.prompt || x.title)) ? k : -1).filter(k => k >= 0);
    if (!todo.length) return;
    const groups = []; for (let i = 0; i < todo.length; i += 4) groups.push(todo.slice(i, i + 4));
    await progress(id, `Claude sahneleri vektör olarak çiziyor (ücretsiz, ${todo.length} sahne, 3–8 dk)…`);
    const items = groups.map(g => ({ system: P.SVG_SYSTEM(theme), user: P.svgPrompt(g.map(k => ({ i: k, title: segs[k].title, prompt: segs[k].prompt, edit: segs[k].edit }))), max_turns: 4, timeout_min: 25 }));
    const res = await ctxFor(null, 'podcast').viaActions(items, process.env.CLAUDE_MODEL || undefined, { timeoutMin: 50 });
    (res || []).forEach((r, gi) => {
      if (!r || r.error) { console.error('Podcast SVG grubu', gi, r && r.error); return; }
      if (r.usage) logClaude(null, [r.usage], 'podcast').catch(() => {});
      let j; try { j = parseJSON(r.text); } catch (e) { console.error('Podcast SVG JSON', gi, e.message); return; }
      for (const x of j.svgs || []) { const k = +x.i; if (groups[gi].includes(k)) { const sv = cleanSvg(x.svg); if (sv) segs[k].svg = sv; } }
    });
    // eksik kalan sahneler: ikişerli küçük gruplarla bir kez daha
    const miss = todo.filter(k => !segs[k].svg);
    if (miss.length && !retry) {
      console.log('Podcast SVG: eksik sahneler yeniden çiziliyor', miss.length);
      await progress(id, `Eksik ${miss.length} sahne yeniden çiziliyor…`);
      const g2 = []; for (let i = 0; i < miss.length; i += 2) g2.push(miss.slice(i, i + 2));
      const r2 = await ctxFor(null, 'podcast').viaActions(g2.map(g => ({ system: P.SVG_SYSTEM(theme), user: P.svgPrompt(g.map(k => ({ i: k, title: segs[k].title, prompt: segs[k].prompt, edit: segs[k].edit }))), max_turns: 4, timeout_min: 20 })), process.env.CLAUDE_MODEL || undefined, { timeoutMin: 40 }).catch(e => { console.error('Podcast SVG tekrar:', e.message); return []; });
      (r2 || []).forEach((r, gi) => { if (!r || r.error) return; let j; try { j = parseJSON(r.text); } catch { return; } for (const x of j.svgs || []) { const k = +x.i; if (g2[gi].includes(k)) { const sv = cleanSvg(x.svg); if (sv) segs[k].svg = sv; } } });
    }
    await onSave();
  }
  async function visualPlan(id, theme) {
    const p = await one(id); const full = theme !== 'studyo';
    await progress(id, full ? `Claude sahneleri planlıyor: ${P.THEMES[theme].name} (GitHub Actions, 2–4 dk)…` : 'Claude ara görselleri planlıyor (GitHub Actions, 1–3 dk)…');
    const [res] = await ctxFor(null, 'podcast').viaActions([{ system: full ? P.VIS_FULL_SYSTEM(theme) : P.VIS_SYSTEM, user: P.visPrompt(p.script, p.audio.timeline, p.opts && p.opts.format) }], process.env.CLAUDE_MODEL || undefined, { timeoutMin: 30 });
    if (!res || res.error) throw new Error('Claude görsel planı: ' + ((res && res.error) || 'yanıt yok'));
    if (res.usage) logClaude(null, [res.usage], 'podcast').catch(() => {});
    const j = parseJSON(res.text); const n = p.script.lines.length;
    let segs = (j.segments || []).map(x => ({ from: Math.max(0, Math.min(n - 1, Math.round(+x.from || 0))), title: String(x.title || '').slice(0, 60), prompt: String(x.prompt || '').slice(0, 900), edit: full && x.edit ? String(x.edit).slice(0, 600) : null, badge: full && x.badge && (x.badge.text || x.badge.value) ? { top: String(x.badge.top || '').slice(0, 24), text: String(x.badge.text || '').slice(0, 30), value: String(x.badge.value || '').slice(0, 16) } : null, graphic: cleanGraphic(x.graphic) })).filter(x => x.prompt || x.title);
    segs.sort((a, b) => a.from - b.from); segs = segs.filter((x, i) => i === 0 || x.from > segs[i - 1].from).slice(0, full ? 45 : 14);
    if (!segs.length) segs = [{ from: 0, title: p.script.title || '', prompt: '' }];
    segs[0].from = 0; segs[0].edit = null;
    const hook = Array.isArray(j.hook) ? j.hook.map(x => String(x).toLocaleUpperCase('tr').slice(0, 26)).filter(Boolean).slice(0, 2) : [];
    return { segs, hook };
  }
  async function videoStage(id) {
    let p = await one(id);
    const tl = p.audio && p.audio.timeline;
    if (!tl || tl.length !== p.script.lines.length) throw new Error('Bu bölümün konuşma zamanları kayıtlı değil (eski seslendirme ya da senaryo değişti). Önce "Yeniden seslendir"e basın, sonra videoyu oluşturun.');
    const s = await getSettings(); const vo = (p.opts && p.opts.video) || {};
    if (vo.theme === 'kukla') return kuklaStage(id);
    const theme = P.THEMES[vo.theme] ? vo.theme : 'studyo'; const full = theme !== 'studyo';
    const formats = (vo.formats && vo.formats.length ? vo.formats : ['yatay', 'dikey']).filter(f => ['yatay', 'dikey'].includes(f));
    const sig = crypto.createHash('sha1').update(JSON.stringify([theme, p.script.lines.map(l => l.t)])).digest('hex').slice(0, 12);
    let segs = p.video && p.video.sig === sig && p.video.pv === 3 && p.video.segments ? p.video.segments : null;   // pv 3: tarzlı plan
    let hook = (p.video && p.video.hook) || [];
    if (!segs) { const r = await visualPlan(id, theme); segs = r.segs; hook = r.hook; await set(id, { video: { ...(p.video || {}), sig, pv: 3, theme, hook, segments: segs } }); }
    // görseller: stüdyoda 16:9 panel; tam ekranda tek format o formatta, iki format birlikteyse kare (iki yöne de kırpılır)
    const ifmt = full ? (formats.length > 1 ? 'kare' : formats[0]) : 'yatay';
    const look = full ? P.THEMES[theme].style : 'realistic editorial documentary photograph, natural light, shallow depth of field, cinematic color grade';
    let usd = (p.video && p.video.sig === sig && p.video.usd) || 0;
    const mode = vo.mode === 'ucretli' && images.enabled() ? 'ucretli' : 'ucretsiz';
    if (mode === 'ucretsiz' && vo.images !== false) {
      await svgScenes(id, segs, theme, async () => { const cur = await one(id); await set(id, { video: { ...(cur.video || {}), sig, pv: 3, theme, hook, segments: segs, usd: +usd.toFixed(3) } }); });
    }
    if (mode === 'ucretli' && vo.images !== false) {
      const todo = segs.map((x, k) => ((!x.img || x.imgfmt !== ifmt) && x.prompt) ? k : -1).filter(k => k >= 0);
      let done = 0; const bufs = new Map();
      for (const k of todo) {
        await progress(id, `Sahne görselleri çiziliyor (fal.ai) ${done}/${todo.length}…`);
        try {
          let buf = null; const x = segs[k];
          if (x.edit && k > 0 && segs[k - 1].img) {
            try {
              const prev = bufs.get(k - 1) || await fetchBuf(segs[k - 1].img);
              const r = await images.editImage(prev, `${x.edit}. ${look}`, ifmt, 2000 + k); buf = r.buf; usd += r.usd;
            } catch (e) { console.error('Podcast görsel düzenleme', k, e.message); }
          }
          if (!buf) { const r = await images.sceneImages({ img: x.prompt }, look, ifmt, 1000 + k); buf = r.main.buf; usd += r.usd || 0; }
          bufs.set(k, buf);
          x.img = await storage.upload(['podcast', id, 'gorsel', `${stamp()}-${k + 1}.jpg`].join('/'), buf, 'image/jpeg'); x.imgfmt = ifmt; x.img_error = null;
        } catch (e) { console.error('Podcast görsel', k, e.message); segs[k].img_error = e.message.slice(0, 200); }
        done++;
        const cur = await one(id); await set(id, { video: { ...(cur.video || {}), sig, pv: 3, theme, hook, segments: segs, usd: +usd.toFixed(3) } });
      }
    }
    p = await one(id);
    const uploads = {};
    for (const f of formats) uploads[f] = { video: await storage.uploadTarget(vfp(id, `podcast-${f}-${stamp()}.mp4`)), cover: await storage.uploadTarget(vfp(id, `kapak-${f}-${stamp()}.jpg`)) };
    const used = [...new Set([...castOf(p, s), ...tl.map(x => x.h)])].filter(i => s.hosts[i]).sort((a, b) => a - b);
    const loc = new Map(used.map((g, k) => [g, k]));
    const manifest = {
      title: p.script.title || p.title, show: p.opts.show || s.show || '', episode: p.opts.episode || '', sec: p.audio.sec, theme, hook,
      audio_url: await storage.signedUrl(p.audio.path, 4 * 3600), timeline: tl.map(x => ({ ...x, h: loc.has(x.h) ? loc.get(x.h) : 0 })), formats, uploads,
      hosts: await Promise.all(used.map(async i => { const h = s.hosts[i]; return { name: h.name, color: h.color, photo_url: h.photo ? await storage.signedUrl(h.photo, 4 * 3600) : null }; })),
      segments: await Promise.all(segs.map(async (x, k) => {
        const t0 = x.from === 0 ? 0 : Math.max(0, tl[x.from].t0 - 0.3), nx = segs[k + 1], to = nx ? nx.from - 1 : tl.length - 1, t1 = nx ? Math.max(t0 + 1, tl[nx.from].t0 - 0.3) : p.audio.sec;
        const useImg = vo.images !== false && mode === 'ucretli' && x.img, useSvg = vo.images !== false && mode === 'ucretsiz' && x.svg;
        return { t0, title: x.title, badge: x.badge || null, img_url: useImg ? await storage.signedUrl(x.img, 4 * 3600) : null, svg: useSvg ? x.svg : null, graphic: timeGraphic(x.graphic, x.from, to, t0, t1, tl) };
      })),
    };
    const res = await runRender(id, manifest, `Video çiziliyor (${formats.map(f => f === 'yatay' ? '16:9' : '9:16').join(' + ')})`);
    const cur = await one(id); const old = (cur.video && cur.video.files) || {};
    const stale = Object.values(old).flatMap(x => [x.video, x.cover]).filter(Boolean);
    if (stale.length) storage.remove(stale).catch(() => {});
    await set(id, { video: { ...(cur.video || {}), sig, pv: 3, theme, hook, mode, segments: segs, usd: +usd.toFixed(3), files: res, made_at: now() }, stage: 'done' });
  }

  /* ---------- Ses kaydından bölüm: kullanıcının kaydı yazıya dökülür, konuşma zamanlarıyla birlikte senaryoya dönüşür ---------- */
  async function sesStage(id) {
    const p = await one(id); const sx = p.opts.ses; const s = await getSettings();
    if (!sinema || !sinema.transcribe) throw new Error('Yazıya dökme hazır değil (Sinema modülü yüklenmedi)');
    if (!hasFF()) throw new Error('Sunucuda ffmpeg yok; ses kaydı işlenemedi (birkaç dakika içinde otomatik kurulur, sonra "Tekrar dene").');
    let ap = p.audio && p.audio.path;
    if (!ap) {
      await progress(id, 'Ses kaydı hazırlanıyor…');
      const url = await storage.signedUrl(sx.path, 3600);
      const info = await ffProbe(url);
      if (!info.sec) throw new Error('Ses okunamadı; MP3, WAV ya da M4A yükleyin');
      if (info.sec > 30 * 60 + 5) throw new Error('Ses kaydı en fazla 30 dakika olabilir (bu kayıt ' + fmtT(info.sec) + ')');
      const mp3 = await runFF(['-v', 'error', '-i', url, '-vn', '-ac', '1', '-ar', '44100', '-b:a', '128k', '-f', 'mp3', 'pipe:1'], null, 600000);
      ap = await storage.upload(fp(id, `kayit-${stamp()}.mp3`), mp3, 'audio/mpeg');
      await set(id, { audio: { engine: 'kayit', path: ap, sec: mp3Sec(mp3) || +info.sec.toFixed(2), bytes: mp3.length, model: 'Ses kaydı', made_at: now(), clips: [] } });
      storage.remove([sx.path]).catch(() => {});   // yüklenen asıl dosya saklanmaz; MP3 kopyası kalır
    }
    await progress(id, 'Konuşma yazıya dökülüyor (ElevenLabs, kelime kelime zamanlı)…');
    const tr = await sinema.transcribe(ap);
    // konuşmacılar → bölümün kişileri (kayıtta ilk konuşan → ilk seçilen kişi)
    const cast = castOf(p, s), spk = [];
    tr.words.forEach(w => { if (!spk.includes(w.sp)) spk.push(w.sp); });
    const hOf = sp => cast[Math.min(cast.length - 1, Math.max(0, spk.indexOf(sp)))];
    const lines = [], tl = []; let g = [];
    tr.words.forEach((w, i) => {
      g.push(w); const nx = tr.words[i + 1];
      if (!nx || hOf(nx.sp) !== hOf(w.sp) || (/[.!?…]$/.test(w.w) && g.length >= 3) || nx.s - w.e > 0.9 || g.length >= 28) {
        const h = hOf(g[0].sp); lines.push({ h, p: 'n', t: g.map(x => x.w).join(' ') });
        tl.push({ h, t0: g[0].s, t1: g[g.length - 1].e, w: g.map(x => [x.w, x.s, x.e]) }); g = [];
      }
    });
    const title = p.title || lines[0].t.slice(0, 60);
    const script = P.normalize({ title, lines }, s.hosts.map((_, i) => i)); script.title = title;
    if (script.lines.length !== tl.length) throw new Error('Döküm satırları eşleşmedi');
    const cur = await one(id);
    await set(id, { title, script: { ...script, verified: null, lex_words: [] }, audio: { ...(cur.audio || {}), timeline: tl, speakers: spk.length }, stage: 'done' });
  }
  // Ses kaydında düzeltilen metin: satır sayısı aynı kalır, kelime zamanları korunur (kelime sayısı değiştiyse satır süresine yayılır)
  function realign(tl, lines) {
    return lines.map((l, i) => {
      const o = tl[i], ws = String(l.t).replace(/\[[^\]]*\]/g, '').split(/\s+/).filter(Boolean);
      if (!o) return null;
      if (ws.length === o.w.length) return { ...o, h: l.h, w: o.w.map((x, k) => [ws[k], x[1], x[2]]) };
      const tot = ws.reduce((a, w) => a + w.length + 1, 0) || 1; let acc = 0; const d = o.t1 - o.t0;
      return { ...o, h: l.h, w: ws.map(w => { const a = o.t0 + d * acc / tot; acc += w.length + 1; return [w, +a.toFixed(3), +(o.t0 + d * acc / tot - 0.04).toFixed(3)]; }) };
    });
  }

  /* ---------- Kukla animasyonu: kodla çizilen karakterler + Rhubarb dudak senkronu (GitHub Actions, ücretsiz) ---------- */
  async function kuklaStage(id) {
    const p0 = await one(id); if ((p0.opts.video || {}).kukla_mode === 'hikaye') return kuklaStoryStage(id);
    const p = p0; const s = await getSettings(); const vo = p.opts.video || {}; const tl = p.audio.timeline;
    const fk = vo.kukla_format === 'dikey' ? 'dikey' : 'yatay';
    const used = [...new Set([...castOf(p, s), ...tl.map(x => x.h)])].filter(i => s.hosts[i]).sort((a, b) => a - b);
    if (used.length > 4) throw new Error('Kukla videosunda en fazla 4 karakter olabilir; bu bölümde ' + used.length + ' konuşmacı var.');
    const loc = new Map(used.map((g, k) => [g, k]));
    const uploads = { [fk]: { video: await storage.uploadTarget(vfp(id, `kukla-${stamp()}.mp4`)), cover: await storage.uploadTarget(vfp(id, `kukla-kapak-${stamp()}.jpg`)) } };
    const manifest = { format: fk, tarz: vo.kukla_tarz || 'varsayilan',
      yorum: p.opts.yorum && p.opts.yorum.segs && p.opts.yorum.segs.length ? { url: await storage.signedUrl(p.opts.yorum.path, 6 * 3600), segs: p.opts.yorum.segs, audio: p.opts.yorum.audio !== false } : null,
      title: p.script.title || p.title, show: p.opts.show || s.show || '', episode: p.opts.episode || '', sec: p.audio.sec, audio_url: await storage.signedUrl(p.audio.path, 4 * 3600), captions: vo.captions !== false,
      timeline: tl.map(x => ({ h: loc.get(x.h), t0: x.t0, t1: x.t1, w: x.w })),
      hosts: await Promise.all(used.map(async (i, k) => { const sp = s.hosts[i].kukla || K.sample(k); return { name: s.hosts[i].name, color: s.hosts[i].color, spec: sp, head_url: sp.head_mode === 'foto' && sp.photo_head ? await storage.signedUrl(sp.photo_head.path, 6 * 3600) : null }; })),
      bg: vo.kukla_bg === 'otomatik' ? await (async () => { const segs = await kuklaPlan(id, !!vo.kukla_bg_path, vo.kukla_new); const lib = await libGet(); const images = {}; for (const x of segs) if (/^lib:/.test(x.bg)) { const it = lib.find(l => 'lib:' + l.id === x.bg); if (it) images[x.bg] = await storage.signedUrl(it.path, 4 * 3600); }
          return { ...(vo.kukla_bg_path ? { url: await storage.signedUrl(vo.kukla_bg_path, 4 * 3600) } : {}), images, segments: segs.map(x => ({ t0: x.from === 0 ? 0 : Math.max(0, tl[x.from].t0 - 0.3), preset: /^lib:/.test(x.bg) && !images[x.bg] ? 'atolye' : x.bg })) }; })()
        : /^lib:/.test(vo.kukla_bg || '') ? await (async () => { const it = (await libGet()).find(l => 'lib:' + l.id === vo.kukla_bg); return it ? { url: await storage.signedUrl(it.path, 4 * 3600) } : { preset: 'atolye' }; })()
        : vo.kukla_bg_path ? { url: await storage.signedUrl(vo.kukla_bg_path, 4 * 3600) } : { preset: K.BGS[vo.kukla_bg] ? vo.kukla_bg : 'atolye' },
      uploads,
    };
    await kuklaFinish(id, await runRender(id, manifest, 'Kukla animasyonu çiziliyor (Rhubarb dudak senkronu)', 'kukla.yml', 'kukla_video'));
  }
  async function kuklaFinish(id, res) {   // aynı biçimdeki eski videoyu siler, diğer biçimi (yatay/dikey) korur
    const cur = await one(id); const old = (cur.video && cur.video.theme === 'kukla' && cur.video.files) || {};
    const stale = Object.entries((cur.video && cur.video.files) || {}).filter(([f]) => res[f] || !old[f]).flatMap(([, x]) => [x.video, x.cover]).filter(Boolean);
    if (stale.length) storage.remove(stale).catch(() => {});
    await set(id, { video: { ...(cur.video || {}), theme: 'kukla', mode: 'ucretsiz', files: { ...old, ...res }, made_at: now() }, stage: 'done' });
  }
  /* ---------- Hikâye anlatımı: Claude her cümleyi bir çekime çevirir (mekân, sahnedeki karakterler, ifade, jest, eldeki nesne, çekim türü) ---------- */
  function storyUnits(tl) {   // planlama birimleri: cümle/virgül parçaları (uzun satırlar bölünür)
    const out = [];
    tl.forEach((l, li) => { let g = [];
      (l.w || []).forEach((w, wi) => { g.push(wi); const nx = l.w[wi + 1];
        if (!nx || (/[.!?…;:,]$/.test(w[0]) && g.length >= 3) || g.length >= 11) { out.push({ li, wi: g[0], t0: l.w[g[0]][1], h: l.h, text: g.map(k => l.w[k][0]).join(' ') }); g = []; } }); });
    return out;
  }
  async function kuklaStory(id, hasImg, newMode) {
    const p = await one(id); const s = await getSettings(); const tl = p.audio.timeline; const lib = await libGet();
    const units = storyUnits(tl); if (!units.length) throw new Error('Konuşma zamanları yok; önce seslendirin');
    const saved = s.hosts.map((h, i) => ({ i, h })).filter(x => x.h.kukla);
    const sig = crypto.createHash('sha1').update(JSON.stringify(['hikaye', hasImg, newMode || 'yok', units.map(u => [u.h, u.text]), saved.map(x => x.h.name), p.audio && p.audio.path])).digest('hex').slice(0, 12);
    const old = p.video && p.video.kukla_story;
    if (old && old.sig === sig && old.shots && old.shots.length) return old;
    await progress(id, 'Claude hikâyeyi sahne sahne planlıyor (GitHub Actions, 1–3 dk)…');
    const opts = { ...K.BGS, ...(hasImg ? { gorsel: 'Kullanıcının yüklediği arka plan görseli' } : {}), ...Object.fromEntries(lib.map(x => ['lib:' + x.id, `${x.name}${x.desc ? ' — ' + x.desc : ''} (kütüphane)`])) }; delete opts.sade;
    const canNew = newMode === 'ucretsiz' || newMode === 'fal';
    const enumTxt = o => Object.entries(o).map(([k, v]) => `${k} (${v})`).join(', ');
    const system = `Bir sesli anlatımı (fıkra, hikâye, stand-up, ders anlatımı ya da sohbet) 2D çizgi film kuklalarıyla sahne sahne canlandıran bir animasyon yönetmenisin. Ses hazır; sen yalnızca görüntüyü planlıyorsun. Her çekim anlatılanı görsel olarak göstermeli: anlatıcı "berbere gider" diyorsa sahne berber, "tesbihinden anlar" diyorsa tesbihin detay planı, "yüzü kıpkırmızı oldu" diyorsa yüzü kızarmış yakın plan.
Çıktı YALNIZCA şu JSON (başka metin yok):
{"cast":[{"id":"a","name":"Türkçe kısa ad","host":null,"spec":{...},"prop":"yok"}],
 "shots":[{"from":0,"bg":"anahtar","chars":["a"],"focus":"a","speaker":"a","shot":"genis","move":"yok","expr":{"a":"normal"},"gesture":{"a":"yok"},"prop":{"a":"yok"},"emph":["kelime"]}]}
KARAKTERLER (cast, en fazla 5): hikâyedeki kişiler. Hazır kayıtlı karakter uyuyorsa "host" alanına numarasını yaz (spec gerekmez). Yoksa "spec" ile yeni karakter tarif et; seçenekler (YALNIZCA anahtarlar):
${Object.entries(K.OPTIONS).map(([k, v]) => `- ${k}: ${Object.keys(v).join(', ')}`).join('\n')}
- renkler (#rrggbb): skin, hair_color, top_color, bottom_color, accent_color, hat_color, shoes_color
"prop": karakterin hep elinde taşıdığı nesne (yoksa "yok"). Kişiler birbirinden belirgin farklı görünsün; tarihî ya da yöresel tipler için uygun kıyafet/şapka/bıyık seç.
ÇEKİMLER (shots): "from" aşağıdaki birim numarası; çekim o birimle başlar, sonraki çekime kadar sürer. Yaklaşık her 1–2 birimde (3–6 saniyede) yeni çekim; anlatım hızlanınca daha sık. Bir çekim en az 1,5 saniye. Aynı çekim türü (genis/yakin/detay) art arda üçten fazla gelmesin.
İLK 3 SANİYE: İlk çekim (from:0) açılış cümlesini en çarpıcı biçimde göstersin — olayın ortasından bir yakın plan ve belirgin ifade (saskin, terli, kizarmis, gururlu) ya da merak uyandıran bir detay; mekânı tanıtan geniş plan ikinci ya da üçüncü çekimde gelebilir. "Ama" (engel, sürpriz) anlarında ifade ve çekim değişsin; "bu yüzden" (karar, sonuç) anlarında karakter hareket etsin (yürüme, jest). Videonun ortasında bir kez çekim ritmini hızlandır (2–3 kısa çekim).
- bg: mekân anahtarı: ${Object.entries(opts).map(([k, v]) => `${k} (${v})`).join('; ')}. Hikâye mekân değiştirince değiştir; aynı mekânda kalınca aynı anahtarı kullan.
${canNew ? `- Hiçbir mekân uymuyorsa bg yerine "new":{"name":"Türkçe kısa ad","desc":"Türkçe 1 cümle","prompt_en":"English scene description, max 45 words, no people"} yaz (toplam en fazla 4 yeni mekân; aynı yeni mekânı sonraki çekimlerde "new" ile aynı adla tekrar iste).` : '- Uyan mekân yoksa en yakınını seç.'}
- chars: sahnede görünenler (1–3 kişi, cast id'leri). focus: kameranın odaklandığı kişi. speaker: ağzı oynayacak kişi (o anda konuşan ya da anlatıcı sahnedeyse o); anlatıcı sahnede değilse null.
- shot: genis (mekân + kişiler; mekân değişince önce genis), yakin (focus'un yüzü ve üst gövdesi; duygu ve tepki anları), detay (focus'un elindeki nesne ya da yüzü çok yakın; "elindeki tesbih", "telefona baktı" gibi anlarda).
- move: yok, yuru (soldan sağa yürür), yuru_sol (sağdan sola) — "gider, gelir, yürür" anlarında.
- expr (kişi başına): ${enumTxt(K.EXPRS)}
- gesture (kişi başına): ${enumTxt(K.GESTURES)}
- prop (kişi başına, o çekimde elinde): ${enumTxt(K.PROPS)}
- emph: o çekimdeki altyazıda sarı vurgulanacak 1–2 önemli kelime (birimdeki yazılışıyla).
İÇ SES: "(İÇ SES)" işaretli birimlerde o kişi DÜŞÜNÜYOR, konuşmuyor: o birimin çekiminde "speaker" düşünen kişinin cast id'si olsun (başının üstünde düşünce balonu çıkar, ağzı oynamaz); çoğunlukla "yakin" çekim ve düşündüğüne uygun ifade (ör. dışarıdan gülümserken içinden kızgın: kizgin). «…» içindeki etiket, satırın ekranda görünen konuşan etiketidir; kişileri buna göre ayır (aynı ses farklı durumlarda farklı kişi olabilir: patron, sevgili, komşu…).
DİL: "emph" kelimelerini birimlerde yazıldığı dilde ve yazılışta ver; yeni karakter adlarını da bölümün dilinde yaz.
Komedi zamanlaması: espri ve tepki anlarında yakın plan + abartılı ifade (saskin, kizarmis, terli); kendini beğenmiş anlarda gururlu. Karakterin görünüşünü çekimler arasında değiştirme.`;
    const nm = h => (s.hosts[h] || {}).name || '?';
    const user = `Bölüm başlığı: ${p.script.title || p.title}
Kayıtta konuşanlar: ${[...new Set(tl.map(l => l.h))].map(nm).join(', ')}
Kayıtlı karakterler (host numarası: ad — rolü): ${saved.length ? saved.map(x => `${x.i}: ${x.h.name}${x.h.role ? ' — ' + x.h.role : ''}`).join('; ') : 'yok'}
Birimler (no, saniye, konuşan: metin):
` + units.map((u, k) => { const L = p.script.lines[u.li] || {}; return `${k}. [${u.t0.toFixed(1)}] ${nm(u.h)}${L.tag ? ' «' + L.tag + '»' : ''}${L.ic ? ' (İÇ SES)' : ''}: ${u.text.replace(/\[[^\]]*\]/g, '')}`; }).join('\n');
    const [r] = await ctxFor(null, 'podcast').viaActions([{ system, user, max_turns: 8 }], process.env.CLAUDE_MODEL || undefined, { timeoutMin: 25 });
    if (!r || r.error) throw new Error('Claude sahne planı: ' + ((r && r.error) || 'yanıt yok'));
    if (r.usage) logClaude(null, [r.usage], 'podcast').catch(() => {});
    const j = parseJSON(r.text);
    // karakterler
    const cast = (Array.isArray(j.cast) ? j.cast : []).slice(0, 5).map((c, k) => ({ id: String((c && c.id) || 'c' + k).slice(0, 16), name: String((c && c.name) || '').trim().slice(0, 30) || `Karakter ${k + 1}`, host: c && c.host != null && Number.isInteger(+c.host) && s.hosts[+c.host] && s.hosts[+c.host].kukla ? +c.host : null, spec: K.clean((c && c.spec) || K.sample(k)), prop: c && K.PROPS[c.prop] && c.prop !== 'yok' ? c.prop : null }));
    if (!cast.length) cast.push({ id: 'a', name: nm(tl[0].h), host: s.hosts[tl[0].h] && s.hosts[tl[0].h].kukla ? tl[0].h : null, spec: K.sample(0), prop: null });
    const ix = new Map(cast.map((c, k) => [c.id, k]));
    const pick = (o, E) => { const out = {}; for (const [k, v] of Object.entries(o || {})) if (ix.has(k) && E[v] && v !== 'yok' && v !== 'normal') out[ix.get(k)] = v; return out; };
    // yeni mekânlar (en fazla 4), aynı ad bir kez üretilir
    const made = new Map(); let nNew = 0;
    for (const x of Array.isArray(j.shots) ? j.shots : []) {
      if (!x || opts[x.bg] || !canNew || !x.new || !x.new.name) continue;
      const key = String(x.new.name).trim().toLocaleLowerCase('tr');
      if (!made.has(key) && nNew < 4) { nNew++; try { await progress(id, `Yeni mekân üretiliyor: ${String(x.new.name).slice(0, 40)}…`); const it = await makeBg({ name: x.new.name, desc: x.new.desc, prompt_en: x.new.prompt_en, quality: newMode }); made.set(key, 'lib:' + it.id); opts['lib:' + it.id] = it.name; } catch (e) { made.set(key, null); console.error('Hikâye yeni mekân:', e.message); } }
      x.bg = made.get(key) || x.bg;
    }
    const SHOT = ['genis', 'yakin', 'detay'], MOVE = ['yok', 'yuru', 'yuru_sol'];
    let lastBg = 'sokak';
    let shots = (Array.isArray(j.shots) ? j.shots : []).filter(Boolean).map(x => {
      const u = Math.max(0, Math.min(units.length - 1, Math.round(+x.from || 0)));
      const chars = [...new Set((Array.isArray(x.chars) ? x.chars : []).map(c => ix.get(String(c))).filter(c => c != null))].slice(0, 3);
      const focus = ix.has(String(x.focus)) && chars.includes(ix.get(String(x.focus))) ? ix.get(String(x.focus)) : chars[0];
      const sp = ix.has(String(x.speaker)) ? ix.get(String(x.speaker)) : null;
      return { u, bg: opts[x.bg] ? x.bg : null, chars: chars.length ? chars : [0], focus: focus == null ? 0 : focus, speaker: sp != null && (chars.includes(sp) || !chars.length) ? sp : null, shot: SHOT.includes(x.shot) ? x.shot : 'yakin', move: MOVE.includes(x.move) ? x.move : 'yok', expr: pick(x.expr, K.EXPRS), gesture: pick(x.gesture, K.GESTURES), prop: pick(x.prop, K.PROPS), emph: (Array.isArray(x.emph) ? x.emph : []).map(w => String(w).slice(0, 30)).filter(Boolean).slice(0, 3) };
    }).sort((a, b) => a.u - b.u);
    shots = shots.filter((x, k) => k === shots.length - 1 || shots[k + 1].u > x.u);   // aynı birimde iki çekim olmaz
    shots.forEach(x => { x.t0 = x.u === 0 ? 0 : Math.max(0, units[x.u].t0 - 0.08); if (!x.bg) x.bg = lastBg; lastBg = x.bg; });
    shots = shots.reduce((a, x) => { if (a.length && x.t0 - a[a.length - 1].t0 < 1.2) a[a.length - 1] = { ...x, t0: a[a.length - 1].t0 }; else a.push(x); return a; }, []).slice(0, 200);
    if (!shots.length) shots = [{ u: 0, t0: 0, bg: 'sokak', chars: [0], focus: 0, speaker: 0, shot: 'genis', move: 'yok', expr: {}, gesture: {}, prop: {}, emph: [] }];
    shots[0].t0 = 0; shots[0].u = 0;
    const plan = { sig, cast, shots };
    const cur = await one(id); await set(id, { video: { ...(cur.video || {}), kukla_story: plan } });
    return plan;
  }
  async function kuklaStoryStage(id) {
    await tighten(id).catch(e => console.error('Skeç sıkılaştırma:', e.message));   // skeçte eski (boşluklu) seslendirmeler de video öncesi sıkılaştırılır
    const p = await one(id); const s = await getSettings(); const vo = p.opts.video || {}; const tl = p.audio.timeline;
    const fk = vo.kukla_format === 'yatay' ? 'yatay' : 'dikey';
    const plan = await kuklaStory(id, !!vo.kukla_bg_path, vo.kukla_new);
    const lib = await libGet(); const images = {};
    for (const x of plan.shots) if (/^lib:/.test(x.bg) && !images[x.bg]) { const it = lib.find(l => 'lib:' + l.id === x.bg); if (it) images[x.bg] = await storage.signedUrl(it.path, 6 * 3600); }
    const segs = plan.shots.map(x => ({ t0: x.t0, preset: /^lib:/.test(x.bg) && !images[x.bg] ? 'sokak' : x.bg })).filter((x, k, a) => k === 0 || x.preset !== a[k - 1].preset);
    const uploads = { [fk]: { video: await storage.uploadTarget(vfp(id, `kukla-${fk}-${stamp()}.mp4`)), cover: await storage.uploadTarget(vfp(id, `kukla-${fk}-kapak-${stamp()}.jpg`)) } };
    const manifest = {
      format: fk, title: p.script.title || p.title, show: p.opts.show || s.show || '', episode: p.opts.episode || '', sec: p.audio.sec, captions: vo.captions !== false,
      audio_url: await storage.signedUrl(p.audio.path, 6 * 3600),
      timeline: tl.map((x, i) => { const L0 = p.script.lines[i] || {}; const IN = { tr: 'İÇ SES', en: 'THINKING', es: 'PENSANDO', pt: 'PENSANDO', de: 'DENKT', fr: 'PENSE' }[p.opts.lang || 'tr'] || 'İÇ SES';
        const L = p.opts.format === 'skec' && !L0.tag && s.hosts[L0.h] ? { ...L0, tag: L0.ic ? `${s.hosts[L0.h].name} · ${IN}` : s.hosts[L0.h].name } : L0; return { h: 0, t0: x.t0, t1: x.t1, w: x.w, ...(L.ic ? { ic: true } : {}), ...(L.b ? { b: L.b } : {}), ...(L.tag ? { tag: L.tag } : {}) }; }),
      lang: p.opts.lang || 'tr', capstyle: vo.kukla_cap === 'kelime' ? 'kelime' : 'cumle', tarz: vo.kukla_tarz || 'varsayilan',
      hosts: await Promise.all(plan.cast.map(async c => { const h = c.host != null ? s.hosts[c.host] : null; const sp = h && h.kukla ? h.kukla : c.spec; return { name: c.name, color: h ? h.color : '#e0a458', spec: sp, prop: c.prop, head_url: sp.head_mode === 'foto' && sp.photo_head ? await storage.signedUrl(sp.photo_head.path, 6 * 3600) : null }; })),
      story: { shots: plan.shots.map(x => ({ t0: x.t0, chars: x.chars, focus: x.focus, speaker: x.speaker, shot: x.shot, move: x.move, expr: x.expr, gesture: x.gesture, prop: x.prop, emph: x.emph })) },
      bg: { ...(vo.kukla_bg_path ? { url: await storage.signedUrl(vo.kukla_bg_path, 6 * 3600) } : {}), images, segments: segs },
      uploads,
    };
    await kuklaFinish(id, await runRender(id, manifest, `Hikâye animasyonu çiziliyor (${plan.shots.length} çekim, ${fk === 'dikey' ? '9:16' : '16:9'})`, 'kukla.yml', 'kukla_video'));
  }
  /* ---------- Kukla arka plan kütüphanesi: senaryoya özel mekânlar bir kez yapay zekâyla üretilir, sonra tekrar tekrar kullanılır ---------- */
  const BG_STYLE = 'Flat 2D vector cartoon background for an animated explainer show, to match simple flat-shaded cartoon characters with clean dark outlines. Clean flat shapes, subtle soft shading, clean dark outlines, friendly slightly muted colors, eye-level straight-on view, wide 16:9 composition, the floor or ground clearly visible across the bottom third so characters can stand on it, the middle of the image uncluttered. Completely EMPTY scene: no people, no characters, no animals in the foreground, no text, no letters, no numbers, no logos, no watermark.';
  async function libGet() { const row = await db.one('settings', 'key=eq.kukla_lib').catch(() => null); return (row && row.value && Array.isArray(row.value.items)) ? row.value.items : []; }
  async function libSave(items) { const row = await db.one('settings', 'key=eq.kukla_lib').catch(() => null); const value = { items: items.slice(-60) }; if (row) await db.update('settings', 'key=eq.kukla_lib', { value, updated_at: now() }); else await db.insert('settings', { key: 'kukla_lib', value }); }
  const BGJOBS = [];   // üretilmekte olan arka planlar (sunucu belleğinde)
  async function makeBg({ name, desc, prompt_en, quality }) {
    if (!sinema || !sinema.freeImage) throw new Error('Görsel üretimi hazır değil (Sinema modülü yüklenmedi)');
    const prompt = `${prompt_en || desc}. ${BG_STYLE}`;
    const r = quality === 'fal' ? await sinema.textToImage(prompt, '16:9') : await sinema.freeImage(prompt, '16:9');
    let buf;
    if (/^data:/.test(r.url)) buf = Buffer.from(r.url.split(',')[1], 'base64');
    else { const x = await fetch(r.url); if (!x.ok) throw new Error('Üretilen görsel indirilemedi'); buf = Buffer.from(await x.arrayBuffer()); }
    if (r.usd && logUsage) logUsage(null, 'fal', Math.round(r.usd * 1000), 'podcast: kukla arka plan', { usd: +r.usd.toFixed(3), name: String(name).slice(0, 40) });
    const id = stamp();
    const path_ = await storage.upload(['podcast', 'kukla-lib', `${id}.jpg`].join('/'), buf, 'image/jpeg');
    const item = { id, name: String(name).slice(0, 40), desc: String(desc || '').slice(0, 200), prompt_en: String(prompt_en || '').slice(0, 600), path: path_, src: quality === 'fal' ? 'fal' : 'ucretsiz', usd: r.usd || 0, made_at: now() };
    await libSave([...(await libGet()), item]);
    return item;
  }
  function bgJob(spec) {   // arka planda üret; durum BGJOBS'ta
    const job = { key: stamp() + Math.random().toString(36).slice(2, 5), name: spec.name, status: 'working', started: Date.now() };
    BGJOBS.push(job); while (BGJOBS.length > 20) BGJOBS.shift();
    (async () => {
      try {
        let prompt_en = spec.prompt_en;
        if (!prompt_en) {   // Türkçe tarifi görsel modeli için İngilizce sahne tarifine çevir (abonelik)
          const [r] = await ctxFor(null, 'podcast').viaActions([{ system: 'Translate the Turkish location description into ONE concise English scene description (max 45 words) for an image model: the place, key objects, layout and colors. Only the location, no people. Reply with the English text only.', user: `${spec.name}: ${spec.desc}` }], process.env.CLAUDE_MODEL || undefined, { timeoutMin: 15 });
          prompt_en = r && !r.error && r.text ? String(r.text).trim().slice(0, 600) : `${spec.name}. ${spec.desc}`;
        }
        const it = await makeBg({ ...spec, prompt_en }); job.status = 'done'; job.id = it.id;
      } catch (e) { job.status = 'error'; job.error = e.message.slice(0, 300); }
    })();
    return job;
  }
  // Senaryoya göre arka plan planı: Claude satırları okur, mekân değiştikçe hazır arka planlardan birini seçer (abonelik, 1–2 dk)
  async function kuklaPlan(id, hasImg, newMode) {
    const p = await one(id); const lines = p.script.lines; const n = lines.length;
    const lib = await libGet();
    const sig = crypto.createHash('sha1').update(JSON.stringify(['kukla', hasImg, newMode || 'yok', lines.map(l => l.t)])).digest('hex').slice(0, 12);
    const old = p.video && p.video.kukla_plan;
    if (old && old.sig === sig && old.segs && old.segs.length) return old.segs;
    await progress(id, 'Claude senaryoya göre mekânları seçiyor (GitHub Actions, 1–2 dk)…');
    const s = await getSettings(); const tl = p.audio.timeline;
    const opts = { ...K.BGS, ...(hasImg ? { gorsel: 'Kullanıcının yüklediği arka plan görseli' } : {}), ...Object.fromEntries(lib.map(x => ['lib:' + x.id, `${x.name}${x.desc ? ' — ' + x.desc : ''} (kütüphane)`])) }; delete opts.sade;
    const canNew = newMode === 'ucretsiz' || newMode === 'fal';
    const system = `Bir çizgi film (kukla) podcast videosu için sahne arka planlarını seçiyorsun. Karakterler sabit durur, yalnızca arkalarındaki mekân değişir.
Seçebileceğin arka planlar (değer olarak YALNIZCA anahtarı yaz):
${Object.entries(opts).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
Kurallar: konuşmanın geçtiği ya da anlatılan yere en uygun arka planı seç. Konu ya da anlatılan mekân belirgin biçimde değişince yeni bölüm başlat; gereksiz yere değiştirme. Bir bölüm en az 4 satır ve yaklaşık 20 saniye sürsün; en fazla 8 bölüm. İlk bölüm from:0. Kütüphanedeki (lib:...) özel mekânlar uyuyorsa onları tercih et.
${canNew ? `Hiçbiri belirgin biçimde uymuyorsa YENİ mekân isteyebilirsin (bölümde en fazla 3): bg yerine "new":{"name":"Türkçe kısa ad (ör. Togg fabrikası montaj hattı)","desc":"Türkçe 1 cümle","prompt_en":"English scene description, max 45 words: the place, key objects, layout, colors; no people"} yaz. Yeni mekân başka bölümlerde de kullanılacak kadar genel olsun.` : 'Hiçbir arka plan uymuyorsa konuya en yakın olanı seç.'}
YALNIZCA şu JSON'u ver: {"segments":[{"from":0,"bg":"anahtar","why":"Türkçe, en fazla 8 kelime"}${canNew ? ',{"from":12,"new":{"name":"...","desc":"...","prompt_en":"..."},"why":"..."}' : ''}]}`;
    const user = `Bölüm başlığı: ${p.script.title || p.title}\nSatırlar (no, saniye, konuşan: metin):\n` + lines.map((l, i) => `${i}. [${Math.round(tl[i] ? tl[i].t0 : 0)} sn] ${(s.hosts[l.h] || {}).name || '?'}: ${String(l.t).replace(/\[[^\]]*\]/g, '').slice(0, 180)}`).join('\n');
    const [r] = await ctxFor(null, 'podcast').viaActions([{ system, user }], process.env.CLAUDE_MODEL || undefined, { timeoutMin: 20 });
    if (!r || r.error) throw new Error('Claude arka plan planı: ' + ((r && r.error) || 'yanıt yok'));
    if (r.usage) logClaude(null, [r.usage], 'podcast').catch(() => {});
    const raw = (parseJSON(r.text).segments || []); let made = 0, failed = 0;
    for (const x of raw) {   // istenen yeni mekânları üret (en fazla 3), kütüphaneye ekle
      if (opts[x.bg] || !canNew || !x.new || !x.new.name || made >= 3) continue;
      try { await progress(id, `Yeni arka plan üretiliyor: ${String(x.new.name).slice(0, 40)}…`); const it = await makeBg({ name: x.new.name, desc: x.new.desc, prompt_en: x.new.prompt_en, quality: newMode }); x.bg = 'lib:' + it.id; opts[x.bg] = it.name; made++; }
      catch (e) { failed++; console.error('Kukla yeni arka plan:', e.message); }
    }
    let segs = raw.map(x => ({ from: Math.max(0, Math.min(n - 1, Math.round(+x.from || 0))), bg: opts[x.bg] ? x.bg : null, why: String(x.why || '').slice(0, 80) })).filter(x => x.bg);
    segs.sort((a, b) => a.from - b.from); segs = segs.filter((x, i) => i === 0 || (x.from > segs[i - 1].from && x.bg !== segs[i - 1].bg)).slice(0, 8);
    if (!segs.length) segs = [{ from: 0, bg: 'atolye', why: '' }];
    segs[0].from = 0;
    const cur = await one(id); await set(id, { video: { ...(cur.video || {}), kukla_plan: { sig, segs } } });
    return segs;
  }
  // Referans görselden karakter: Claude görsele bakar, kukla seçeneklerini doldurur (GitHub Actions, abonelik)
  const REF = new Map();
  const REF_SYSTEM = `Sen sade 2D çizgi film karakterleri tasarlayan bir illüstratörsün. Sana bir referans görsel verilecek (bir kişi ya da çizim karakter).
Görevin: görseldeki kişinin GÖRÜNÜŞÜNÜ aşağıdaki seçeneklerle, sade bir kukla karakter olarak tarif etmek. Kişinin kim olduğunu tahmin etme, adını yazma; yalnızca görünüşü (saç, yüz detayları, kıyafet, renkler) aktar.
Önce Read aracıyla görsel dosyasına bak. Sonra YALNIZCA şu JSON'u ver (başka metin yok):
{"skin":"#rrggbb","age":"...","build":"...","head":"...","hair":"...","hair_color":"#rrggbb","eyes":"...","eye_color":"#rrggbb","brows":"...","mustache":"...","beard":"...","glasses":"...","glasses_color":"#rrggbb","hat":"...","hat_color":"#rrggbb","outfit":"...","top_color":"#rrggbb","bottom_color":"#rrggbb","accent_color":"#rrggbb","shoes_color":"#rrggbb","cheeks":true,"mole":false,"note":"Türkçe, en fazla 1 cümle: neleri aktardın"}
Seçenekler (değer olarak YALNIZCA anahtarları yaz):
${Object.entries(K.OPTIONS).map(([k, v]) => `- ${k}: ${Object.entries(v).map(([a, b]) => `${a} (${b})`).join(', ')}`).join('\n')}
Kurallar: görselde görünmeyen kıyafet parçası için kişiye ve ortama uygun makul bir seçim yap. Renkleri görselden al ama çizgi film için biraz canlı tut. Ten rengi gerçekçi olsun. accent_color: yaka/kravat/önlük/cep gibi ikinci renk.`;
  async function refStage(i, imgPath) {
    REF.set(i, { status: 'working', started: Date.now() });
    try {
      const url = await storage.signedUrl(imgPath, 3600);
      const [r] = await ctxFor(null, 'podcast').viaActions([{ system: REF_SYSTEM, user: 'Referans görsele bak ve karakter JSON\'unu ver.', images: [url], timeout_min: 10 }], process.env.CLAUDE_MODEL || undefined, { timeoutMin: 20 });
      if (!r || r.error) throw new Error('Claude: ' + ((r && r.error) || 'yanıt yok'));
      if (r.usage) logClaude(null, [r.usage], 'podcast').catch(() => {});
      const j = parseJSON(r.text);
      REF.set(i, { status: 'done', spec: K.clean(j), note: String(j.note || '').slice(0, 200) });
    } catch (e) { REF.set(i, { status: 'error', error: e.message.slice(0, 400) }); }
    finally { storage.remove([imgPath]).catch(() => {}); }   // referans fotoğraf saklanmaz
  }

  /* ---------- iş kuyruğu ---------- */
  let chain = Promise.resolve();
  function start(id, fn, label) {
    set(id, { status: 'working', error: null, progress: label }).catch(() => {});
    chain = chain.then(async () => {
      try { await fn(id); await set(id, { status: 'idle', progress: null }); }
      catch (e) { console.error('Podcast', id, e); await set(id, { status: 'error', error: String(e.message || e).slice(0, 900), progress: null }).catch(() => {}); }
    });
  }
  setTimeout(async () => {
    try {
      for (const r of await db.select(T, 'select=id,stage&status=eq.working')) {
        const fn = { script: x => claudeScript(x), voice: x => voiceStage(x), video: x => videoStage(x) }[r.stage];
        if (fn) start(r.id, fn, 'Sunucu yeniden başladı, kaldığı yerden sürüyor…'); else await set(r.id, { status: 'idle' });
      }
    } catch (e) { console.error('Podcast resume:', e.message); }
  }, 5000);

  async function view(p) {
    const s = await getSettings();
    const est = p.script ? p.script.lines.reduce((a, l) => a + speakText(l.t, p.script.lexicon || [], s.model, p.opts && p.opts.lang).length, 0) : 0;
    const words = p.script ? p.script.lines.reduce((a, l) => a + l.t.split(/\s+/).length, 0) : 0;
    return {
      spoken: p.script ? p.script.lines.map(l => speakText(l.t, p.script.lexicon || [], s.model, p.opts && p.opts.lang)) : [],
      hook: p.script && p.script.lines && p.script.lines.length ? (() => { const L = p.opts && p.opts.lang, h0 = (p.script.hooks || []).find(h => h.t === p.script.lines[0].t); return { score: HK.scoreFor(p.script.lines[0].t, L, h0 && h0.puan), audit: HK.auditFor(p.script.lines.map(l => l.t), L), alts: (p.script.hooks || []).map(h => ({ ...h, score: HK.scoreFor(h.t, L, h.puan) })) }; })() : null,
      ...p, opts: { ...(p.opts || {}), sources: ((p.opts && p.opts.sources) || []).map(x => ({ name: x.name, pages: x.pages.length, chars: x.chars })) }, ffmpeg: hasFF(), v3: /v3/.test(s.model), engine: s.engine || 'diyalog', stage_name: STAGES[p.stage], hosts: s.hosts.map(h => ({ name: h.name, ready: !!h.voice_id, color: h.color, kind: h.kind || 'sunucu', role: h.role || '', hidden: !!h.hidden })), cast: castOf(p, s), roles: (p.opts && p.opts.roles) || {}, role_list: Object.fromEntries(Object.entries(P.ROLES).map(([k, v]) => [k, v[0]])), est_chars: est, est_min: +(words / 140).toFixed(1),
      video: p.video ? { kukla_story: p.video.kukla_story ? { cast: p.video.kukla_story.cast.map(c => ({ name: c.name, host: c.host, prop: c.prop })), shots: p.video.kukla_story.shots.map(x => ({ t: Math.round(x.t0 * 10) / 10, bg: x.bg, chars: x.chars, shot: x.shot, move: x.move, expr: x.expr, gesture: x.gesture, prop: x.prop })) } : null, kukla_plan: p.video.kukla_plan ? p.video.kukla_plan.segs.map(x => ({ ...x, t: p.audio && p.audio.timeline && p.audio.timeline[x.from] ? Math.round(p.audio.timeline[x.from].t0) : 0 })) : null, theme: p.video.theme || 'studyo', hook: p.video.hook || [], usd: p.video.usd || 0, mode: p.video.mode || null, segments: (p.video.segments || []).map(x => ({ from: x.from, title: x.title, has_svg: !!x.svg, has_img: !!x.img, err: x.img_error || null, gtype: x.graphic ? x.graphic.type : null })), made_at: p.video.made_at || null, files: Object.fromEntries(await Promise.all(Object.entries(p.video.files || {}).map(async ([f, x]) => [f, { mb: x.mb, video_url: await urlOf(x.video), cover_url: await urlOf(x.cover) }]))) } : null,
      fal: images.enabled(), themes: Object.fromEntries([['studyo', 'Stüdyo kartları (sunucular + grafik paneli)'], ...Object.entries(P.THEMES).map(([k, v]) => [k, v.name]), ['kukla', 'Kukla animasyonu (çizgi film karakterler, dudak senkronlu)']]), kukla_bgs: { ...K.BGS, ...Object.fromEntries((await libGet()).map(x => ['lib:' + x.id, '★ ' + x.name])) }, kukla_bg_url: p.opts && p.opts.video && p.opts.video.kukla_bg_path ? await urlOf(p.opts.video.kukla_bg_path) : null, kukla_ready: s.hosts.map(h => !!h.kukla), yorum_url: p.opts && p.opts.yorum && p.opts.yorum.path ? await urlOf(p.opts.yorum.path) : null,
      audio: p.audio ? { ...p.audio, chunks: undefined, timeline: undefined, timed: !!(p.audio.timeline && p.audio.timeline.length), url: p.audio.path ? await urlOf(p.audio.path) : null, clips: await Promise.all((p.audio.clips || []).map(async c => c ? { sec: c.sec, sig: c.sig, url: await urlOf(c.path) } : null)) } : null,
    };
  }

  /* ---------- API ---------- */
  // Seçili ses kimliğinin ElevenLabs'te gerçekte hangi ses olduğunu gösterir (yanlış/erişilemeyen ses teşhisi)
  async function voiceInfo(id) {
    if (!id) return null;
    try {
      const r = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(id)}?with_settings=true`, { headers: { 'xi-api-key': elKey() } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { id, error: (j.detail && (j.detail.message || j.detail.status)) || ('HTTP ' + r.status) };
      return { id, name: j.name, category: j.category || '', models: j.high_quality_base_model_ids || [], settings: j.settings || null, fine_tuning: j.fine_tuning ? (j.fine_tuning.state ? Object.entries(j.fine_tuning.state).map(([m, st]) => `${m}: ${st}`).join(', ') : '') : '', owner: j.is_owner === false ? 'başka hesap' : 'sizin' };
    } catch (e) { return { id, error: e.message }; }
  }
  on('GET', '/api/podcast/settings', async (req, res) => {
    const { s, voices, err } = await autoMatch(await getSettings());
    let vinfo = []; try { vinfo = await Promise.all(s.hosts.map(h => voiceInfo(h.voice_id))); } catch {}
    send(res, 200, { vinfo, voices_count: voices ? voices.length : null, role_list: Object.fromEntries(Object.entries(P.ROLES).map(([k, v]) => [k, v[0]])), photos: await Promise.all(s.hosts.map(h => h.photo ? urlOf(h.photo) : null)), settings: s, models: MODELS, engines: ENGINES, voices, voices_error: err || null, key: !!process.env.ELEVENLABS_API_KEY, ffmpeg: hasFF() });
  }, 'admin');
  on('POST', '/api/podcast/host-photo', async (req, res) => {
    const b = await readBody(req, 9e6); const s = await getSettings(); const i = Math.max(0, Math.min(s.hosts.length - 1, Math.round(+b.host || 0)));
    if (b.remove) { s.hosts[i].photo = null; await saveSettings({ hosts: s.hosts.map((h, k) => k === i ? { ...h, photo: null } : h) }); return send(res, 200, { ok: true }); }
    const m = String(b.data || '').match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/); if (!m) return send(res, 400, { error: 'JPG, PNG ya da WEBP görsel yükleyin' });
    const buf = Buffer.from(m[2], 'base64'); if (buf.length > 6e6) return send(res, 400, { error: 'Görsel en fazla 6 MB olmalı' });
    const path_ = await storage.upload(['podcast', 'sunucular', `${i + 1}-${stamp()}.${m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg'}`].join('/'), buf, 'image/' + (m[1] === 'jpg' ? 'jpeg' : m[1]));
    const row = await db.one('settings', 'key=eq.podcast').catch(() => null); const v = (row && row.value) || {}; const hosts = s.hosts.map(h => ({ ...h }));
    hosts[i].photo = path_; v.hosts = hosts;
    if (row) await db.update('settings', 'key=eq.podcast', { value: v, updated_at: now() }); else await db.insert('settings', { key: 'podcast', value: { ...DEF, ...v } });
    send(res, 200, { ok: true, url: await urlOf(path_) });
  }, 'admin');
  on('POST', '/api/podcast/kukla', async (req, res) => {   // bir konuşmacının kukla karakterini kaydet (spec: null → sil)
    const b = await readBody(req); const s = await getSettings(); const i = Math.round(+b.host);
    if (!s.hosts[i]) return send(res, 400, { error: 'Konuşmacı bulunamadı' });
    const v = await saveSettings({ hosts: s.hosts.map((h, k) => k === i ? { ...h, kukla: b.spec === null ? null : K.clean(b.spec) } : h) });
    send(res, 200, { ok: true, spec: v.hosts[i].kukla });
  }, 'admin');
  on('POST', '/api/podcast/kukla/ref', async (req, res) => {
    const b = await readBody(req, 9e6); const s = await getSettings(); const i = Math.round(+b.host);
    if (!s.hosts[i]) return send(res, 400, { error: 'Konuşmacı bulunamadı' });
    const cur = REF.get(i); if (cur && cur.status === 'working' && Date.now() - cur.started < 25 * 60e3) return send(res, 409, { error: 'Bu karakter için çizim sürüyor' });
    const m = String(b.data || '').match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/); if (!m) return send(res, 400, { error: 'JPG, PNG ya da WEBP görsel yükleyin' });
    const buf = Buffer.from(m[2], 'base64'); if (buf.length > 6e6) return send(res, 400, { error: 'Görsel en fazla 6 MB olmalı' });
    const ext = m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg';
    const p_ = await storage.upload(['podcast', 'kukla-ref', `${i + 1}-${stamp()}.${ext}`].join('/'), buf, 'image/' + (ext === 'jpg' ? 'jpeg' : ext));
    refStage(i, p_); send(res, 200, { ok: true });
  }, 'admin');
  on('POST', '/api/podcast/yorum/target', async (req, res) => {   // yorumlanacak video: tarayıcı doğrudan depoya yükler
    const b = await readBody(req); const size = +b.size || 0;
    if (size > 500 * 1048576) return send(res, 400, { error: 'Video en fazla 500 MB olmalı' });
    const ext = (String(b.name || '').match(/\.(mp4|mov|webm|m4v)$/i) || [, 'mp4'])[1].toLowerCase();
    const t = await storage.uploadTarget(['podcast', 'yorum', `${stamp()}-${crypto.randomBytes(3).toString('hex')}.${ext}`].join('/'));
    send(res, 200, t);
  }, 'admin');
  on('POST', '/api/podcast/ses/target', async (req, res) => {   // ses kaydından bölüm: tarayıcı kaydı doğrudan depoya yükler
    const b = await readBody(req); const size = +b.size || 0;
    if (size > 300 * 1048576) return send(res, 400, { error: 'Ses kaydı en fazla 300 MB olmalı' });
    const ext = (String(b.name || '').match(/\.(mp3|wav|m4a|ogg|oga|opus|aac|flac|webm|mp4|mov)$/i) || [, 'mp3'])[1].toLowerCase();
    send(res, 200, await storage.uploadTarget(['podcast', 'ses', `${stamp()}-${crypto.randomBytes(3).toString('hex')}.${ext}`].join('/')));
  }, 'admin');
  on('GET', '/api/podcast/kukla/lib', async (req, res) => send(res, 200, { items: await Promise.all((await libGet()).map(async x => ({ ...x, url: await urlOf(x.path) }))), jobs: BGJOBS.filter(j => Date.now() - j.started < 3600e3), fal: !!process.env.FAL_KEY, free_cf: !!(process.env.CF_ACCOUNT_ID && process.env.CF_API_TOKEN) }), 'admin');
  on('POST', '/api/podcast/kukla/lib', async (req, res) => {
    const b = await readBody(req, 12e6);
    if (b.remove) { const items = await libGet(); const it = items.find(x => x.id === b.remove); if (!it) return send(res, 404, { error: 'Bulunamadı' }); await libSave(items.filter(x => x.id !== b.remove)); storage.remove([it.path]).catch(() => {}); return send(res, 200, { ok: true }); }
    if (b.rename) { const items = await libGet(); const it = items.find(x => x.id === b.rename); if (!it) return send(res, 404, { error: 'Bulunamadı' }); it.name = String(b.name || it.name).slice(0, 40); it.desc = String(b.desc == null ? it.desc : b.desc).slice(0, 200); await libSave(items); return send(res, 200, { ok: true }); }
    const name = String(b.name || '').trim(); if (!name) return send(res, 400, { error: 'Mekân adı yazın' });
    if (b.data) {   // kendi görselini kütüphaneye ekle
      const m = String(b.data).match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/); if (!m) return send(res, 400, { error: 'JPG, PNG ya da WEBP görsel yükleyin' });
      const buf = Buffer.from(m[2], 'base64'); if (buf.length > 9e6) return send(res, 400, { error: 'Görsel en fazla 9 MB olmalı' });
      const id_ = stamp(); const ext = m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg';
      const p_ = await storage.upload(['podcast', 'kukla-lib', `${id_}.${ext}`].join('/'), buf, 'image/' + (ext === 'jpg' ? 'jpeg' : ext));
      await libSave([...(await libGet()), { id: id_, name: name.slice(0, 40), desc: String(b.desc || '').slice(0, 200), path: p_, src: 'yukleme', usd: 0, made_at: now() }]);
      return send(res, 200, { ok: true });
    }
    if (BGJOBS.filter(j => j.status === 'working').length >= 3) return send(res, 409, { error: 'Aynı anda en fazla 3 arka plan üretilebilir; birazdan tekrar deneyin' });
    const quality = b.quality === 'fal' ? 'fal' : 'ucretsiz';
    if (quality === 'fal' && !process.env.FAL_KEY) return send(res, 400, { error: 'fal.ai anahtarı girilmemiş (Sinema → Ayarlar)' });
    send(res, 200, { ok: true, job: bgJob({ name, desc: String(b.desc || '').trim().slice(0, 300), quality }) });
  }, 'admin');
  // Gerçek fotoğraf kafa (Koca Kafalar tarzı): GitHub Actions'ta saç+yüz ayrılır, ağız/çene/göz noktaları bulunur (ücretsiz)
  const KAFA = new Map();
  async function kafaJob(i, srcPath) {
    const job = { status: 'working', started: Date.now() }; KAFA.set(i, job);
    try {
      const token = crypto.randomBytes(24).toString('hex');
      const up = await storage.uploadTarget(['podcast', 'kukla-kafa', `${i + 1}-${stamp()}.png`].join('/'));
      const task = await db.insert('gen_tasks', { project_id: null, kind: 'kukla_kafa', items: [{ photo_url: await storage.signedUrl(srcPath, 3600), upload: up }], token, meta: { host: i } });
      await dispatch('kafa.yml', { task_id: task.id, token });
      const t0 = Date.now(); let r = null;
      while (Date.now() - t0 < 20 * 60e3) {
        await sleep(5000);
        const t = await db.one('gen_tasks', `id=eq.${task.id}&select=status,results,error`);
        if (t.status === 'done') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); r = (t.results && t.results[0]) || {}; break; }
        if (t.status === 'failed') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); throw new Error(t.error || 'Kafa hazırlanamadı'); }
        if (t.status === 'queued' && Date.now() - t0 > 10 * 60e3) throw new Error('İş 10 dakikada başlamadı (GitHub Actions kuyruğu); tekrar deneyin');
      }
      if (!r) throw new Error('Kafa hazırlığı 20 dakikada bitmedi');
      const head = K.clean({ head_mode: 'foto', photo_head: r }).photo_head;
      if (!head) throw new Error('Kafa sonucu geçersiz');
      Object.assign(job, { status: 'done', head, url: await urlOf(head.path) });
    } catch (e) { Object.assign(job, { status: 'error', error: e.message.slice(0, 400) }); }
    finally { storage.remove([srcPath]).catch(() => {}); }   // kaynak fotoğraf saklanmaz
  }
  on('POST', '/api/podcast/kukla/kafa', async (req, res) => {
    const b = await readBody(req, 12e6); const s = await getSettings(); const i = Math.round(+b.host);
    if (!s.hosts[i]) return send(res, 400, { error: 'Konuşmacı bulunamadı' });
    const cur = KAFA.get(i); if (cur && cur.status === 'working' && Date.now() - cur.started < 25 * 60e3) return send(res, 409, { error: 'Bu karakterin kafası hazırlanıyor' });
    const m = String(b.data || '').match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/); if (!m) return send(res, 400, { error: 'JPG, PNG ya da WEBP fotoğraf yükleyin' });
    const buf = Buffer.from(m[2], 'base64'); if (buf.length > 9e6) return send(res, 400, { error: 'Fotoğraf en fazla 9 MB olmalı' });
    const ext = m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg';
    const src = await storage.upload(['podcast', 'kukla-kafa-kaynak', `${i + 1}-${stamp()}.${ext}`].join('/'), buf, 'image/' + (ext === 'jpg' ? 'jpeg' : ext));
    kafaJob(i, src); send(res, 200, { ok: true });
  }, 'admin');
  on('GET', '/api/podcast/kukla/kafa/:i', async (req, res, { i }) => send(res, 200, KAFA.get(Math.round(+i)) || { status: 'none' }), 'admin');
  on('GET', '/api/podcast/kukla/heads', async (req, res) => {   // kayıtlı gerçek kafaların imzalı adresleri (editör önizlemesi)
    const s = await getSettings(); const out = {};
    for (const h of s.hosts) if (h.kukla && h.kukla.photo_head) out[h.kukla.photo_head.path] = await urlOf(h.kukla.photo_head.path);
    send(res, 200, out);
  }, 'admin');
  on('GET', '/api/podcast/kukla/ref/:i', async (req, res, { i }) => send(res, 200, REF.get(Math.round(+i)) || { status: 'none' }), 'admin');
  on('POST', '/api/podcast/projects/:id/kukla-bg', async (req, res, { id }) => {   // kukla videosu için kendi arka plan görseli
    const p = await one(id); if (!p) return send(res, 404, { error: 'Bulunamadı' });
    const b = await readBody(req, 12e6); const vo = (p.opts && p.opts.video) || {};
    if (b.remove) { if (vo.kukla_bg_path) storage.remove([vo.kukla_bg_path]).catch(() => {}); await set(id, { opts: { ...p.opts, video: { ...vo, kukla_bg_path: null } } }); return send(res, 200, { ok: true }); }
    const m = String(b.data || '').match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/); if (!m) return send(res, 400, { error: 'JPG, PNG ya da WEBP görsel yükleyin' });
    const buf = Buffer.from(m[2], 'base64'); if (buf.length > 9e6) return send(res, 400, { error: 'Görsel en fazla 9 MB olmalı' });
    const ext = m[1] === 'png' ? 'png' : m[1] === 'webp' ? 'webp' : 'jpg';
    const p_ = await storage.upload(['podcast', id, `kukla-arka-${stamp()}.${ext}`].join('/'), buf, 'image/' + (ext === 'jpg' ? 'jpeg' : ext));
    if (vo.kukla_bg_path) storage.remove([vo.kukla_bg_path]).catch(() => {});
    await set(id, { opts: { ...p.opts, video: { ...vo, kukla_bg_path: p_ } } }); send(res, 200, { ok: true, url: await urlOf(p_) });
  }, 'admin');
  on('GET', '/api/podcast/voices', async (req, res) => { try { send(res, 200, await listVoices()); } catch (e) { send(res, 500, { error: e.message }); } }, 'admin');
  on('POST', '/api/podcast/settings', async (req, res) => send(res, 200, { settings: await saveSettings(await readBody(req)) }), 'admin');
  on('POST', '/api/podcast/test-voice', async (req, res) => {   // seçilen sesin kısa örneği
    const b = await readBody(req); const s = await getSettings(); const h = s.hosts[Math.max(0, Math.min(s.hosts.length - 1, Math.round(+b.host || 0)))];
    const voice = String(b.voice_id || h.voice_id || ''); if (!voice) return send(res, 400, { error: 'Önce bir ses seçin' });
    try {
      const buf = await tts(speakText(`Merhaba, ben ${h.name}. Podcast'imize hoş geldiniz!`, [], s.model), voice, s, h.speed);
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': buf.length, 'Cache-Control': 'no-store' }); res.end(buf);
    } catch (e) { send(res, 500, { error: e.message }); }
  }, 'admin');
  on('GET', '/api/podcast/projects', async (req, res) => {
    const rows = await db.select(T, 'select=id,title,topic,stage,status,progress,error,audio,created_at,updated_at&order=created_at.desc&limit=200');
    send(res, 200, rows.map(r => ({ ...r, audio: r.audio && r.audio.path ? { sec: r.audio.sec } : null, stage_name: STAGES[r.stage] })));
  }, 'admin');
  on('POST', '/api/podcast/projects', async (req, res) => {
    const b = await readBody(req, 14e6); const s = await getSettings();
    const cast = (Array.isArray(b.cast) ? b.cast : [0, 1]).map(x => Math.round(+x)).filter((x, k, a) => s.hosts[x] && a.indexOf(x) === k);
    if (b.mode === 'ses') {   // ses kaydından: yazıya dökülür, ses olduğu gibi kullanılır (seslendirme yok)
      if (!cast.length) return send(res, 400, { error: 'Kayıttaki konuşmacı(lar)ı seçin' });
      if (!/^(r2:)?podcast\/ses\/[\w.-]+\.(mp3|wav|m4a|ogg|oga|opus|aac|flac|webm|mp4|mov)$/i.test(String(b.ses_path || ''))) return send(res, 400, { error: 'Ses yüklemesi geçersiz' });
      const title = String(b.topic || '').trim().slice(0, 160);
      const opts = { cast, roles: cleanRoles(b.roles, cast), format: 'sohbet', audience: 'genel', mode: 'ses', ses: { path: String(b.ses_path), name: String(b.ses_name || 'kayıt').slice(0, 120) }, show: String(b.show || s.show || '').slice(0, 80), episode: String(b.episode || '').slice(0, 20), web: false };
      const row = await db.insert(T, { topic: title || String(b.ses_name || 'Ses kaydı').slice(0, 160), title: title || null, opts, stage: 'voice' });
      start(row.id, sesStage, 'Ses kaydı işleniyor…');
      return send(res, 200, { id: row.id });
    }
    if (cast.length < (b.format === 'hikaye' || b.format === 'skec' ? 1 : 2)) return send(res, 400, { error: b.format === 'hikaye' || b.format === 'skec' ? 'Anlatıcıyı seçin' : 'En az iki konuşmacı seçin' });
    const roles = cleanRoles(b.roles, cast);
    let prev = null;
    if (b.prev_id) { const pp = await one(String(b.prev_id)).catch(() => null); if (pp && pp.script) prev = { id: pp.id, title: pp.script.title || pp.title, summary: pp.script.summary || '', next_hook: pp.script.next_hook || '' }; }
    const opts = { prev, next_topic: String(b.next_topic || '').trim().slice(0, 600), narr: [0.2, 0.25, 0.35, 0.5].includes(+b.narr) ? +b.narr : (b.format === 'tarih' ? 0.25 : 0), cast, roles, format: ['tarih', 'hikaye', 'skec'].includes(b.format) ? b.format : 'sohbet', lang: P.LANGS[b.lang] ? b.lang : 'tr', audience: P.AUD[b.audience] ? b.audience : 'genel', mode: b.mode === 'metin' ? 'metin' : 'konu', minutes: b.format === 'hikaye' || b.format === 'skec' ? clamp(b.minutes, 1, 10, 2) : clamp(b.minutes, 2, 40, 6), notes: String(b.notes || '').slice(0, 3000), web: b.web !== false, tags: !!b.tags, show: String(b.show || s.show || '').slice(0, 80), episode: String(b.episode || '').slice(0, 20) };
    if (opts.mode === 'metin') {
      const lines = P.parsePasted(b.text, s.hosts, cast);
      if (!lines.length) return send(res, 400, { error: 'Yapıştırılan metinde konuşma bulunamadı' });
      let script; try { script = P.normalize({ title: b.topic, lines }); } catch (e) { return send(res, 400, { error: e.message }); }
      const title = String(b.topic || '').trim().slice(0, 160) || lines[0].t.slice(0, 60);
      script.title = title;
      const row = await db.insert(T, { topic: title, title, opts, stage: 'review', script });
      return send(res, 200, { id: row.id });
    }
    if (b.yorum_path) { if (!/^(r2:)?podcast\/yorum\/[\w.-]+\.(mp4|mov|webm|m4v)$/i.test(String(b.yorum_path))) return send(res, 400, { error: 'Video yüklemesi geçersiz' }); opts.yorum = { path: String(b.yorum_path), name: String(b.yorum_name || 'video').slice(0, 120) }; }
    const srcs = SRC.cleanSources(b.sources); if (srcs.length) opts.sources = srcs;
    if (srcs.length && (!b.topic || String(b.topic).trim().length < 5)) b.topic = 'Kaynak belgeler: ' + srcs.map(x => x.name).join(', ');
    if (!b.topic || String(b.topic).trim().length < 5) return send(res, 400, { error: 'Konu en az birkaç kelime olmalı' });
    const row = await db.insert(T, { topic: String(b.topic).trim().slice(0, 600), title: String(b.topic).trim().slice(0, 100), opts, stage: 'script' });
    start(row.id, x => claudeScript(x), 'Claude senaryoyu hazırlıyor…');
    send(res, 200, { id: row.id });
  }, 'admin');
  on('GET', '/api/podcast/projects/:id', async (req, res, { id }) => { const p = await one(id); if (!p) return send(res, 404, { error: 'Bulunamadı' }); send(res, 200, await view(p)); }, 'admin');
  on('POST', '/api/podcast/projects/:id/action', async (req, res, { id }) => {
    const b = await readBody(req, 4e6); const p = await one(id);
    if (!p) return send(res, 404, { error: 'Bulunamadı' });
    if (p.status === 'working' && b.action !== 'delete') return send(res, 409, { error: 'Şu an çalışıyor, bitmesini bekleyin' });
    if (p.audio && p.audio.engine === 'kayit' && ['rescript', 'guclendir', 'naturalize', 'telaffuz', 'voice', 'line', 'roles'].includes(b.action) && !(b.action === 'roles' && !b.rewrite)) return send(res, 400, { error: 'Bu bölüm ses kaydından: ses olduğu gibi kullanılır, yeniden yazılıp seslendirilmez. Yazım ve konuşmacı düzeltmesi için metni düzenleyip kaydedin.' });
    switch (b.action) {
      case 'save': {   // kullanıcı senaryoyu düzenledi; değişmeyen satırların sesi korunur
        const sAll = await getSettings();
        let script; try { script = P.normalize({ ...p.script, ...b.script }, sAll.hosts.map((_, i) => i)); } catch (e) { return send(res, 400, { error: e.message }); }
        if (p.audio && p.audio.engine === 'kayit') {   // ses kaydı: yalnızca yazım ve konuşmacı düzeltilir, ses aynı kalır
          if (script.lines.length !== p.audio.timeline.length) return send(res, 400, { error: 'Ses kaydından gelen bölümde satır eklenip silinemez; yalnızca yazım ve konuşmacı düzeltilir (' + p.audio.timeline.length + ' satır)' });
          await set(id, { script: { ...script, verified: null, lex_words: [] }, title: script.title || p.title, audio: { ...p.audio, timeline: realign(p.audio.timeline, script.lines) }, status: 'idle', error: null });
          break;
        }
        script.verified = p.script && p.script.verified; script.lex_words = (p.script && p.script.lex_words) || [];
        const same = p.script && JSON.stringify([p.script.lines, p.script.lexicon || []]) === JSON.stringify([script.lines, script.lexicon]);
        await set(id, { script, title: script.title || p.title, stage: p.stage === 'done' && same ? 'done' : 'review', status: 'idle', error: null });
        break;
      }
      case 'guclendir': b.feedback = HK.GUCLENDIR + (b.extra ? '\nEk istek: ' + String(b.extra).slice(0, 500) : '');   // açılışı güçlendir + ama/bu yüzden + sade dil
      // fallthrough
      case 'rescript': {
        if (!String(b.feedback || '').trim()) return send(res, 400, { error: 'Ne değişsin, yazın' });
        await set(id, { stage: 'script' }); start(id, x => claudeScript(x, p.script, String(b.feedback).slice(0, 2000)), 'Claude senaryoyu düzeltiyor…'); break;
      }
      case 'naturalize': {   // mevcut senaryoyu (ör. yapıştırılan metni) doğal sohbete çevir
        if (!p.script) return send(res, 400, { error: 'Senaryo yok' });
        if (b.tags !== undefined) await set(id, { opts: { ...p.opts, tags: !!b.tags } });
        await set(id, { stage: 'script' }); start(id, x => claudeScript(x, p.script, P.NATURALIZE + (b.extra ? '\nEk istek: ' + String(b.extra).slice(0, 800) : ''), true), 'Claude konuşmayı doğal sohbete çeviriyor…'); break;
      }
      case 'yorum_segs': {   // video parçalarını düzenle
        const y = p.opts && p.opts.yorum; if (!y || !y.sec) return send(res, 400, { error: 'Bu bölümde yorumlanan video yok' });
        const segs = yorumSegs(b.segs, (p.script && p.script.lines.length) || 0, y.sec);
        await set(id, { opts: { ...p.opts, yorum: { ...y, segs } } }); return send(res, 200, { ok: true, segs });
      }
      case 'kukla_plan': {   // kullanıcı Claude'un seçtiği arka planları değiştirir (bölüm sınırları aynı kalır)
        const kp = p.video && p.video.kukla_plan; if (!kp) return send(res, 400, { error: 'Önce bir kez otomatik arka planla video oluşturun' });
        const bgs = Array.isArray(b.bgs) ? b.bgs : [];
        const libIds = new Set((await libGet()).map(l => 'lib:' + l.id));
        const segs = kp.segs.map((x, k) => ({ ...x, bg: K.BGS[bgs[k]] || libIds.has(bgs[k]) || (bgs[k] === 'gorsel' && p.opts.video && p.opts.video.kukla_bg_path) ? bgs[k] : x.bg }));
        await set(id, { video: { ...p.video, kukla_plan: { ...kp, segs } } }); return send(res, 200, { ok: true });
      }
      case 'video': {
        if (!p.audio || !p.audio.path) return send(res, 400, { error: 'Önce bölümü seslendirin' });
        const formats = (Array.isArray(b.formats) ? b.formats : ['yatay', 'dikey']).filter(f => ['yatay', 'dikey'].includes(f));
        const pv = (p.opts && p.opts.video) || {};
        const kf = b.kukla_format === 'dikey' || b.kukla_format === 'yatay' ? b.kukla_format : (pv.kukla_format || 'yatay'), km = b.kukla_mode === 'hikaye' ? 'hikaye' : b.kukla_mode === 'sohbet' ? 'sohbet' : (pv.kukla_mode || 'sohbet');
        await set(id, { opts: { ...p.opts, video: { kukla_tarz: b.kukla_tarz === undefined ? (pv.kukla_tarz || 'varsayilan') : (TZ.BY[b.kukla_tarz] && TZ.BY[b.kukla_tarz].kukla ? b.kukla_tarz : 'varsayilan'), kukla_cap: b.kukla_cap === 'kelime' ? 'kelime' : b.kukla_cap === 'cumle' ? 'cumle' : (pv.kukla_cap || (p.opts.format === 'skec' ? 'kelime' : 'cumle')), kukla_format: kf, kukla_mode: km, formats: b.theme === 'kukla' ? [kf] : formats.length ? formats : ['yatay', 'dikey'], images: b.images !== false, theme: b.theme === 'kukla' ? 'kukla' : P.THEMES[b.theme] ? b.theme : 'studyo', mode: b.mode === 'ucretli' && b.theme !== 'kukla' ? 'ucretli' : 'ucretsiz', kukla_bg: K.BGS[b.kukla_bg] || b.kukla_bg === 'otomatik' || /^lib:[a-z0-9]+$/.test(b.kukla_bg || '') ? b.kukla_bg : (pv.kukla_bg || 'atolye'), kukla_new: ['yok', 'ucretsiz', 'fal'].includes(b.kukla_new) ? b.kukla_new : (pv.kukla_new || 'ucretsiz'), kukla_bg_path: ['gorsel', 'otomatik'].includes(b.kukla_bg) ? (pv.kukla_bg_path || null) : null, captions: b.captions !== false } }, ...(b.replan ? { video: { ...(p.video || {}), sig: null, segments: null, kukla_story: null } } : {}) });
        if (b.theme === 'kukla' && b.kukla_bg === 'gorsel' && !pv.kukla_bg_path) return send(res, 400, { error: 'Önce arka plan görselini yükleyin' });
        if (b.mode === 'ucretli' && !images.enabled()) return send(res, 400, { error: 'Ücretli video için fal.ai anahtarı (FAL_KEY) tanımlı değil' });
        await set(id, { stage: 'video' }); start(id, videoStage, 'Video hazırlanıyor…'); break;
      }
      case 'roles': {   // panelden konuşmacı ve rol değişikliği; istenirse Claude senaryoyu yeni rollere göre yeniden yazar
        const sAll = await getSettings();
        const cast = (Array.isArray(b.cast) ? b.cast : castOf(p, sAll)).map(x => Math.round(+x)).filter((x, k, a) => sAll.hosts[x] && a.indexOf(x) === k);
        if (cast.length < 2) return send(res, 400, { error: 'En az iki konuşmacı seçin' });
        const opts = { ...p.opts, cast, roles: cleanRoles(b.roles, cast) }; await set(id, { opts });
        if (b.rewrite && p.script) { await set(id, { stage: 'script' }); start(id, x => claudeScript(x, p.script, 'Konuşmacılar ve rolleri değişti (yukarıdaki listeye bak). Bilgileri ve konuyu koruyarak senaryoyu YENİ konuşmacılara ve rollerine göre yeniden dağıt ve yaz: her konuşmacı rolüne uygun konuşsun, listede olmayan konuşmacı kalmasın.', true), 'Claude senaryoyu yeni rollere göre yazıyor…'); }
        break;
      }
      case 'telaffuz': if (!p.script) return send(res, 400, { error: 'Senaryo yok' }); start(id, lexStage, 'Telaffuz kontrolü başlıyor…'); break;
      case 'voice': if (!p.script) return send(res, 400, { error: 'Senaryo yok' }); await set(id, { stage: 'voice' }); start(id, x => voiceStage(x), 'Seslendirme başlıyor…'); break;
      case 'line': {   // tek satırı yeniden seslendir (aynı metin, yeni okuma)
        const i = Math.round(+b.i); if (!p.script || !(i >= 0 && i < p.script.lines.length)) return send(res, 400, { error: 'Geçersiz satır' });
        await set(id, { stage: 'voice' }); start(id, x => voiceStage(x, [i]), `${i + 1}. satır yeniden seslendiriliyor…`); break;
      }
      case 'retry': {
        const fn = { script: x => claudeScript(x), voice: x => p.opts && p.opts.mode === 'ses' ? sesStage(x) : voiceStage(x), video: x => videoStage(x) }[p.stage];
        if (!fn) return send(res, 400, { error: 'Bu aşamada tekrar denenecek iş yok' });
        start(id, fn, 'Yeniden deneniyor…'); break;
      }
      case 'delete': {
        const paths = [...Object.values((p.video && p.video.files) || {}).flatMap(x => [x.video, x.cover]).filter(Boolean), ...((p.video && p.video.segments) || []).map(x => x.img).filter(Boolean), ...((p.audio && p.audio.chunks) || []).map(c => c.path).filter(Boolean), ...((p.audio && p.audio.clips) || []).filter(Boolean).map(c => c.path), ...(p.audio && p.audio.path ? [p.audio.path] : [])];
        if (paths.length) await storage.remove(paths).catch(() => {});
        await db.remove(T, `id=eq.${q(id)}`);
        return send(res, 200, { ok: true });
      }
      default: return send(res, 400, { error: 'Bilinmeyen işlem' });
    }
    send(res, 200, { ok: true });
  }, 'admin');
  return { call };
};
module.exports.mp3 = { mp3Frames, stitch, mp3Sec, timeline, hasFF, decodePCM, trimPCM, mixEncode, levelPCM, chunkLines };
