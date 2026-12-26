// Eğitim videosu üretim platformu — bağımlılıksız Node sunucusu
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db, storage, q, R2, LOCAL } = require('./lib/supa');
const claude = require('./lib/claude');
const { TONES, voiceForTone } = require('./lib/tones');
const eleven = require('./lib/eleven');
const auth = require('./lib/auth');
const { pagesFor, sourcesBlock } = require('./lib/sources');
const quiz = require('./lib/quiz');
const pub = require('./lib/publish');
const audit = require('./lib/audit');
const images = require('./lib/images');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg', '.apk': 'application/vnd.android.package-archive' };
const publicBase = () => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, '');

/* ---------- yardımcılar ---------- */
function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
function readBody(req, limit = 2e6) {
  return new Promise((ok, no) => { let b = ''; req.setEncoding('utf8'); req.on('data', d => { b += d; if (b.length > limit) { no(new Error('İstek çok büyük')); req.destroy(); } }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { no(new Error('Geçersiz JSON')); } }); });
}
function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
const now = () => new Date().toISOString();
// Durum değişince öğretmene telefon bildirimi (onay bekleyen ya da biten işler)
const STATUS_PUSH = {
  content_review: ['İçerik hazır', 'onayınızı bekliyor. İnceleyip onaylayın.'],
  visuals_review: ['Görseller hazır', 'sahneleri çizildi, onayınızı bekliyor.'],
  delivered: ['Video hazır ✓', 'videosu tamamlandı. İzleyip paylaşabilirsiniz.'],
  failed: ['Bir sorun oluştu', 'hazırlanırken hata verdi. Sayfadan tekrar deneyebilirsiniz.'],
};
let PUSH = { notify: async () => 0 };
async function setStatus(id, status, extra = {}) {
  const r = await db.update('projects', `id=eq.${q(id)}`, { status, updated_at: now(), ...extra });
  const m = STATUS_PUSH[status];
  if (m && r && r.owner_id) PUSH.notify(r.owner_id, { title: m[0], body: `"${r.title}" ${m[1]}`, url: `/#/p/${id}`, tag: 'p-' + id }).catch(() => {});
  return r;
}
async function nextVersion(id, stage) { const v = await latest(id, stage); return (v ? v.version : 0) + 1; }
async function latest(id, stage) { return db.one('versions', `project_id=eq.${q(id)}&stage=eq.${stage}&order=version.desc`); }
async function logUsage(project_id, provider, units, note, detail) { try { await db.insert('usage', { project_id, provider, units, note, detail: detail || null }); } catch (e) { console.error('usage', e.message); } }
// Claude kullanımı: girdi/çıktı/önbellek ayrı tutulur (maliyet raporu için); CLI'nin bildirdiği dolar karşılığı da saklanır
function logClaude(project_id, usages, note) {
  const list = [].concat(usages || []).filter(Boolean);
  const d = { model: claude.MODEL(), in: 0, out: 0, cw: 0, cr: 0, cli_usd: 0 };
  for (const u of list) { d.in += u.input_tokens || 0; d.out += u.output_tokens || 0; d.cw += u.cache_creation_input_tokens || 0; d.cr += u.cache_read_input_tokens || 0; d.cli_usd += +u.cost_usd || 0; }
  if (!d.cli_usd) delete d.cli_usd;
  return logUsage(project_id, 'claude', d.in + d.out, note, d);
}

// Arka plan işi: hata olursa proje "failed" olur, hangi adımda kaldığı saklanır
// Adımlar projects.pending'e yazılır; sunucu yeniden başlarsa kaldığı yerden sürdürülür
const STEPS = { content: (id, fb) => runContent(id, fb), visuals: (id, k, fb, fixes) => runVisuals(id, k, fb, fixes), voice: id => runVoiceAndRender(id), render: (id, fmt) => startRender(id, fmt) };
const RUNNING = new Set();
function background(id, stage, args = []) {
  RUNNING.add(id);
  (async () => {
    await db.update('projects', `id=eq.${q(id)}`, { pending: { stage, args } });
    await STEPS[stage](id, ...args);
    await db.update('projects', `id=eq.${q(id)}`, { pending: null });
  })().catch(async e => { console.error(stage, e); await setStatus(id, 'failed', { error: `${stage}|${e.message}`.slice(0, 900), pending: null }).catch(() => {}); })
    .finally(() => RUNNING.delete(id));
}
// Aynı projede ikinci bir adımın başlamasını ve yanlış aşamada onay/düzeltmeyi engeller
async function guard(res, id, allowed, lock = true) {
  const p = await db.one('projects', `id=eq.${q(id)}&select=status`);
  if (!p) { send(res, 404, { error: 'Bulunamadı' }); return false; }
  if (RUNNING.has(id) || !allowed.includes(p.status)) { send(res, 409, { error: 'Bu proje şu an başka bir adımı işliyor. Sayfayı yenileyip bekleyin.' }); return false; }
  if (lock) RUNNING.add(id); // background() başlayana kadar ikinci isteği engelle
  return true;
}
// İlk yönetici: kullanıcı adı "yonetici", şifre APP_PASSWORD (girişten sonra değiştirilmeli)
async function seedAdmin() {
  if (await db.one('users', 'role=eq.admin&select=id')) return;
  if (!process.env.APP_PASSWORD) return console.log('Yönetici oluşturulamadı: APP_PASSWORD yok');
  await db.insert('users', { email: 'yonetici', name: 'Yönetici', role: 'admin', status: 'active', slug: 'yonetici', pass_hash: auth.hashPassword(process.env.APP_PASSWORD) });
  console.log('Yönetici hesabı oluşturuldu: yonetici');
}
async function resumeQuiz() {
  const rows = await db.select('projects', 'select=id,quiz_feedback&quiz_status=eq.generating');
  rows.forEach(r => { console.log('Sorular sürdürülüyor:', r.id); runQuizBg(r.id, r.quiz_feedback || null); });
}
async function resumePending() {
  const rows = await db.select('projects', 'select=id,status,pending&pending=not.is.null&status=in.(content_generating,visuals_generating,voicing)');
  for (const p of rows) { if (STEPS[p.pending.stage]) { console.log('Sürdürülüyor:', p.id, p.pending.stage); background(p.id, p.pending.stage, p.pending.args || []); } }
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; }

/* ---------- GitHub Actions ---------- */
async function dispatch(workflow, inputs) {
  const repo = process.env.GITHUB_REPO || 'onurcoskun616/egitimapi';
  if (!process.env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN tanımlı değil');
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'egitimapi' },
    body: JSON.stringify({ ref: process.env.GITHUB_REF || 'main', inputs: { ...inputs, api_base: publicBase() } }),
  });
  if (r.status !== 204) throw new Error('GitHub iş başlatılamadı: ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
// Claude isteklerini abonelikle çalışan generate.yml'e gönderir ve sonucu bekler
const ctxFor = (projectId, kind) => ({
  async viaActions(items, model, opts = {}) {
    model = require('./lib/model').model(model);   // her zaman en güncel Opus (abonelikle, GitHub Actions)
    // Aynı istem için bekleyen ya da biten görev varsa yeniden çalıştırma, onu kullan
    const key = canon(items);
    const open = await db.select('gen_tasks', `select=id,items,status,created_at&project_id=${projectId ? 'eq.' + q(projectId) : 'is.null'}&kind=eq.${kind}&consumed=is.false&status=in.(queued,running,done)&order=created_at.desc&limit=5`);
    let task = open.find(t => canon(t.items) === key && Date.now() - new Date(t.created_at) < (opts.timeoutMin || 45) * 60 * 1000);
    if (!task) {
      const token = crypto.randomBytes(24).toString('hex');
      task = await db.insert('gen_tasks', { project_id: projectId, kind, items, model, token });
      try { await dispatch('generate.yml', { task_id: task.id, token }); }
      catch (e) { await db.update('gen_tasks', `id=eq.${task.id}`, { status: 'failed', error: e.message.slice(0, 500), consumed: true }).catch(() => {}); throw e; }
    } else {
      console.log('Var olan Claude görevi kullanılıyor:', task.id);
      // Hiç başlamamış (örn. önceki başlatma hata verdiyse) görevi GitHub'da yeniden başlat
      if (task.status === 'queued' && Date.now() - new Date(task.created_at) > 2 * 60 * 1000) {
        const full = await db.one('gen_tasks', `id=eq.${task.id}&select=token`);
        await dispatch('generate.yml', { task_id: task.id, token: full.token });
        await db.update('gen_tasks', `id=eq.${task.id}`, { created_at: now() });
        task.created_at = now();
      }
    }
    const limitMin = opts.timeoutMin || 45;
    const deadline = new Date(task.created_at || Date.now()).getTime() + limitMin * 60 * 1000;
    while (Date.now() < deadline) {
      const t = await db.one('gen_tasks', `id=eq.${task.id}&select=status,results,error,progress`);
      if (opts.onProgress) try { opts.onProgress({ durum: t.status, bas: task.created_at, ...(t.progress || {}) }); } catch { }
      if (t.status === 'done') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); return t.results; }
      if (t.status === 'failed') { await db.update('gen_tasks', `id=eq.${task.id}`, { consumed: true }); throw new Error('Claude (GitHub Actions): ' + (t.error || 'bilinmeyen hata')); }
      await sleep(4000);
    }
    throw new Error(`Claude yanıtı ${limitMin} dakikada gelmedi`);
  },
});

/* ---------- üretim adımları ---------- */
async function runContent(id, feedback) {
  const p = await db.one('projects', `id=eq.${q(id)}`);
  if (p.visual_style === 'hikaye' && p.style_opts && p.style_opts.series_id) { const ser = await db.one('story_series', `id=eq.${q(p.style_opts.series_id)}&select=bible`); p.story_bible = ser && ser.bible; }
  const prev = feedback ? await latest(id, 'content') : null;
  await setStatus(id, 'content_generating', { error: null });
  const { data, usage } = await claude.generateContent(p, prev && prev.data, feedback, ctxFor(id, 'content'), await loadSources(id));
  await logClaude(id, usage, 'content');
  await db.insert('versions', { project_id: id, stage: 'content', version: await nextVersion(id, 'content'), data, feedback: feedback || null });
  await setStatus(id, 'content_review');
}

async function loadSources(id) { return db.select('project_sources', `project_id=eq.${q(id)}&select=name,pages&order=created_at.asc`); }

// fixes: [{k, note}] → yalnızca bu sahneleri notlarıyla yeniden çizer (denetim önerileri)
async function runVisuals(id, onlyK, feedback, fixes) {
  const content = await latest(id, 'content');
  const prevV = await latest(id, 'visuals');
  await setStatus(id, 'visuals_generating', { error: null });
  const topic = content.data.topic;
  const pst = await db.one('projects', `id=eq.${q(id)}&select=visual_style,format,style_opts`);
  if (pst && pst.visual_style === 'mek3d') {   // 3B mekanizma: sahne kodu yok; içerik aynen görsel sürümü olur, ses ve video hemen üretilir
    await db.insert('versions', { project_id: id, stage: 'visuals', version: await nextVersion(id, 'visuals'), data: { topic, rig: content.data.rig, duzenek: content.data.duzenek || null, scenes: content.data.scenes.map(s => ({ ...s })) }, feedback: null, approved_at: now() });
    return runVoiceAndRender(id);
  }
  if (pst && pst.visual_style === 'masal') {   // kıssa/çizgi film: Claude karakter, mekân ve sahne tasarımını çizip bakarak yapar (GitHub Actions)
    const MSP = require('./lib/masal-prompts');
    const sc = { title: content.data.title, karakterler: content.data.karakterler || [], mekanlar: content.data.mekanlar || [], scenes: content.data.scenes.map(s => ({ say: s.cap.join(' '), mekan: s.mekan, kimler: s.kimler || [], ne: s.title, konusan: s.konusan || '' })) };
    const onceki = feedback && prevV && prevV.data.masal ? prevV.data.masal : null;
    const [r] = await ctxFor(id, 'visuals').viaActions([{ system: MSP.tasarimSystem(), user: MSP.tasarimUser(sc, feedback), masal: MSP.tasarimGirdi(sc, feedback, onceki, [], (pst.format === 'yatay') ? 'yatay' : 'dikey'), max_turns: 120, timeout_min: 85 }], process.env.CLAUDE_MODEL || undefined, { timeoutMin: 95 });
    if (!r || r.error) throw new Error('Çizim tasarımı: ' + ((r && r.error) || 'yanıt yok'));
    if (r.usage) await logClaude(id, [r.usage], 'masal tasarım').catch(() => {});
    const masal = MSP.tasarimNormalize(claude.extractJson(r.text), sc);
    await db.insert('versions', { project_id: id, stage: 'visuals', version: await nextVersion(id, 'visuals'), data: { topic, title: content.data.title || null, masal, music: content.data.music || null, scenes: content.data.scenes.map(s => ({ ...s })) }, feedback: feedback || null });
    return setStatus(id, 'visuals_review');
  }
  if (pst && pst.visual_style === 'sinema') return runCineVisuals(id, content, prevV, onlyK, feedback, pst.format || 'dikey');
  const sopts = { style: (pst && pst.visual_style) || 'teknik', anchor: content.data.anchor || null, cast: content.data.cast || null, bible: content.data.bible || null, methods: content.data.methods || null, presenter: ((pst && pst.style_opts) || {}).presenter || null };
  const desc = s => s ? `${s.title} — ${(s.visual && s.visual.subject) || ''} ${(s.visual && s.visual.animation) || ''}`.slice(0, 400) : null;
  const near = (list, k) => { const i = list.findIndex(x => x.k === k); return { prev: desc(list[i - 1]), next: desc(list[i + 1]) }; };
  const sources = await loadSources(id);
  const srcOf = s => pagesFor(sources, s.src);
  let scenes, changed = null, label = feedback || null;
  const ctx = ctxFor(id, 'visuals');
  const fixList = Array.isArray(fixes) && prevV ? fixes.filter(f => f && f.k && f.note) : [];
  if (fixList.length) {
    scenes = prevV.data.scenes.map(s => ({ ...s }));
    const targets = fixList.map(f => ({ f, s: scenes.find(x => x.k === f.k) })).filter(x => x.s);
    const res = await claude.generateSceneCodes(targets.map(({ f, s }) => ({ scene: strip(s), feedback: f.note, prevCode: s.code, srcText: srcOf(s), ...near(scenes, s.k) })), topic, ctx, sopts);
    targets.forEach(({ s }, i) => { s.code = res[i].code; });
    await logClaude(id, res.map(r => r.usage), 'denetim düzeltmesi');
    changed = targets.map(x => x.s.k); label = `[denetim önerisi: ${changed.join(', ')}]`;
  } else if (onlyK && prevV) {
    scenes = prevV.data.scenes.map(s => ({ ...s }));
    const s = scenes.find(x => x.k === onlyK);
    const [r] = await claude.generateSceneCodes([{ scene: strip(s), feedback, prevCode: s.code, srcText: srcOf(s), ...near(scenes, s.k) }], topic, ctx, sopts);
    s.code = r.code; await logClaude(id, r.usage, 'scene ' + onlyK);
    changed = [onlyK]; label = `[${onlyK}] ${feedback}`;
  } else {
    const jobs = content.data.scenes.map(s => ({ scene: s, feedback, srcText: srcOf(s), prevCode: prevV && feedback ? (prevV.data.scenes.find(x => x.k === s.k) || {}).code : null }));
    jobs.forEach((j, i) => { j.prev = desc(content.data.scenes[i - 1]); j.next = desc(content.data.scenes[i + 1]); });
    const res = await claude.generateSceneCodes(jobs, topic, ctx, sopts);
    await logClaude(id, res.map(r => r.usage), 'scenes');
    scenes = content.data.scenes.map((s, i) => ({ ...s, code: res[i].code }));
  }
  const extra = sopts.style === 'fikra' ? { title: content.data.title || null, hook: content.data.hook || null, moral: content.data.moral || null, cast: content.data.cast || [] } : sopts.style === 'pastel' ? { title: content.data.title || null, ask: content.data.ask || null, methods: content.data.methods || null } : sopts.style === 'hikaye' ? { title: content.data.title || null, next: content.data.next || null } : sopts.style === 'nasil' ? { title: content.data.title || null } : sopts.style === 'tarih' ? { cast: content.data.cast || [], next: content.data.next || null, ask: content.data.ask || null } : sopts.style === 'deney' ? { note: content.data.note || null, next: content.data.next || null, ask: content.data.ask || null, anchor: content.data.anchor || null } : {};
  const v = await db.insert('versions', { project_id: id, stage: 'visuals', version: await nextVersion(id, 'visuals'), data: { topic, scenes, ...extra }, feedback: label });
  await setStatus(id, 'visuals_review');
  startAudit(id, v, changed, prevV).catch(e => console.error('denetim', e));
}

// Sinematik stil: sahne kodu yerine her sahne için gerçekçi görsel üretilir (fal.ai); yazı ve efektleri motor çizer
async function runCineVisuals(id, content, prevV, onlyK, feedback, format) {
  if (!images.enabled()) throw new Error("Sinematik stil için görsel servisi bağlı değil: Render'da FAL_KEY ortam değişkenini tanımlayın.");
  const d = content.data, look = d.look || '', ctx = ctxFor(id, 'visuals');
  let scenes, targets, label = feedback || null;
  if (onlyK && prevV) {
    scenes = prevV.data.scenes.map(s => ({ ...s }));
    const t = scenes.find(x => x.k === onlyK); if (!t) throw new Error('Sahne bulunamadı');
    if (feedback) { const r = await claude.reviseImagePrompt(t, look, feedback, ctx); t.img = r.img; t.img2 = r.img2; await logClaude(id, r.usage, 'scene ' + onlyK); }
    targets = [t]; label = `[${onlyK}] ${feedback || 'yeniden üretildi'}`;
  } else {
    // içerik onayından gelen alanlar esas; önceki görseller (aynı tarif) yeniden kullanılır, yalnızca değişenler üretilir
    scenes = d.scenes.map(s => ({ ...s }));
    const old = prevV && !feedback ? Object.fromEntries(prevV.data.scenes.map(s => [s.k, s])) : {};
    targets = scenes.filter(s => { const o = old[s.k]; if (o && o.img === s.img && o.img2 === s.img2 && o.img_path && prevV.data.format === format) { s.img_path = o.img_path; s.img2_path = o.img2_path || null; return false; } return true; });
  }
  const ver = await nextVersion(id, 'visuals');
  let usd = 0, done = 0; const warn = [];
  const seedOf = k => (parseInt(crypto.createHash('md5').update(id + ':' + k + ':' + ver).digest('hex').slice(0, 7), 16));
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(3, targets.length) }, async () => {
    while (i < targets.length) {
      const s = targets[i++];
      const r = await images.sceneImages(s, look, format, seedOf(s.k));
      const base = `images/${id}/${s.k}-v${ver}`;
      await storage.upload(base + '.jpg', r.main.buf, 'image/jpeg'); s.img_path = base + '.jpg';
      if (r.after) { await storage.upload(base + 'b.jpg', r.after.buf, 'image/jpeg'); s.img2_path = base + 'b.jpg'; } else s.img2_path = null;
      if (r.afterError) warn.push(`${s.k}. sahnedeki değişim görseli üretilemedi: ${r.afterError}`);
      usd += r.usd; done++;
    }
  }));
  if (targets.length) await logUsage(id, 'fal', targets.length, onlyK ? 'görsel ' + onlyK : 'görseller', { usd: +usd.toFixed(4), scenes: targets.map(s => s.k) });
  await db.insert('versions', { project_id: id, stage: 'visuals', version: ver, data: { topic: d.topic, look, hud: d.hud || null, motif: d.motif || null, format, scenes }, feedback: label });
  await setStatus(id, 'visuals_review', warn.length ? { error: warn.join(' ').slice(0, 600) } : {});
}

/* ---------- teknik denetim ---------- */
async function startAudit(id, v, ks, prevV) {
  if (!v || !v.id) v = await latest(id, 'visuals');
  const sources = await loadSources(id);
  const carried = {};
  if (ks && prevV && prevV.audit && prevV.audit.scenes) for (const [k, r] of Object.entries(prevV.audit.scenes)) if (!ks.includes(k)) carried[k] = r;
  const scenes = v.data.scenes.filter(s => !ks || ks.includes(s.k));
  if (!scenes.length) return;
  const items = scenes.map(s => ({ k: s.k, user: audit.auditPrompt(s, v.data.topic, pagesFor(sources, s.src)) }));
  try {
    const token = crypto.randomBytes(24).toString('hex');
    const task = await db.insert('gen_tasks', { project_id: id, kind: 'audit', items, model: claude.MODEL(), token, meta: { version_id: v.id } });
    await db.update('versions', `id=eq.${v.id}`, { audit: { status: 'running', task_id: task.id, total: scenes.length, scenes: carried, started_at: now() } });
    await dispatch('audit.yml', { task_id: task.id, token });
  } catch (e) {
    await db.update('versions', `id=eq.${v.id}`, { audit: { status: 'failed', error: e.message, scenes: carried } });
  }
}

const strip = s => { const { code, ...rest } = s; return rest; };

async function runVoiceAndRender(id) {
  const p = await db.one('projects', `id=eq.${q(id)}`);
  const vis = await latest(id, 'visuals');
  await setStatus(id, 'voicing', { error: null });
  const { text, marks } = eleven.buildScript(vis.data.scenes);
  const voice = p.voice_id || voiceForTone(p.tone) || process.env.ELEVENLABS_VOICE_ID;
  if (!voice) throw new Error('ElevenLabs ses kimliği (ELEVENLABS_VOICE_ID) tanımlı değil');
  const speed = +process.env.ELEVENLABS_SPEED || 1, pace = PACE[p.speech_rate] || PACE.normal;
  const { audio, alignment } = await eleven.tts(text, voice, speed);
  await logUsage(id, 'elevenlabs', text.length, 'tts', { voice, speed, pace: p.speech_rate || 'normal', seconds: +(alignment.character_end_times_seconds.at(-1) || 0).toFixed(1) });
  const audioPath = `audio/${id}/${Date.now()}.mp3`;
  const audioKey = await storage.upload(audioPath, audio, 'audio/mpeg');
  const tm = eleven.timings(vis.data.scenes, marks, alignment, pace);
  let music_path = null;
  if (p.visual_style === 'masal' && (p.style_opts || {}).music !== false && process.env.ELEVENLABS_API_KEY) {   // kıssa: fon müziği (ElevenLabs Music)
    try {
      const r = await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: vis.data.music || 'gentle emotional storytelling piano and soft strings, instrumental', music_length_ms: Math.max(10000, Math.min(300000, Math.round((tm.end + 5) * 1000))), force_instrumental: true }) });
      if (!r.ok) throw new Error('HTTP ' + r.status); music_path = await storage.upload(`audio/${id}/muzik-${Date.now()}.mp3`, Buffer.from(await r.arrayBuffer()), 'audio/mpeg');
    } catch (e) { console.error('Kıssa müziği üretilemedi:', e.message); }
  }
  await db.insert('audio_tracks', { project_id: id, path: audioKey, alignment: { timings: tm.timings, cuts: tm.cuts, visuals_version: vis.version, ...(music_path ? { music_path } : {}) }, duration_s: +tm.end.toFixed(3) });
  await startRender(id);
}

// Anlatım temposu: ses doğal hızda (1.0) üretilir, cümle ve sahne aralarına sessizlik eklenir.
// ElevenLabs'te hızı düşürmek sesi yankılı/boğuk yapıyordu. Ölçüm: 1.0'da ~13,5 harf/sn;
// normal tempoda cümle arası 0,45 sn ile etkin hız ~12 harf/sn.
const PACE = { yavas: { sent: 0.8, scene: 1.2 }, normal: { sent: 0.45, scene: 0.8 }, hizli: { sent: 0.15, scene: 0.4 } };
const SPEEDS = PACE;
const FORMATS = { dikey: 'Dikey 9:16 (1080×1920)', yatay: 'Yatay 16:9 (1920×1080)', kare: 'Kare 1:1 (1080×1080)', dikey45: 'Dikey 4:5 (1080×1350)' };
async function startRender(id, format) {
  const token = crypto.randomBytes(24).toString('hex');
  if (!FORMATS[format]) { const p = await db.one('projects', `id=eq.${q(id)}&select=format`); format = (p && FORMATS[p.format]) ? p.format : 'dikey'; }
  const job = await db.insert('render_jobs', { project_id: id, token, status: 'queued', format });
  await setStatus(id, 'rendering', { error: null });
  // 3B mekanizma yavaş çizilir: kareler birden çok GitHub makinesine bölünür (her ~40 sn video bir makine, en fazla 12)
  const ps = await db.one('projects', `id=eq.${q(id)}&select=visual_style`); let shards = '';
  if (ps && ps.visual_style === 'mek3d') { const a = await db.one('audio_tracks', `project_id=eq.${q(id)}&order=created_at.desc&select=duration_s`); const n = Math.max(2, Math.min(12, Math.ceil(((a && +a.duration_s) || 90) / 40))); shards = Array.from({ length: n }, (_, i) => i).join(','); }
  await dispatch('render.yml', shards ? { job_id: job.id, token, shards } : { job_id: job.id, token });
}

/* ---------- etkileşimli ders soruları ---------- */
const QUIZ_RUNNING = new Set();
function runQuizBg(id, feedback) {
  if (QUIZ_RUNNING.has(id)) return; QUIZ_RUNNING.add(id);
  runQuiz(id, feedback).catch(async e => { console.error('quiz', e); await db.update('projects', `id=eq.${q(id)}`, { quiz_status: 'failed', quiz_error: e.message.slice(0, 600) }).catch(() => {}); }).finally(() => QUIZ_RUNNING.delete(id));
}
async function runQuiz(id, feedback) {
  const p = await db.one('projects', `id=eq.${q(id)}`);
  const content = await latest(id, 'content'); if (!content) throw new Error('İçerik yok');
  const prev = feedback ? await latest(id, 'quiz') : null;
  await db.update('projects', `id=eq.${q(id)}`, { quiz_status: 'generating', quiz_error: null, quiz_feedback: feedback || null });
  const scenes = content.data.scenes;
  const user = quiz.quizPrompt(p, scenes, sourcesBlock(await loadSources(id)).slice(0, 60000), prev && prev.data, feedback);
  const [r] = await claude.complete([{ system: quiz.QUIZ_SYSTEM, user, max: 12000 }], ctxFor(id, 'quiz'));
  if (!r || r.error) throw new Error((r && r.error) || 'yanıt yok');
  const data = quiz.validate(claude.extractJson(r.text), scenes);
  await logClaude(id, r.usage, 'quiz');
  await db.insert('versions', { project_id: id, stage: 'quiz', version: await nextVersion(id, 'quiz'), data, feedback: feedback || null });
  await db.update('projects', `id=eq.${q(id)}`, { quiz_status: 'ready', quiz_feedback: null });
}
// Öğrencinin elle yazacağı ders kodu: 6 karakter, karışmayan harf/rakamlar (0/O, 1/I yok)
const CODE_ABC = 'ABCDEFGHJKLMNPRSTUVYZ23456789';
/* ---------- yayına hazırlık ---------- */
async function timelineFor(id) {
  const vis = await latest(id, 'visuals'); if (!vis) return null;
  const a = await db.one('audio_tracks', `project_id=eq.${q(id)}&order=created_at.desc&select=alignment`);
  return pub.timeline(vis.data.scenes, a && a.alignment && a.alignment.timings);
}
const PUB_RUNNING = new Set();
function runPublishBg(id, feedback) {
  if (PUB_RUNNING.has(id)) return; PUB_RUNNING.add(id);
  (async () => {
    const p = await db.one('projects', `id=eq.${q(id)}`);
    await db.update('projects', `id=eq.${q(id)}`, { publish_status: 'generating', publish_error: null });
    const vis = await latest(id, 'visuals'); const tl = await timelineFor(id); const qv = await latest(id, 'quiz');
    let user = pub.publishPrompt(p, vis.data.scenes, qv && qv.data.kazanimlar, pub.chapters(tl));
    if (feedback && p.publish_meta) user += `\nÖnceki metinler:\n${JSON.stringify(p.publish_meta)}\nDüzeltme isteği: ${feedback}\nİsteği uygula, tam JSON'u yeniden ver.`;
    const [r] = await claude.complete([{ system: pub.PUBLISH_SYSTEM, user, max: 4000 }], ctxFor(id, 'publish'));
    if (!r || r.error) throw new Error((r && r.error) || 'yanıt yok');
    const m = claude.extractJson(r.text); const arr = v => (Array.isArray(v) ? v : []).map(x => String(x).slice(0, 60)).slice(0, 20);
    const meta = { youtube_title: String(m.youtube_title || p.title).slice(0, 100), youtube_description: String(m.youtube_description || '').slice(0, 3000), tags: arr(m.tags), hashtags: arr(m.hashtags).map(h => h.startsWith('#') ? h : '#' + h), social_caption: String(m.social_caption || '').slice(0, 1500), cover_title: String(m.cover_title || p.title).slice(0, 40), cover_sub: String(m.cover_sub || '').slice(0, 50) };
    await db.update('projects', `id=eq.${q(id)}`, { publish_status: 'ready', publish_meta: meta });
  })().catch(async e => { console.error('publish', e); await db.update('projects', `id=eq.${q(id)}`, { publish_status: 'failed', publish_error: e.message.slice(0, 600) }).catch(() => {}); }).finally(() => PUB_RUNNING.delete(id));
}

const shortId = () => Array.from(crypto.randomBytes(6), b => CODE_ABC[b % CODE_ABC.length]).join('');

async function bundleFor(id, withAudio, format, versionId) {
  const p = await db.one('projects', `id=eq.${q(id)}`);
  const vis = versionId ? await db.one('versions', `id=eq.${q(versionId)}`) : await latest(id, 'visuals');
  if (!vis) return null;
  const cine = p.visual_style === 'sinema';
  const scenes = await Promise.all(vis.data.scenes.map(async s => p.visual_style === 'mek3d' || p.visual_style === 'masal' ? (({ visual, ...r }) => r)(s) : cine
    ? { k: s.k, ch: s.ch, title: s.title, cap: s.cap, role: s.role, hook: s.hook, hl: s.hl, card: s.card, count: s.count, answer: s.answer, cta: s.cta, cam: s.cam, fx: s.fx, img2_at: s.img2_at,
        img: s.img_path ? await thumbUrl(s.img_path) : null, img2: s.img2_path ? await thumbUrl(s.img2_path) : null }
    : p.visual_style === 'hikaye' ? { k: s.k, ch: s.ch, title: s.title, cap: s.cap, em: s.em, bg: s.bg, code: s.code }
    : p.visual_style === 'fikra' ? { k: s.k, ch: s.ch, title: s.title, cap: s.cap, who: s.who || [], room: s.room, flash: !!s.flash, items: s.items || [], newItem: !!s.newItem, newAt: s.newAt || 0, code: s.code }
    : p.visual_style === 'pastel' ? { k: s.k, ch: s.ch, title: s.title, cap: s.cap, step: s.step || null, chips: s.chips || [], code: s.code }
    : p.visual_style === 'nasil' ? { k: s.k, ch: s.ch, title: s.title, cap: s.cap, hl: s.hl, meter: s.meter, stick: s.stick, label: s.label, code: s.code }
    : p.visual_style === 'tarih' ? { k: s.k, ch: s.ch, title: s.title, cap: s.cap, head: s.head, hl: s.hl, bg: s.bg, era: s.era, code: s.code }
    : p.visual_style === 'deney' ? { k: s.k, ch: s.ch, title: s.title, cap: s.cap, hl: s.hl, meter: s.meter, bg: s.bg, count: s.count, answer: s.answer, date: s.date, fx: s.fx, water: s.water, dark: s.dark, code: s.code }
    : { k: s.k, ch: s.ch, title: s.title, cap: s.cap, big: s.big, tag: s.tag, warn: s.warn, kw: s.kw, label: s.label, code: s.code }));
  const b = { topic: vis.data.topic || p.title, brand: 'NASIL ÇALIŞIR', format: format || p.format || 'dikey', style: p.visual_style || 'teknik', scenes };
  const lg = (await projectLogo(p)).effective; if (lg && lg.path) b.logo = { url: await thumbUrl(lg.path), pos: lg.pos || 'tr', size: lg.size || .14, opacity: lg.opacity != null ? lg.opacity : .9 };
  if (cine) b.hud = vis.data.hud || null;
  if (p.visual_style === 'mek3d') { b.rig = vis.data.rig || 'motor'; if (vis.data.duzenek) b.duzenek = vis.data.duzenek; }
  if (p.visual_style === 'masal') { const so = p.style_opts || {}; b.masal = vis.data.masal; b.title = vis.data.title || p.title; b.handle = so.handle || ''; b.series = so.series || ''; }
  if (p.visual_style === 'hikaye') { const so = p.style_opts || {}; const ep = +so.episode || 1; b.series = so.series || p.title; b.episodeLabel = `Bölüm ${ep}`; b.nextLabel = `Bölüm ${ep + 1}`; b.next = vis.data.next || null; }
  if (p.visual_style === 'fikra') { const so = p.style_opts || {}; b.title = vis.data.title || p.title; b.hook = so.hook === false ? null : (vis.data.hook || null); b.moral = so.moral === false ? null : (vis.data.moral || null); b.cast = vis.data.cast || []; }
  if (p.visual_style === 'pastel') { const so = p.style_opts || {}; b.title = vis.data.title || p.title; b.badge = so.label === '' ? '' : `${so.label || 'Gün'} ${+so.episode || 1}`; b.ask = vis.data.ask || null; b.presenter = so.presenter === 'f' ? 'f' : 'm'; }
  if (p.visual_style === 'nasil') { const so = p.style_opts || {}; b.title = vis.data.title || p.title; b.handle = so.handle || null; b.cta = so.cta === '' ? null : (so.cta || 'Arkadaşına gönder'); }
  if (p.visual_style === 'tarih') { const so = p.style_opts || {}; b.cast = vis.data.cast || []; b.series = so.series || null; b.episode = so.episode || null; b.next = vis.data.next || so.next || null; b.ask = vis.data.ask || null; }
  if (p.visual_style === 'deney') { const so = p.style_opts || {}; b.series = so.series === '' ? null : (so.series || 'Ya Olsaydı'); b.next = so.next || vis.data.next || null; b.note = vis.data.note || null; b.ask = vis.data.ask || null; }
  if (withAudio) {
    const a = await db.one('audio_tracks', `project_id=eq.${q(id)}&order=created_at.desc`);
    if (a) { (a.alignment.timings || []).forEach((t, i) => scenes[i] && Object.assign(scenes[i], t)); b.audioUrl = await storage.signedUrl(a.path, 4 * 3600); if (a.alignment.music_path) b.musicUrl = await storage.signedUrl(a.alignment.music_path, 4 * 3600); b.audioDuration = a.duration_s; if (a.alignment.cuts && a.alignment.cuts.length) b.audioCuts = a.alignment.cuts; }
  }
  return b;
}

/* ---------- yönlendirme ---------- */
const routes = [];
// erişim: 'public' | 'user' | 'student' | 'teacher' (öğretmen ya da yönetici) | 'admin'; true → public, varsayılan teacher
const on = (method, pattern, handler, access = 'teacher') => routes.push({ method, re: new RegExp('^' + pattern.replace(/\./g, '\\.').replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler, access: access === true ? 'public' : access });
const cookie = (token, maxAge) => `sid=${token}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax${publicBase().startsWith('https') ? '; Secure' : ''}`;
const isAdmin = u => u && u.role === 'admin';
const ipOf = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
async function activeLimits(user) {
  if (isAdmin(user)) return { plan: 'yönetici', limits: { videos_per_month: 1e6, max_seconds: 300, students: 1e6, sell_courses: true } };
  const sub = await db.one('subscriptions', `user_id=eq.${q(user.id)}&status=in.(active,trialing)&order=created_at.desc&select=id,status,current_period_end,plan_id`);
  if (!sub || (sub.current_period_end && new Date(sub.current_period_end) < new Date())) return null;
  const plan = await db.one('plans', `id=eq.${q(sub.plan_id)}`); return plan ? { plan: plan.name, code: plan.code, limits: plan.limits, until: sub.current_period_end } : null;
}
async function monthUsage(userId) {
  const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0);
  const rows = await db.select('projects', `owner_id=eq.${q(userId)}&created_at=gte.${start.toISOString()}&select=id`); return rows.length;
}

// Kapak görseli için imzalı adres (5 saat önbellek)
const THUMBS = new Map();
async function thumbUrl(p) {
  const c = THUMBS.get(p); if (c && c.exp > Date.now()) return c.url;
  try { const url = await storage.signedUrl(p, 6 * 3600); THUMBS.set(p, { url, exp: Date.now() + 5 * 3600e3 }); return url; } catch { return null; }
}
const MARKET = { on, db, q, send, readBody, isAdmin, activeLimits, auth, shortId: () => shortId(), now, thumbUrl };
PUSH = require('./lib/push')({ on, db, q, send, readBody, publicBase });
MARKET.notify = PUSH.notify;
require('./lib/market')(MARKET);
require('./lib/finance')({ on, db, q, send, readBody });
// APK bağlantısı yalnızca GitHub'daki sürüm gerçekten varsa gösterilir (saatte bir kontrol)
const APK_URL = process.env.APP_APK_URL || 'https://github.com/onurcoskun616/egitimapi/releases/download/android-latest/egitim-studyosu.apk';
let apkOk = { at: 0, ok: false };
async function apkAvailable() {
  if (Date.now() - apkOk.at < 3600e3) return apkOk.ok;
  let ok = false; try { const r = await fetch(APK_URL, { method: 'HEAD', redirect: 'manual' }); ok = r.status === 200 || (r.status >= 300 && r.status < 400); } catch { }
  apkOk = { at: Date.now(), ok }; return ok;
}
on('GET', '/api/app-info', async (req, res) => send(res, 200, { apk: await apkAvailable() ? APK_URL : null, play: process.env.APP_PLAY_URL || null, ios: process.env.APP_IOS_URL || null }), 'public');
const SERIES = require('./lib/series')({ on, db, q, send, readBody, isAdmin, activeLimits, monthUsage, background, FORMATS, TONES, now });
require('./lib/ortak')({ series: SERIES, storage, on, db, q, send, readBody, isAdmin, claude, ctxFor, logClaude, now, shortId: () => shortId(), publicBase });
// Sinematik film modülü (yalnızca yönetici): /sinema sayfası ve /api/sinema/* uçları
const SINEMA = require('./lib/sinema')({ on, db, q, send, readBody, storage, ctxFor, logClaude, logUsage, dispatch, publicBase, now });
// Sinema → Portre ajanı: ünlü tarihî kişiler için serbest lisanslı dönem portrelerini önerir (Wikidata + Wikimedia Commons)
require('./lib/sinema-portre')({ on, db, q, send, readBody, storage });
require('./lib/sinema-mekan')({ on, db, q, send, readBody, storage });
// Sinema → Araştırma: kaynak ajanları → hakem → senarist → tarih editörü → film projeleri
require('./lib/arastirma')({ on, db, q, send, readBody, ctxFor, logClaude, now, startFilm: SINEMA.start });
require('./lib/shorts')({ on, db, q, send, readBody, storage, ctxFor, logClaude, dispatch, now });
const PODCAST = require('./lib/podcast')({ on, db, q, send, readBody, storage, ctxFor, logClaude, logUsage, dispatch, now, sinema: SINEMA });
require('./lib/youtube')({ on, db, q, send, readBody, storage, ctxFor, logClaude, dispatch, now, publicBase, sinema: SINEMA, podcast: PODCAST });
/* ---------- R2 taşıma: Supabase'deki videoları ve sesleri Cloudflare R2'ye kopyalar (asıllar silinmez) ---------- */
const R2MIG = { running: false, done: 0, failed: 0, total: 0, bytes: 0, last: null, errors: [] };
async function r2Migrate() {
  if (R2MIG.running) return; Object.assign(R2MIG, { running: true, done: 0, failed: 0, total: 0, bytes: 0, errors: [], started: now() });
  try {
    const vids = await db.select('render_jobs', 'status=eq.done&output_path=not.is.null&output_path=not.like.r2:*&select=id,output_path');
    const auds = await db.select('audio_tracks', 'path=not.like.r2:*&select=id,path');
    const list = [...vids.map(x => ['render_jobs', 'output_path', x.id, x.output_path, 'video/mp4']), ...auds.map(x => ['audio_tracks', 'path', x.id, x.path, 'audio/mpeg'])];
    R2MIG.total = list.length;
    for (const [table, col, id, path, type] of list) {
      try {
        const r = await fetch(await storage.signedUrl(path, 900)); if (!r.ok) throw new Error('indirme ' + r.status);
        const buf = Buffer.from(await r.arrayBuffer()); const key = await R2.put(path, buf, type);
        await db.update(table, `id=eq.${q(id)}`, { [col]: key }); THUMBS.delete(path); R2MIG.done++; R2MIG.bytes += buf.length; R2MIG.last = path;
      } catch (e) { R2MIG.failed++; R2MIG.errors.push(`${path}: ${String(e.message).slice(0, 120)}`); if (R2MIG.errors.length > 20) R2MIG.errors.shift(); }
    }
  } catch (e) { R2MIG.errors.push('genel: ' + e.message); }
  R2MIG.running = false; R2MIG.finished = now();
}
// Yönetim: video projelerini listeleme ve seçerek silme (yalnızca dosyalar ya da projenin tamamı)
async function filesOf(p) {
  const out = []; if (!LOCAL.enabled()) return out;
  for (const d of [`videos/${p.id}`, `audio/${p.id}`]) { try { for (const f of await fs.promises.readdir(LOCAL.file(d))) out.push(`${d}/${f}`); } catch {} }
  if (p.thumb_path && !String(p.thumb_path).startsWith('r2:')) out.push(p.thumb_path);
  return out;
}
on('GET', '/api/admin/videos', async (req, res) => {
  const ps = await db.select('projects', 'select=id,title,status,created_at,updated_at,owner_id,visual_style,thumb_path&order=created_at.desc');
  const us = await db.select('users', 'select=id,name,email'); const un = Object.fromEntries(us.map(u => [u.id, u.name || u.email]));
  const list = [];
  for (const p of ps) { let bytes = 0, n = 0; for (const f of await filesOf(p)) { try { bytes += (await fs.promises.stat(LOCAL.file(f))).size; n++; } catch {} }
    list.push({ id: p.id, title: p.title, status: p.status, created_at: p.created_at, style: p.visual_style, owner: un[p.owner_id] || '—', files: n, mb: +(bytes / 1048576).toFixed(1), busy: RUNNING.has(p.id) }); }
  send(res, 200, { list });
}, 'admin');
on('POST', '/api/admin/videos/delete', async (req, res) => {
  const b = await readBody(req); const ids = (Array.isArray(b.ids) ? b.ids : []).filter(x => /^[0-9a-f-]{36}$/.test(x)); const all = b.mode === 'all';
  if (!ids.length) return send(res, 400, { error: 'Seçim yok' });
  let files = 0, projects = 0; const skipped = [];
  for (const id of ids) {
    if (RUNNING.has(id)) { skipped.push(id); continue; }
    const p = await db.one('projects', `id=eq.${q(id)}&select=id,thumb_path`); if (!p) continue;
    const fl = await filesOf(p); if (fl.length) { await storage.remove(fl); files += fl.length; }
    if (LOCAL.enabled()) for (const d of [`videos/${id}`, `audio/${id}`]) await fs.promises.rm(LOCAL.file(d), { recursive: true, force: true }).catch(() => {});
    if (all) { await db.remove('projects', `id=eq.${q(id)}`); projects++; }
    else { await db.remove('render_jobs', `project_id=eq.${q(id)}`); await db.remove('audio_tracks', `project_id=eq.${q(id)}`); await db.update('projects', `id=eq.${q(id)}`, { thumb_path: null, thumb_at: null }); }
  }
  console.log(`yönetim silme (${all ? 'tamamı' : 'dosyalar'}): ${ids.length} seçim, ${files} dosya, ${projects} proje, ${skipped.length} atlandı`);
  send(res, 200, { ok: true, files, projects, skipped: skipped.length });
}, 'admin');
// Taşınamayan (dosyası olmayan) videolar: aynı metin ve sahnelerle yeniden seslendirip yeniden üretme kuyruğu
const REPRO = { running: false, total: 0, done: 0, failed: 0, current: null, errors: [] };
async function missingVideos() {
  const ps = await db.select('projects', 'status=eq.delivered&select=id,title,updated_at&order=updated_at.desc');
  const out = [];
  for (const p of ps) {
    const j = await db.one('render_jobs', `project_id=eq.${q(p.id)}&status=eq.done&select=output_path&order=created_at.desc`);
    let ok = false;
    if (j && j.output_path) { if (String(j.output_path).startsWith('r2:')) ok = true; else if (LOCAL.enabled()) ok = await fs.promises.access(LOCAL.file(j.output_path)).then(() => true, () => false); else ok = true; }
    if (ok) continue;
    const u = await db.one('usage', `project_id=eq.${q(p.id)}&provider=eq.elevenlabs&select=units&order=created_at.desc`);
    out.push({ id: p.id, title: p.title, chars: u ? +u.units : 0 });
  }
  return out;
}
on('GET', '/api/admin/missing', async (req, res) => { const list = await missingVideos(); send(res, 200, { list, chars: list.reduce((a, b) => a + b.chars, 0), ...REPRO }); }, 'admin');
on('POST', '/api/admin/missing/run', async (req, res) => {
  if (REPRO.running) return send(res, 409, { error: 'Zaten çalışıyor' });
  const b = await readBody(req).catch(() => ({})); let list = await missingVideos(); if (Array.isArray(b.ids) && b.ids.length) list = list.filter(x => b.ids.includes(x.id));
  Object.assign(REPRO, { running: true, total: list.length, done: 0, failed: 0, current: null, errors: [] }); send(res, 202, { ok: true, total: list.length });
  for (const it of list) {
    REPRO.current = it.title;
    if (RUNNING.has(it.id)) { REPRO.done++; continue; }
    RUNNING.add(it.id);
    try { await db.update('projects', `id=eq.${q(it.id)}`, { pending: { stage: 'voice', args: [] } }); await runVoiceAndRender(it.id); await db.update('projects', `id=eq.${q(it.id)}`, { pending: null }); }
    catch (e) { REPRO.failed++; REPRO.errors.push(`${it.title}: ${e.message}`.slice(0, 300)); await setStatus(it.id, 'failed', { error: `voice|${e.message}`.slice(0, 900), pending: null }).catch(() => {}); }
    finally { RUNNING.delete(it.id); }
    REPRO.done++;
  }
  REPRO.running = false; REPRO.current = null;
}, 'admin');
on('GET', '/api/admin/r2', async (req, res) => send(res, 200, { enabled: R2.enabled(), ...R2MIG }), 'admin');
on('POST', '/api/admin/r2/migrate', async (req, res) => { if (!R2.enabled()) return send(res, 400, { error: 'R2 ayarları Render ortam değişkenlerinde eksik (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET)' }); r2Migrate(); send(res, 202, { ok: true }); }, 'admin');
on('POST', '/api/admin/r2/test', async (req, res) => { if (!R2.enabled()) return send(res, 400, { error: 'R2 ayarları eksik' }); try { const key = await R2.put('videos/_test.txt', Buffer.from('ok ' + now()), 'text/plain'); const r = await fetch(await storage.signedUrl(key, 300)); send(res, 200, { ok: r.ok, read: (await r.text()).slice(0, 40) }); } catch (e) { send(res, 500, { error: e.message }); } }, 'admin');

/* ---------- hesaplar ---------- */
on('POST', '/api/auth/register', async (req, res) => {
  const b = await readBody(req, 8000); const ip = ipOf(req); if (auth.tooMany(ip)) return send(res, 429, { error: 'Çok fazla deneme, biraz sonra tekrar deneyin' });
  const role = b.role === 'teacher' ? 'teacher' : 'student';
  const email = String(b.email || '').trim().toLocaleLowerCase('tr'), name = String(b.name || '').trim().slice(0, 80), pw = String(b.password || '');
  if (!auth.validEmail(email) || email === 'yonetici') return send(res, 400, { error: 'Geçerli bir e-posta adresi yazın' });
  if (name.length < 3) return send(res, 400, { error: 'Adınızı ve soyadınızı yazın' });
  if (pw.length < 8) return send(res, 400, { error: 'Şifre en az 8 karakter olmalı' });
  if (await db.one('users', `email=eq.${q(email)}&select=id`)) { auth.failed(ip); return send(res, 409, { error: 'Bu e-posta ile zaten bir hesap var. Giriş yapın.' }); }
  const row = { email, name, role, pass_hash: auth.hashPassword(pw), status: role === 'teacher' ? 'pending' : 'active', school: String(b.school || '').slice(0, 120) || null, subject: String(b.subject || '').slice(0, 80) || null };
  if (role === 'teacher') { row.slug = await auth.uniqueSlug(name); row.bio = String(b.bio || '').slice(0, 1000) || null; }
  const u = await db.insert('users', row);
  const token = await auth.createSession(u.id);
  send(res, 201, { user: { id: u.id, name: u.name, role: u.role, status: u.status } }, { 'Set-Cookie': cookie(token, auth.SESSION_DAYS * 86400) });
}, 'public');
on('POST', '/api/auth/login', async (req, res) => {
  const b = await readBody(req, 4000); const ip = ipOf(req); if (auth.tooMany(ip)) return send(res, 429, { error: 'Çok fazla deneme, 10 dakika sonra tekrar deneyin' });
  const email = String(b.email || '').trim().toLocaleLowerCase('tr');
  const u = await db.one('users', `email=eq.${q(email)}&select=id,pass_hash,status,role,name`);
  if (!u || !auth.verifyPassword(b.password || '', u.pass_hash)) { auth.failed(ip); return send(res, 401, { error: 'E-posta ya da şifre hatalı' }); }
  if (u.status === 'rejected') return send(res, 403, { error: 'Öğretmen başvurunuz onaylanmadı' });
  if (u.status === 'suspended') return send(res, 403, { error: 'Hesabınız askıya alınmış' });
  const token = await auth.createSession(u.id); db.update('users', `id=eq.${q(u.id)}`, { last_login: now() }).catch(() => {});
  send(res, 200, { user: { id: u.id, name: u.name, role: u.role, status: u.status } }, { 'Set-Cookie': cookie(token, auth.SESSION_DAYS * 86400) });
}, 'public');
on('POST', '/api/auth/logout', async (req, res) => { await auth.destroySession(auth.tokenOf(req)); send(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) }); }, 'public');
on('GET', '/api/me', async (req, res) => {
  const u = req.user; if (!u) return send(res, 200, { user: null, ok: false });
  const out = { user: u, ok: (u.role === 'teacher' && u.status === 'active') || isAdmin(u) };
  if (out.ok) {
    out.plan = await activeLimits(u); out.used = await monthUsage(u.id); out.cine = images.enabled();
    const cs = await db.select('courses', `teacher_id=eq.${q(u.id)}&select=id`);
    out.pending = cs.length ? await db.count('enrollments', `course_id=in.(${cs.map(c => c.id).join(',')})&status=eq.pending&source=neq.purchase`) : 0;
  }
  send(res, 200, out);
}, 'public');
on('POST', '/api/me/profile', async (req, res) => {
  const b = await readBody(req, 8000); const u = req.user; const patch = {};
  if (b.name && String(b.name).trim().length >= 3) patch.name = String(b.name).trim().slice(0, 80);
  for (const k of ['school', 'subject', 'bio']) if (k in b) patch[k] = String(b[k] || '').slice(0, k === 'bio' ? 1000 : 120) || null;
  if (u.role !== 'student' && b.slug) patch.slug = await auth.uniqueSlug(b.slug, u.id);
  if (b.new_password) { if (String(b.new_password).length < 8) return send(res, 400, { error: 'Yeni şifre en az 8 karakter olmalı' }); const full = await db.one('users', `id=eq.${q(u.id)}&select=pass_hash`); if (!auth.verifyPassword(b.password || '', full.pass_hash)) return send(res, 400, { error: 'Mevcut şifre hatalı' }); patch.pass_hash = auth.hashPassword(b.new_password); }
  if (!Object.keys(patch).length) return send(res, 400, { error: 'Değişiklik yok' });
  const r = await db.update('users', `id=eq.${q(u.id)}`, patch); auth.forgetUser(u.id);
  send(res, 200, { user: { id: r.id, name: r.name, slug: r.slug } });
}, 'user');
on('GET', '/api/my/story-series', async (req, res) => send(res, 200, await db.select('story_series', `owner_id=eq.${q(req.user.id)}&select=id,title,episodes,updated_at&order=updated_at.desc`)));
/* ---------- logo: kullanıcının varsayılan logosu ve videoya özel logo ---------- */
const LOGO_POS = ['tr', 'tl', 'br', 'bl'];
function logoOpts(b, base = {}) {
  const o = { pos: LOGO_POS.includes(b.pos) ? b.pos : (base.pos || 'tr'), size: Math.min(.3, Math.max(.06, +b.size || base.size || .14)), opacity: Math.min(1, Math.max(.2, b.opacity != null ? +b.opacity : (base.opacity != null ? base.opacity : .9))) };
  return o;
}
async function saveLogoImage(dataUrl, prefix) {
  const m = String(dataUrl || '').match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw Object.assign(new Error('Logo PNG, JPG ya da WEBP olmalı'), { code: 400 });
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > 1.5e6) throw Object.assign(new Error('Logo en fazla 1,5 MB olabilir'), { code: 400 });
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1], path = `logos/${prefix}-${Date.now()}.${ext}`;
  await storage.upload(path, buf, 'image/' + m[1]); return path;
}
const logoView = async l => l && l.path ? { ...l, url: await thumbUrl(l.path) } : (l || null);
on('GET', '/api/me/logo', async (req, res) => { const u = await db.one('users', `id=eq.${q(req.user.id)}&select=brand`); send(res, 200, { logo: await logoView(u && u.brand) }); });
on('POST', '/api/me/logo', async (req, res) => {
  const b = await readBody(req, 3e6); const cur = (await db.one('users', `id=eq.${q(req.user.id)}&select=brand`) || {}).brand || {};
  try {
    if (b.remove) { await db.update('users', `id=eq.${q(req.user.id)}`, { brand: null }); return send(res, 200, { logo: null }); }
    const next = { ...logoOpts(b, cur), path: cur.path || null };
    if (b.data) next.path = await saveLogoImage(b.data, 'u/' + req.user.id);
    if (!next.path) return send(res, 400, { error: 'Önce bir logo dosyası seçin' });
    await db.update('users', `id=eq.${q(req.user.id)}`, { brand: next }); send(res, 200, { logo: await logoView(next) });
  } catch (e) { send(res, e.code || 500, { error: e.message }); }
});
// Videonun logosu: mode 'default' (varsayılan logom) | 'custom' (bu videoya özel) | 'none' (logo yok)
async function projectLogo(p) {
  const l = p.logo || { mode: 'default' };
  if (l.mode === 'none') return { mode: 'none', effective: null };
  if (l.mode === 'custom' && l.path) return { ...l, effective: l };
  const u = p.owner_id ? await db.one('users', `id=eq.${q(p.owner_id)}&select=brand`) : null;
  return { ...l, mode: 'default', effective: u && u.brand && u.brand.path ? u.brand : null };
}
on('GET', '/api/projects/:id/logo', async (req, res, { id }) => {
  const p = await db.one('projects', `id=eq.${q(id)}&select=logo,owner_id`); if (!p) return send(res, 404, { error: 'Bulunamadı' });
  const r = await projectLogo(p); const def = p.owner_id ? ((await db.one('users', `id=eq.${q(p.owner_id)}&select=brand`)) || {}).brand : null;
  send(res, 200, { mode: r.mode, logo: await logoView(r.effective), custom: p.logo && p.logo.path ? await logoView(p.logo) : null, hasDefault: !!(def && def.path) });
});
on('POST', '/api/projects/:id/logo', async (req, res, { id }) => {
  const b = await readBody(req, 3e6); const p = await db.one('projects', `id=eq.${q(id)}&select=logo`); if (!p) return send(res, 404, { error: 'Bulunamadı' });
  try {
    const mode = ['default', 'custom', 'none'].includes(b.mode) ? b.mode : 'default', cur = p.logo || {};
    const next = { mode, ...(mode === 'custom' ? logoOpts(b, cur) : {}), path: cur.path || null };
    if (mode === 'custom' && b.data) next.path = await saveLogoImage(b.data, 'p/' + id);
    if (mode === 'custom' && !next.path) return send(res, 400, { error: 'Bu video için bir logo dosyası seçin' });
    await db.update('projects', `id=eq.${q(id)}`, { logo: next }); send(res, 200, { ok: true });
  } catch (e) { send(res, e.code || 500, { error: e.message }); }
});
on('GET', '/api/tones', async (req, res) => send(res, 200, Object.entries(TONES).map(([k, [label, desc]]) => ({ k, label, desc }))));

on('GET', '/api/projects', async (req, res) => {
  const own = isAdmin(req.user) ? '' : `&owner_id=eq.${q(req.user.id)}`;
  const ps = await db.select('projects', `select=id,title,status,updated_at,target_seconds,owner_id,format,thumb_path&status=neq.archived${own}&order=updated_at.desc`);
  for (const p of ps) { p.thumb = p.thumb_path ? await thumbUrl(p.thumb_path) : null; delete p.thumb_path; }
  send(res, 200, ps);
});
// Kapağı olmayan teslim edilmiş videolar için kapak üret (yönetici)
async function startThumbs() {
  const ps = await db.select('projects', 'status=eq.delivered&thumb_path=is.null&select=id&limit=200');
  if (!ps.length) return 0;
  const items = [];
  for (const p of ps) { const a = await db.one('audio_tracks', `project_id=eq.${q(p.id)}&order=created_at.desc&select=alignment`); const d = a && a.alignment && a.alignment.timings && a.alignment.timings[0] ? a.alignment.timings[0].dur : 4; items.push({ project_id: p.id, at: +Math.max(1, d - 0.4).toFixed(2) }); }
  const token = crypto.randomBytes(24).toString('hex');
  const t = await db.insert('gen_tasks', { project_id: null, kind: 'thumbs', items, token });
  await dispatch('thumbs.yml', { task_id: t.id, token });
  return items.length;
}
on('POST', '/api/admin/thumbs', async (req, res) => { try { send(res, 200, { count: await startThumbs() }); } catch (e) { send(res, 500, { error: e.message }); } }, 'admin');
async function saveSources(id, list) {
  const out = [];
  for (const s of (Array.isArray(list) ? list : []).slice(0, 10)) {
    const pages = (Array.isArray(s.pages) ? s.pages : []).slice(0, 800).map(p => String(p || '').slice(0, 20000));
    const chars = pages.reduce((n, p) => n + p.length, 0);
    if (!chars) continue;
    out.push(await db.insert('project_sources', { project_id: id, name: String(s.name || 'kaynak').slice(0, 120), pages, chars }));
  }
  return out;
}
on('POST', '/api/projects', async (req, res) => {
  const b = await readBody(req, 12e6);
  if (!b.title || !b.brief) return send(res, 400, { error: 'Konu ve açıklama gerekli' });
  let tone = String(b.tone || '');
  if (tone === 'ozel') tone = 'ozel:' + String(b.tone_note || '').trim().slice(0, 300);
  if (!(TONES[tone] || (tone.startsWith('ozel:') && tone.length > 8))) return send(res, 400, { error: 'Anlatım dilini seçin (özelse kısaca tarif edin)' });
  if (b.visual_style === 'sinema' && !images.enabled()) return send(res, 400, { error: 'Sinematik stil için görsel servisi henüz bağlı değil. Teknik ya da Sade anlatım stilini seçin.' });
  const lim = await activeLimits(req.user);
  if (!lim) return send(res, 402, { error: 'Video üretmek için etkin bir paketiniz yok. Paketim sayfasından paket seçin.' });
  if (await monthUsage(req.user.id) >= (lim.limits.videos_per_month || 0)) return send(res, 402, { error: `Bu ayki video hakkınız doldu (${lim.limits.videos_per_month} video). Paketinizi yükseltebilirsiniz.` });
  if ((+b.target_seconds || 90) > (lim.limits.max_seconds || 300)) return send(res, 402, { error: `Paketiniz en fazla ${lim.limits.max_seconds} saniyelik videoya izin veriyor.` });
  let story = null;
  if (b.visual_style === 'hikaye') {
    const st = b.story || {};
    if (st.mode === 'continue' && st.series_id) { const ser = await db.one('story_series', `id=eq.${q(st.series_id)}${isAdmin(req.user) ? '' : `&owner_id=eq.${q(req.user.id)}`}`); if (!ser) return send(res, 400, { error: 'Seri bulunamadı' }); story = { series_id: ser.id, series: ser.title, episode: (ser.episodes || 0) + 1 }; }
    else { const t = String(st.title || b.title).trim().slice(0, 60); const ser = await db.insert('story_series', { owner_id: req.user.id, title: t }); story = { series_id: ser.id, series: t, episode: 1 }; }
  }
  const p = await db.insert('projects', { owner_id: req.user.id, title: String(b.title).slice(0, 120), brief: String(b.brief).slice(0, 4000), audience: b.audience || null, target_seconds: Math.min(300, Math.max(30, +b.target_seconds || 90)), voice_id: /^[A-Za-z0-9]{8,40}$/.test(String(b.voice_id || '')) ? b.voice_id : null, tone, format: FORMATS[b.format] ? b.format : 'dikey', speech_rate: SPEEDS[b.speech_rate] ? b.speech_rate : 'normal', visual_style: ['sade', 'sinema', 'deney', 'tarih', 'nasil', 'hikaye', 'pastel', 'fikra', 'mek3d', 'masal'].includes(b.visual_style) ? b.visual_style : 'teknik', style_opts: story ? story : b.visual_style === 'masal' ? { handle: (s => s ? (s.startsWith('@') ? s : '@' + s) : null)(String(b.handle || '').trim().replace(/\s+/g, '').slice(0, 30)), series: String(b.series_m || '').trim().slice(0, 40) || null, music: b.masal_music !== false, metin: String(b.masal_metin || '').trim().slice(0, 6000) || null } : b.visual_style === 'fikra' ? { moral: b.fikra_moral !== false } : b.visual_style === 'pastel' ? { label: String(b.pastel_label == null ? 'Gün' : b.pastel_label).trim().slice(0, 12), episode: Math.max(1, Math.min(999, Math.round(+b.pastel_episode || 1))), series: String(b.pastel_series || '').trim().slice(0, 40) || null, presenter: b.pastel_presenter === 'f' ? 'f' : 'm' } : b.visual_style === 'nasil' ? { handle: (s => s ? (s.startsWith('@') ? s : '@' + s) : null)(String(b.handle || '').trim().replace(/\s+/g, '').slice(0, 30)), cta: b.cta == null ? 'Arkadaşına gönder' : String(b.cta).trim().slice(0, 30) } : b.visual_style === 'deney' ? { series: String(b.series == null ? 'Ya Olsaydı' : b.series).trim().slice(0, 30), next: String(b.next_topic || '').trim().slice(0, 80) || null } : b.visual_style === 'tarih' ? { series: String(b.series_t || '').trim().slice(0, 30) || null, episode: String(b.episode || '').trim().slice(0, 20) || null, next: String(b.next_topic_t || '').trim().slice(0, 80) || null } : null, cine_mode: b.visual_style === 'sinema' ? (['soru', 'algi', 'anlatim'].includes(b.cine_mode) ? b.cine_mode : 'anlatim') : null, status: 'content_generating' });
  await saveSources(p.id, b.sources);
  if (b.logo && ['custom', 'none'].includes(b.logo.mode)) { try { const lg = { mode: b.logo.mode, ...(b.logo.mode === 'custom' ? logoOpts(b.logo) : {}), path: null }; if (lg.mode === 'custom') lg.path = b.logo.data ? await saveLogoImage(b.logo.data, 'p/' + p.id) : null; if (lg.mode === 'none' || lg.path) await db.update('projects', `id=eq.${q(p.id)}`, { logo: lg }); } catch (e) { console.error('logo', e.message); } }
  background(p.id, 'content', []);
  send(res, 201, p);
});
on('GET', '/api/projects/:id', async (req, res, { id }) => {
  const p = await db.one('projects', `id=eq.${q(id)}`); if (!p) return send(res, 404, { error: 'Bulunamadı' });
  const content = await latest(id, 'content'); const visuals = await latest(id, 'visuals');
  const job = await db.one('render_jobs', `project_id=eq.${q(id)}&order=created_at.desc&select=id,status,progress,output_path,error,created_at,finished_at`);
  // GitHub'daki çizim süre sınırında kesildiyse (iptal haber veremez) iş takılı kalmasın: 2 saatten eski, bitmemiş iş → başarısız
  if (p.status === 'rendering' && job && !['done', 'failed'].includes(job.status) && Date.now() - new Date(job.created_at).getTime() > 125 * 60 * 1000) {
    const msg = 'Video çizimi GitHub süre sınırını aştı ve durduruldu. "Tekrar dene" ile yeniden başlatın; video çok uzunsa süreyi kısaltın.';
    await db.update('render_jobs', `id=eq.${q(job.id)}`, { status: 'failed', error: msg, finished_at: now() });
    await setStatus(id, 'failed', { error: 'render|' + msg }); p.status = 'failed'; p.error = 'render|' + msg; job.status = 'failed'; job.error = msg;
  }
  // Son seslendirmeden sonra üretilmiş, her biçimin en yeni videosu
  const at = await db.one('audio_tracks', `project_id=eq.${q(id)}&order=created_at.desc&select=created_at`);
  const done = await db.select('render_jobs', `project_id=eq.${q(id)}&status=eq.done&order=created_at.desc&select=format,output_path,created_at`);
  const videos = []; const seen = new Set();
  for (const j of done) { const f = j.format || 'dikey'; if (seen.has(f) || !j.output_path || (at && new Date(j.created_at) < new Date(at.created_at))) continue; seen.add(f); videos.push({ format: f, label: FORMATS[f] || f, url: await thumbUrl(j.output_path) }); }
  const main = videos.find(v => v.format === (p.format || 'dikey')) || videos[0];
  const videoUrl = main ? main.url : null;
  const sources = await db.select('project_sources', `project_id=eq.${q(id)}&select=name,chars,created_at&order=created_at.asc`);
  let gen = null;
  if (/_generating$/.test(p.status)) { const g = await db.one('gen_tasks', `project_id=eq.${q(id)}&consumed=is.false&kind=neq.audit&order=created_at.desc&select=status,progress,created_at`); if (g) gen = g; }
  send(res, 200, { project: p, gen, content, visuals: visuals && { version: visuals.version, feedback: visuals.feedback, scenes: visuals.data.scenes.map(s => ({ k: s.k, title: s.title, ...(p.visual_style === 'masal' ? { cap: s.cap } : {}) })), ...(p.visual_style === 'masal' ? { masal: visuals.data.masal } : {}) }, job, videoUrl, videos, mainFormat: main ? main.format : (p.format || 'dikey'), formats: FORMATS, sources, quizStatus: p.quiz_status || null });
});
on('POST', '/api/projects/:id/sources', async (req, res, { id }) => {
  const b = await readBody(req, 12e6); const saved = await saveSources(id, b.sources);
  send(res, 200, { added: saved.map(x => ({ name: x.name, pages: x.pages.length, chars: x.chars })) });
});
on('GET', '/api/projects/:id/audit', async (req, res, { id }) => {
  const v = await latest(id, 'visuals'); if (!v) return send(res, 404, { error: 'Görsel yok' });
  const pv = await db.one('projects', `id=eq.${q(id)}&select=visual_style,error`);
  if (pv && pv.visual_style === 'sinema') return send(res, 200, { cine: true, version: v.version, warn: pv.error || null, scenes: await Promise.all(v.data.scenes.map(async s => ({ k: s.k, title: s.title, img: s.img_path ? await thumbUrl(s.img_path) : null, img2: s.img2_path ? await thumbUrl(s.img2_path) : null, change: s.img2 ? s.cap[s.img2_at] || '' : null }))) });
  const a = v.audit || null; let progress = null;
  if (a && a.status === 'running' && a.task_id) { const t = await db.one('gen_tasks', `id=eq.${q(a.task_id)}&select=status,progress,created_at`); progress = t && t.progress; if (t && t.status === 'failed') a.status = 'failed'; }
  const scenes = {};
  if (a && a.scenes) for (const [k, r] of Object.entries(a.scenes)) scenes[k] = { ...r, sheetUrl: r.sheet ? await storage.signedUrl(r.sheet, 3600) : null };
  send(res, 200, { version: v.version, status: a ? a.status : 'none', error: a && a.error, total: a && a.total, progress, scenes, titles: v.data.scenes.map(s => ({ k: s.k, title: s.title })) });
});
on('POST', '/api/projects/:id/audit', async (req, res, { id }) => {
  if (!await guard(res, id, ['visuals_review', 'delivered'], false)) return;
  const pv = await db.one('projects', `id=eq.${q(id)}&select=visual_style`); if (pv && pv.visual_style === 'sinema') return send(res, 400, { error: 'Sinematik videolarda teknik denetim yok; görselleri önizlemede kontrol edin.' });
  const v = await latest(id, 'visuals'); await startAudit(id, v, null, null); send(res, 202, { ok: true });
});
on('POST', '/api/projects/:id/visuals/fix', async (req, res, { id }) => {
  const { ks } = await readBody(req);
  const v = await latest(id, 'visuals'); const sc = (v && v.audit && v.audit.scenes) || {};
  const fixes = (Array.isArray(ks) ? ks : Object.keys(sc)).map(k => ({ k: String(k), note: sc[k] && (sc[k].fix_note || (sc[k].issues || []).map(i => i.fix).filter(Boolean).join(' ')) })).filter(f => f.note && sc[f.k] && sc[f.k].severity !== 'yok');
  if (!fixes.length) return send(res, 400, { error: 'Düzeltilecek öneri yok' });
  if (!await guard(res, id, ['visuals_review'])) return;
  background(id, 'visuals', [null, null, fixes]); send(res, 202, { ok: true, count: fixes.length });
});
on('GET', '/api/projects/:id/bundle', async (req, res, { id }) => { const b = await bundleFor(id, new URL(req.url, 'http://x').searchParams.get('audio') === '1'); b ? send(res, 200, b) : send(res, 404, { error: 'Görsel yok' }); });

on('POST', '/api/projects/:id/content/revise', async (req, res, { id }) => { const { feedback } = await readBody(req); if (!feedback) return send(res, 400, { error: 'Düzeltme notu gerekli' }); if (!await guard(res, id, ['content_review'])) return; background(id, 'content', [feedback]); send(res, 202, { ok: true }); });
// seçilen ses ('' → anlatım diline göre otomatik) ve anlatım hızı
async function setVoiceRate(id, b) {
  const up = {}; if (b && SPEEDS[b.speech_rate]) up.speech_rate = b.speech_rate;
  if (b && b.voice_id !== undefined && b.voice_id !== null) { const v = String(b.voice_id); if (v === '' || /^[A-Za-z0-9]{8,40}$/.test(v)) up.voice_id = v || null; }
  if (Object.keys(up).length) await db.update('projects', `id=eq.${q(id)}`, up);
}
// ElevenLabs ses listesi (önizleme bağlantılarıyla); 10 dk önbellek
let VOICES = null;
on('GET', '/api/voices', async (req, res) => {
  try {
    if (!VOICES || Date.now() - VOICES.at > 10 * 60 * 1000) {
      if (!process.env.ELEVENLABS_API_KEY) return send(res, 200, { voices: [], error: 'ElevenLabs anahtarı tanımlı değil' });
      const all = []; let token = null;
      for (let i = 0; i < 5; i++) {
        const r = await fetch(`https://api.elevenlabs.io/v2/voices?page_size=100${token ? '&next_page_token=' + encodeURIComponent(token) : ''}`, { headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY } });
        if (!r.ok) throw new Error('ElevenLabs ses listesi alınamadı: ' + r.status);
        const j = await r.json();
        for (const v of j.voices || []) all.push({ voice_id: v.voice_id, name: v.name, category: v.category || '', preview: v.preview_url || null, labels: [v.labels && v.labels.gender, v.labels && v.labels.age, v.labels && (v.labels.accent || v.labels.language), v.labels && (v.labels.description || v.labels.descriptive)].filter(Boolean).join(', ') });
        if (!j.has_more || !j.next_page_token) break; token = j.next_page_token;
      }
      VOICES = { at: Date.now(), voices: all };
    }
    const TV = require('./lib/tones').TONE_VOICES;
    send(res, 200, { voices: VOICES.voices, tone_default: TV, env_default: process.env.ELEVENLABS_VOICE_ID || null });
  } catch (e) { send(res, 200, { voices: [], error: e.message }); }
});
on('POST', '/api/projects/:id/content/approve', async (req, res, { id }) => {
  if (!await guard(res, id, ['content_review'])) return;
  const ab = await readBody(req, 2000).catch(() => ({})); await setVoiceRate(id, ab);
  const v = await latest(id, 'content'); await db.update('versions', `id=eq.${v.id}`, { approved_at: now() });
  const pp = await db.one('projects', `id=eq.${q(id)}&select=visual_style,style_opts,quiz_status`);
  if (pp && pp.visual_style === 'mek3d' && !pp.quiz_status) runQuizBg(id, null);
  if (pp && pp.visual_style === 'hikaye' && pp.style_opts && pp.style_opts.series_id && v.data.bible) { const ser = await db.one('story_series', `id=eq.${q(pp.style_opts.series_id)}&select=episodes`); if (ser) await db.update('story_series', `id=eq.${q(pp.style_opts.series_id)}`, { bible: v.data.bible, episodes: Math.max(ser.episodes || 0, +pp.style_opts.episode || 1), updated_at: now() }).catch(e => console.error('seri defteri', e.message)); }
  background(id, 'visuals', []); send(res, 202, { ok: true });
});
on('POST', '/api/projects/:id/visuals/revise', async (req, res, { id }) => { const { feedback, k } = await readBody(req); if (!feedback) return send(res, 400, { error: 'Düzeltme notu gerekli' }); if (!await guard(res, id, ['visuals_review'])) return; background(id, 'visuals', [k || null, feedback]); send(res, 202, { ok: true }); });
on('POST', '/api/projects/:id/visuals/approve', async (req, res, { id }) => {
  const b = await readBody(req, 2000).catch(() => ({}));
  if (!await guard(res, id, ['visuals_review', 'delivered'])) return; // teslimden sonra: aynı görsellerle yeni sesle yeniden üret
  await setVoiceRate(id, b);
  const v = await latest(id, 'visuals'); await db.update('versions', `id=eq.${v.id}`, { approved_at: now() });
  background(id, 'voice', []); send(res, 202, { ok: true });
  const pq = await db.one('projects', `id=eq.${q(id)}&select=quiz_status`);
  if (!pq.quiz_status && !(await latest(id, 'quiz'))) runQuizBg(id, null); // sorular seslendirme/videoyla paralel hazırlanır
});
on('POST', '/api/projects/:id/render', async (req, res, { id }) => {
  const { format } = await readBody(req); if (!FORMATS[format]) return send(res, 400, { error: 'Geçersiz biçim' });
  if (!await guard(res, id, ['delivered'])) return;
  background(id, 'render', [format]); send(res, 202, { ok: true });
});
on('GET', '/api/projects/:id/quiz', async (req, res, { id }) => {
  const p = await db.one('projects', `id=eq.${q(id)}&select=id,title,status,share_id,quiz_status,quiz_error,quiz_published`); if (!p) return send(res, 404, { error: 'Bulunamadı' });
  const v = await latest(id, 'quiz');
  const attempts = await db.select('lesson_attempts', `project_id=eq.${q(id)}&select=id,student_name,student_class,started_at,finished_at,summary,quiz_version&order=started_at.desc&limit=500`);
  send(res, 200, { project: p, version: v && v.version, quiz: v && v.data, attempts });
});
on('POST', '/api/projects/:id/quiz/generate', async (req, res, { id }) => {
  const { feedback } = await readBody(req);
  if (QUIZ_RUNNING.has(id)) return send(res, 409, { error: 'Sorular zaten hazırlanıyor' });
  runQuizBg(id, feedback ? String(feedback).slice(0, 2000) : null); send(res, 202, { ok: true });
});
on('POST', '/api/projects/:id/quiz/delete', async (req, res, { id }) => {
  const { cp, qi } = await readBody(req); const v = await latest(id, 'quiz'); if (!v) return send(res, 404, { error: 'Soru yok' });
  const d = v.data; if (!d.checkpoints[cp] || !d.checkpoints[cp].questions[qi]) return send(res, 400, { error: 'Soru bulunamadı' });
  d.checkpoints[cp].questions.splice(qi, 1); d.checkpoints = d.checkpoints.filter(c => c.questions.length);
  await db.update('versions', `id=eq.${v.id}`, { data: d }); send(res, 200, { ok: true });
});
on('POST', '/api/projects/:id/quiz/publish', async (req, res, { id }) => {
  const { on: pub } = await readBody(req); const p = await db.one('projects', `id=eq.${q(id)}&select=share_id`);
  const patch = { quiz_published: !!pub }; if (!p.share_id) patch.share_id = shortId();
  const r = await db.update('projects', `id=eq.${q(id)}`, patch); send(res, 200, { share_id: r.share_id, published: r.quiz_published });
});

/* ---------- öğrenci (herkese açık) ders uç noktaları ---------- */
// Ders erişimi: (1) kodla açık yayın, (2) sahibi/yönetici, (3) onaylı kaydı olan öğrenci
async function enrolledCourse(userId, projectId) {
  const items = await db.select('course_items', `project_id=eq.${q(projectId)}&select=course_id`); if (!items.length) return null;
  const ids = items.map(i => i.course_id).join(',');
  const e = await db.select('enrollments', `student_id=eq.${q(userId)}&course_id=in.(${ids})&status=eq.approved&select=course_id,expires_at`);
  const ok = e.find(x => !x.expires_at || new Date(x.expires_at) > new Date()); if (!ok) return null;
  return db.one('courses', `id=eq.${q(ok.course_id)}&status=eq.published&select=id,title`);
}
async function lessonBy(sid, user) {
  sid = String(sid || '').trim(); if (!sid || sid.length > 20) return null;
  const sel = 'select=id,title,format,status,share_id,quiz_published,owner_id';
  let p = await db.one('projects', `share_id=eq.${q(sid)}&${sel}`);
  if (!p && sid !== sid.toUpperCase()) p = await db.one('projects', `share_id=eq.${q(sid.toUpperCase())}&${sel}`);
  if (!p) return null;
  let via = null;
  if (user && (isAdmin(user) || p.owner_id === user.id)) via = 'owner';
  else if (user && await enrolledCourse(user.id, p.id)) via = 'course';
  else if (p.quiz_published) via = 'code';
  if (!via) return { denied: true, p };
  const v = await latest(p.id, 'quiz');
  if (via === 'code' && !v) return { denied: true, p };
  return { p, v, via };
}
async function deniedInfo(p) {
  const items = await db.select('course_items', `project_id=eq.${q(p.id)}&select=course_id`);
  const courses = items.length ? await db.select('courses', `id=in.(${items.map(i => i.course_id).join(',')})&status=eq.published&select=id,title`) : [];
  return { error: 'Bu derse erişim izniniz yok. Eğitime katılım talebi gönderin.', courses, title: p.title };
}
on('GET', '/api/l/:sid/check', async (req, res, { sid }) => {
  const L = await lessonBy(sid, req.user); if (!L) return send(res, 404, { error: 'Ders bulunamadı ya da yayında değil' });
  if (L.denied) return send(res, req.user ? 403 : 401, await deniedInfo(L.p));
  send(res, 200, { code: L.p.share_id, title: L.p.title });
}, true);
// İzleme ilerlemesi (giriş yapmış kullanıcı): kaldığı yer ve dersin bitip bitmediği
on('POST', '/api/l/:sid/progress', async (req, res, { sid }) => {
  if (!req.user) return send(res, 200, { ok: false });
  const b = await readBody(req, 1000); const L = await lessonBy(sid, req.user); if (!L || L.denied) return send(res, 404, { error: 'Ders bulunamadı' });
  const t = Math.max(0, +b.t || 0), dur = Math.max(0, +b.dur || 0), done = !!b.done || (dur > 0 && t >= dur * 0.92);
  const k = `user_id=eq.${q(req.user.id)}&project_id=eq.${q(L.p.id)}`, ex = await db.one('watch_progress', k + '&select=completed,seconds');
  const row = { seconds: +t.toFixed(1), duration: dur || null, completed: done || !!(ex && ex.completed), updated_at: now() };
  if (ex) await db.update('watch_progress', k, row); else await db.insert('watch_progress', { user_id: req.user.id, project_id: L.p.id, ...row }).catch(() => db.update('watch_progress', k, row));
  send(res, 200, { ok: true, completed: row.completed });
}, true);
on('GET', '/api/l/:sid', async (req, res, { sid }) => {
  const L = await lessonBy(sid, req.user); if (!L) return send(res, 404, { error: 'Ders bulunamadı ya da yayında değil' });
  if (L.denied) return send(res, req.user ? 403 : 401, await deniedInfo(L.p));
  const { p, v } = L;
  const at = await db.one('audio_tracks', `project_id=eq.${q(p.id)}&order=created_at.desc&select=created_at`);
  const done = await db.select('render_jobs', `project_id=eq.${q(p.id)}&status=eq.done&order=created_at.desc&select=format,output_path,created_at`);
  const videos = {}; for (const j of done) { const f = j.format || 'dikey'; if (videos[f] || !j.output_path || (at && new Date(j.created_at) < new Date(at.created_at))) continue; videos[f] = await thumbUrl(j.output_path); }
  if (!Object.keys(videos).length) return send(res, 404, { error: 'Dersin videosu henüz hazır değil' });
  const bundle = await bundleFor(p.id, true, p.format || 'dikey'); delete bundle.audioUrl;
  let resume = null;
  if (req.user) { const w = await db.one('watch_progress', `user_id=eq.${q(req.user.id)}&project_id=eq.${q(p.id)}&select=seconds,completed`); if (w && !w.completed && +w.seconds > 10) resume = +w.seconds; }
  send(res, 200, { title: p.title, format: p.format || 'dikey', videos, bundle, quiz: v ? quiz.publicQuiz(v.data, v.version * 7919 + 13) : null, version: v ? v.version : null, me: req.user ? { name: req.user.name, role: req.user.role } : null, resume });
}, true);
async function attemptAuth(sid, b, user) {
  const L = await lessonBy(sid, user); if (!L || L.denied || !L.v) return null;
  const a = await db.one('lesson_attempts', `id=eq.${q(b.attempt)}&project_id=eq.${q(L.p.id)}`);
  if (!a || !b.token || !safeEq(b.token, a.token)) return null;
  const v = a.quiz_version === L.v.version ? L.v : await db.one('versions', `project_id=eq.${q(L.p.id)}&stage=eq.quiz&version=eq.${a.quiz_version}`);
  return { ...L, a, v };
}
on('POST', '/api/l/:sid/start', async (req, res, { sid }) => {
  const b = await readBody(req, 4000); const L = await lessonBy(sid, req.user); if (!L || L.denied) return send(res, 404, { error: 'Ders bulunamadı' });
  if (!L.v) return send(res, 400, { error: 'Bu derste soru yok' });
  const name = req.user ? req.user.name : String(b.name || '').trim().slice(0, 80); if (name.length < 2) return send(res, 400, { error: 'Adınızı yazın' });
  const token = crypto.randomBytes(16).toString('hex');
  const a = await db.insert('lesson_attempts', { project_id: L.p.id, quiz_version: L.v.version, token, student_id: req.user ? req.user.id : null, student_name: name, student_class: String(b.cls || '').trim().slice(0, 40) || (req.user && req.user.school) || null });
  send(res, 200, { attempt: a.id, token });
}, true);
on('POST', '/api/l/:sid/answer', async (req, res, { sid }) => {
  const b = await readBody(req, 8000); const A = await attemptAuth(sid, b, req.user); if (!A) return send(res, 403, { error: 'Oturum geçersiz' });
  const x = A.v.data.checkpoints[+b.cp] && A.v.data.checkpoints[+b.cp].questions[+b.qi]; if (!x) return send(res, 400, { error: 'Soru yok' });
  const correct = quiz.check(x, b.response);
  if ((A.a.answers || []).length >= 400) return send(res, 429, { error: 'Çok fazla deneme' });
  await db.rpc('append_answer', { p_id: A.a.id, p_answer: { cp: +b.cp, qi: +b.qi, pass: +b.pass || 1, response: JSON.parse(JSON.stringify(b.response ?? null)), correct, at: now() } });
  send(res, 200, { correct, explain: x.explain, correct_text: quiz.correctText(x), answer: (x.type === 'mcq' || x.type === 'image') ? x.answer : undefined });
}, true);
on('POST', '/api/l/:sid/finish', async (req, res, { sid }) => {
  const b = await readBody(req, 4000); const A = await attemptAuth(sid, b, req.user); if (!A) return send(res, 403, { error: 'Oturum geçersiz' });
  const summary = quiz.summarize(A.v.data, A.a.answers);
  await db.update('lesson_attempts', `id=eq.${q(A.a.id)}`, { summary, finished_at: now() });
  send(res, 200, summary);
}, true);

on('GET', '/api/lessons', async (req, res) => {
  const ps = await db.select('projects', `select=id,title,share_id,quiz_status,quiz_published,updated_at&quiz_status=not.is.null&status=neq.archived${isAdmin(req.user) ? '' : `&owner_id=eq.${q(req.user.id)}`}&order=updated_at.desc`);
  const at = ps.length ? await db.select('lesson_attempts', `project_id=in.(${ps.map(p => p.id).join(',')})&select=project_id,finished_at,summary&limit=5000`) : [];
  send(res, 200, ps.map(p => { const mine = at.filter(a => a.project_id === p.id), fin = mine.filter(a => a.summary); return { ...p, started: mine.length, finished: fin.length, avg: fin.length ? Math.round(fin.reduce((n, a) => n + (a.summary.pct || 0), 0) / fin.length) : null }; }));
});
on('GET', '/api/projects/:id/subtitles.:ext', async (req, res, { id, ext }) => {
  if (!['srt', 'vtt'].includes(ext)) return send(res, 404, { error: 'Yok' });
  const tl = await timelineFor(id); if (!tl) return send(res, 404, { error: 'Görsel yok' });
  const p = await db.one('projects', `id=eq.${q(id)}&select=title`);
  const name = (p.title || 'altyazi').toLocaleLowerCase('tr').replace(/[^a-z0-9çğıöşü]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'altyazi';
  res.writeHead(200, { 'Content-Type': (ext === 'vtt' ? 'text/vtt' : 'application/x-subrip') + '; charset=utf-8', 'Content-Disposition': `attachment; filename="${encodeURIComponent(name)}.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}.${ext}` });
  res.end((ext === 'srt' ? '\ufeff' : '') + (ext === 'vtt' ? pub.vtt(tl) : pub.srt(tl)));
});
on('GET', '/api/projects/:id/publish', async (req, res, { id }) => {
  const p = await db.one('projects', `id=eq.${q(id)}&select=id,title,status,share_id,quiz_published,publish_status,publish_meta,publish_error,format`); if (!p) return send(res, 404, { error: 'Bulunamadı' });
  const tl = await timelineFor(id); const chs = tl ? pub.chapters(tl) : [];
  const m = p.publish_meta; let full = null;
  if (m) {
    full = m.youtube_description.trim();
    if (chs.length >= 3) full += '\n\nBölümler:\n' + chs.map(c => `${c.label} ${c.name}`).join('\n');
    if (p.quiz_published && p.share_id) full += `\n\nEtkileşimli ders: ${publicBase()}/izle/${p.share_id} (ders kodu ${p.share_id})`;
    if (m.hashtags.length) full += '\n\n' + m.hashtags.join(' ');
  }
  send(res, 200, { project: p, chapters: chs, total: tl && tl.total, scenes: tl ? tl.scenes.map(s => ({ k: s.k, title: s.title, ch: s.ch })) : [], full_description: full, lessonUrl: p.quiz_published && p.share_id ? `${publicBase()}/izle/${p.share_id}` : null });
});
on('POST', '/api/projects/:id/publish/generate', async (req, res, { id }) => {
  const { feedback } = await readBody(req); if (PUB_RUNNING.has(id)) return send(res, 409, { error: 'Metinler zaten hazırlanıyor' });
  runPublishBg(id, feedback ? String(feedback).slice(0, 1000) : null); send(res, 202, { ok: true });
});
on('GET', '/api/formats', async (req, res) => send(res, 200, FORMATS));
on('POST', '/api/projects/:id/cancel', async (req, res, { id }) => { await setStatus(id, 'archived'); send(res, 200, { ok: true }); });
on('POST', '/api/projects/:id/reopen', async (req, res, { id }) => { if (!await guard(res, id, ['delivered'], false)) return; const pr = await db.one('projects', `id=eq.${q(id)}&select=visual_style`); await setStatus(id, pr && pr.visual_style === 'mek3d' ? 'content_review' : 'visuals_review'); send(res, 200, { ok: true }); });
// görsel stili değiştirip içeriği baştan yazdır (ör. konu 3B düzeneklere uymadıysa)
on('POST', '/api/projects/:id/style', async (req, res, { id }) => {
  const b = await readBody(req, 2000).catch(() => ({}));
  const ok = ['sade', 'sinema', 'deney', 'tarih', 'nasil', 'hikaye', 'pastel', 'fikra', 'mek3d', 'masal'];
  if (!ok.includes(b.visual_style)) return send(res, 400, { error: 'Geçersiz stil' });
  if (!await guard(res, id, ['failed', 'content_review', 'delivered'])) return;
  await db.update('projects', `id=eq.${q(id)}`, { visual_style: b.visual_style });
  background(id, 'content', []); send(res, 202, { ok: true });
});
// takılan çizimi yeniden başlat (eski GitHub işi sürse bile sonuçları kabul edilmez)
on('POST', '/api/projects/:id/render/restart', async (req, res, { id }) => {
  if (!await guard(res, id, ['rendering'], false)) return;
  const j = await db.one('render_jobs', `project_id=eq.${q(id)}&order=created_at.desc&select=id,format,status`);
  if (j && !['done', 'failed'].includes(j.status)) await db.update('render_jobs', `id=eq.${q(j.id)}`, { status: 'failed', error: 'Kullanıcı yeniden başlattı', finished_at: now() });
  await startRender(id, j && j.format); send(res, 202, { ok: true });
});
on('POST', '/api/projects/:id/retry', async (req, res, { id }) => {
  if (!await guard(res, id, ['failed'])) return;
  const p = await db.one('projects', `id=eq.${q(id)}`); const stage = (p.error || '').split('|')[0];
  let args = [];
  if (stage === 'render') { const lj = await db.one('render_jobs', `project_id=eq.${q(id)}&order=created_at.desc&select=format`); if (lj && lj.format) args = [lj.format]; }
  background(id, STEPS[stage] ? stage : 'content', args); send(res, 202, { ok: true });
});

/* Claude üretim işçisi (generate.yml) uç noktaları — görev jetonuyla korunur */
async function taskAuth(req, taskId) {
  const token = new URL(req.url, 'http://x').searchParams.get('token');
  const t = await db.one('gen_tasks', `id=eq.${q(taskId)}`);
  if (!t || !token || !safeEq(token, t.token) || ['done', 'failed'].includes(t.status)) return null;
  return t;
}
on('GET', '/api/task/:taskId', async (req, res, { taskId }) => {
  const t = await taskAuth(req, taskId); if (!t) return send(res, 403, { error: 'Geçersiz görev' });
  await db.update('gen_tasks', `id=eq.${q(taskId)}`, { status: 'running' });
  if (t.kind === 'audit') return send(res, 200, { items: t.items, model: t.model, system: audit.AUDIT_SYSTEM, bundle: await bundleFor(t.project_id, false, 'dikey', t.meta && t.meta.version_id) });
  if (t.kind === 'thumbs') { const items = []; for (const it of t.items) { const j = await db.one('render_jobs', `project_id=eq.${q(it.project_id)}&status=eq.done&order=created_at.desc&select=output_path`); if (j && j.output_path) items.push({ ...it, video_url: await storage.signedUrl(j.output_path, 3600) }); } return send(res, 200, { items }); }
  send(res, 200, { items: t.items, model: t.model });
}, true);
// görev ilerlemesi: sayı + (uzun Claude işlerinde) aşama, son iş ve canlı önizleme karesi
async function ilerleme(t, b) {
  const eski = t.progress || {}, o = { done: +b.done || 0, total: +b.total || 0 }, m = (v, n) => String(v || '').slice(0, n);
  if (!Array.isArray(b.asamalar)) return eski.asamalar ? { ...eski, ...o } : o;
  Object.assign(o, { asamalar: b.asamalar.slice(0, 8).map(x => m(x, 60)), asama: Math.max(0, Math.min(8, Math.round(+b.asama || 0))), is: m(b.is, 160), tur: Math.round(+b.tur || 0), at: now(), onizleme: eski.onizleme || null });
  if (typeof b.onizleme === 'string' && b.onizleme.length < 1.9e6) {
    const buf = Buffer.from(b.onizleme, 'base64');
    if (buf[0] === 0xff && buf[1] === 0xd8) try { const p = `audio/canli/${t.id}-${Date.now().toString(36)}.jpg`; await storage.upload(p, buf, 'image/jpeg'); if (eski.onizleme) storage.remove([eski.onizleme]).catch(() => {}); o.onizleme = p; } catch (e) { console.error('Canlı önizleme:', e.message); }
  }
  return o;
}
on('POST', '/api/task/:taskId/progress', async (req, res, { taskId }) => {
  const t = await taskAuth(req, taskId); if (!t) return send(res, 403, { error: 'Geçersiz görev' });
  const b = await readBody(req);
  await db.update('gen_tasks', `id=eq.${q(taskId)}`, { progress: await ilerleme(t, b) });
  send(res, 200, { ok: true });
}, true);
on('POST', '/api/task/:taskId/upload-url', async (req, res, { taskId }) => {
  const t = await taskAuth(req, taskId); if (!t) return send(res, 403, { error: 'Geçersiz görev' });
  const { name } = await readBody(req);
  const p = t.kind === 'thumbs' ? `covers/${String(name || 'x.jpg').replace(/[^\w.-]/g, '_')}` : `audit/${t.project_id}/${(t.meta && t.meta.version_id) || 'x'}/${String(name || 'img.jpg').replace(/[^\w.-]/g, '_')}`;
  send(res, 200, { url: await storage.signedUploadUrl(p), path: p });
}, true);
on('POST', '/api/task/:taskId/result', async (req, res, { taskId }) => {
  const t = await taskAuth(req, taskId); if (!t) return send(res, 403, { error: 'Geçersiz görev' });
  const b = await readBody(req, 20e6);
  if (t.kind === 'audit') await saveAudit(t, b);
  if (t.kind === 'thumbs') for (const r of b.results || []) if (r && r.path && /^covers\/[\w-]+\.jpg$/.test(r.path)) await db.update('projects', `id=eq.${q(r.project_id)}`, { thumb_path: r.path, thumb_at: now() });
  if (b.error) await db.update('gen_tasks', `id=eq.${q(taskId)}`, { status: 'failed', error: String(b.error).slice(0, 900), finished_at: now() });
  else await db.update('gen_tasks', `id=eq.${q(taskId)}`, { status: 'done', results: b.results, finished_at: now() });
  send(res, 200, { ok: true });
}, true);

async function saveAudit(t, b) {
  const vid = t.meta && t.meta.version_id; if (!vid) return;
  const v = await db.one('versions', `id=eq.${q(vid)}&select=id,audit`); if (!v) return;
  const a = v.audit || { scenes: {} }; a.scenes = a.scenes || {};
  if (b.error) { a.status = 'failed'; a.error = String(b.error).slice(0, 500); }
  else {
    for (const r of b.results || []) {
      if (!r || !r.k) continue;
      let rep = null; try { rep = audit.normalize(r.text ? claude.extractJson(r.text) : null); } catch { }
      a.scenes[r.k] = rep ? { ...rep, sheet: r.sheet || null } : { severity: 'bilinmiyor', summary: 'Bu sahne denetlenemedi' + (r.error ? ': ' + String(r.error).slice(0, 120) : ''), issues: [], fix_note: '', sheet: r.sheet || null };
    }
    a.status = 'done'; a.finished_at = now();
  }
  await db.update('versions', `id=eq.${v.id}`, { audit: a });
  if (!b.error) await logClaude(t.project_id, (b.results || []).map(r => r && r.usage), 'denetim');
  await db.update('gen_tasks', `id=eq.${q(t.id)}`, { consumed: true });
}

/* render işçisi (GitHub Actions) uç noktaları — iş jetonuyla korunur */
async function jobAuth(req, jobId) {
  const token = new URL(req.url, 'http://x').searchParams.get('token') || req.headers['x-job-token'];
  const job = await db.one('render_jobs', `id=eq.${q(jobId)}`);
  if (!job || !token || !safeEq(token, job.token) || ['done', 'failed'].includes(job.status)) return null;
  return job;
}
on('GET', '/api/render/:jobId/bundle', async (req, res, { jobId }) => {
  const job = await jobAuth(req, jobId); if (!job) return send(res, 403, { error: 'Geçersiz iş' });
  await db.update('render_jobs', `id=eq.${q(jobId)}`, { status: 'running', started_at: now() });
  send(res, 200, await bundleFor(job.project_id, true, job.format));
}, true);
on('POST', '/api/render/:jobId/upload-url', async (req, res, { jobId }) => {
  const job = await jobAuth(req, jobId); if (!job) return send(res, 403, { error: 'Geçersiz iş' });
  const b = await readBody(req).catch(() => ({}));
  const p = b && b.kind === 'thumb' ? `covers/${job.project_id}.jpg` : `videos/${job.project_id}/${job.id}.mp4`;
  send(res, 200, await storage.uploadTarget(p));
}, true);
on('POST', '/api/render/:jobId/status', async (req, res, { jobId }) => {
  const job = await jobAuth(req, jobId); if (!job) return send(res, 403, { error: 'Geçersiz iş' });
  const b = await readBody(req);
  if (b.thumb && /^covers\/[\w-]+\.jpg$/.test(b.thumb)) { await db.update('projects', `id=eq.${q(job.project_id)}`, { thumb_path: b.thumb, thumb_at: now() }); return send(res, 200, { ok: true }); }
  if (b.status === 'done') {
    await db.update('render_jobs', `id=eq.${q(jobId)}`, { status: 'done', progress: 100, output_path: b.path, finished_at: now() });
    await setStatus(job.project_id, 'delivered');
    db.one('projects', `id=eq.${q(job.project_id)}&select=publish_status`).then(pp => { if (pp && !pp.publish_status) runPublishBg(job.project_id, null); }).catch(() => {});
  } else if (b.status === 'failed') {
    await db.update('render_jobs', `id=eq.${q(jobId)}`, { status: 'failed', error: String(b.error || '').slice(0, 900), finished_at: now() });
    await setStatus(job.project_id, 'failed', { error: 'render|' + String(b.error || 'Render başarısız').slice(0, 800) });
  } else await db.update('render_jobs', `id=eq.${q(jobId)}`, { progress: Math.max(0, Math.min(99, +b.progress || 0)) });
  send(res, 200, { ok: true });
}, true);

/* ---------- sunucu ---------- */
// Yerel disk dosyaları: imzalı GET (video için Range desteğiyle) ve imzalı PUT (render yüklemesi)
const FMIME = { mp4: 'video/mp4', mp3: 'audio/mpeg', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', json: 'application/json' };
async function serveFile(req, res, url) {
  let p; try { p = decodeURIComponent(url.pathname.slice(7)); } catch { return send(res, 400, 'Geçersiz'); }
  const m = url.searchParams.get('m') === 'put' ? 'put' : 'get';
  if (!LOCAL.check(p, url.searchParams.get('e'), url.searchParams.get('s'), m)) return send(res, 403, { error: 'Bağlantının süresi dolmuş' });
  let f; try { f = LOCAL.file(p); } catch { return send(res, 400, 'Geçersiz'); }
  if (m === 'put') {
    if (req.method !== 'PUT' && req.method !== 'POST') return send(res, 405, 'PUT');
    await fs.promises.mkdir(path.dirname(f), { recursive: true }); const tmp = f + '.yukleniyor';
    await new Promise((ok, no) => { const w = fs.createWriteStream(tmp); req.pipe(w); w.on('finish', ok); w.on('error', no); req.on('error', no); });
    await fs.promises.rename(tmp, f); return send(res, 200, { Key: p });
  }
  let st; try { st = await fs.promises.stat(f); } catch { return send(res, 404, { error: 'Dosya yok' }); }
  const type = FMIME[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream', size = st.size;
  const hd = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600' };
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r) { let a = r[1] === '' ? size - +r[2] : +r[1], b = r[1] === '' || r[2] === '' ? size - 1 : Math.min(+r[2], size - 1); if (a < 0) a = 0;
    if (a > b || a >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...hd, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 }); if (req.method === 'HEAD') return res.end(); return fs.createReadStream(f, { start: a, end: b }).pipe(res); }
  res.writeHead(200, { ...hd, 'Content-Length': size }); if (req.method === 'HEAD') return res.end(); fs.createReadStream(f).pipe(res);
}
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        const m = r.method === req.method && url.pathname.match(r.re);
        if (!m) continue;
        req.user = await auth.userFromToken(auth.tokenOf(req));
        const u = req.user, A = r.access;
        if (A !== 'public') {
          if (!u) return send(res, 401, { error: 'Giriş gerekli' });
          if (A === 'admin' && !isAdmin(u)) return send(res, 403, { error: 'Yalnızca yönetici' });
          if (A === 'student' && u.role !== 'student') return send(res, 403, { error: 'Bu sayfa öğrenciler içindir' });
          if (A === 'teacher') {
            if (u.role === 'student') return send(res, 403, { error: 'Bu sayfa öğretmenler içindir' });
            if (u.role === 'teacher' && u.status !== 'active') return send(res, 403, { error: 'Öğretmen başvurunuz henüz onaylanmadı' });
            const pm = url.pathname.match(/^\/api\/projects\/([0-9a-f-]{36})(\/|$)/);
            if (pm && !isAdmin(u)) { const own = await db.one('projects', `id=eq.${q(pm[1])}&select=owner_id`); if (!own || own.owner_id !== u.id) return send(res, 404, { error: 'Bulunamadı' }); }
          }
        }
        return await r.handler(req, res, m.groups || {});
      }
      return send(res, 404, { error: 'Yok' });
    }
    if (url.pathname === '/healthz') return send(res, 200, 'ok');
    if (url.pathname.startsWith('/files/') && LOCAL.enabled()) return serveFile(req, res, url);
    // Android uygulaması (TWA) alan adı doğrulaması: uygulama imza parmak izi ortam değişkeninden
    if (url.pathname === '/.well-known/assetlinks.json') {
      const fps = String(process.env.ANDROID_CERT_SHA256 || 'F8:55:D1:5C:DC:50:F8:82:F3:9D:CA:DB:90:38:98:A6:AF:FC:91:DE:D1:E4:70:D1:62:FD:AF:1E:86:FF:2D:ED').split(',').map(s => s.trim()).filter(Boolean);
      return send(res, 200, fps.length ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: process.env.ANDROID_PACKAGE || 'tr.egitimstudyosu.app', sha256_cert_fingerprints: fps } }] : []);
    }
    // Kıssa/çizgi film tasarım önizlemesi: aynı çizim motoru tarayıcıda (saf modül, düğüm bağımlılığı yok)
    if (url.pathname === '/masal/masal.mjs') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }); return fs.createReadStream(path.join(__dirname, 'render', 'kukla', 'masal.mjs')).pipe(res); }
    // 3B mekanizma sahnesi tarayıcı önizlemesi için (render/mek3d + yazı tipleri)
    if (/^\/mek3d\//.test(url.pathname)) {
      const MK3 = path.join(__dirname, 'render', 'mek3d'), name = url.pathname.slice(7);
      let f = name.startsWith('fonts/') ? [path.join(__dirname, 'render/kukla/fonts', path.basename(name)), path.join(__dirname, 'render/shorts/fonts', path.basename(name))].find(x => fs.existsSync(x)) : path.normalize(path.join(MK3, name));
      if (!f || !(f.startsWith(MK3) || f.includes(path.sep + 'fonts' + path.sep)) || !/\.(js|html|ttf)$/.test(f) || !fs.existsSync(f) || /cek\.mjs$/.test(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': f.endsWith('.ttf') ? 'font/ttf' : MIME[path.extname(f)] || 'text/plain', 'Cache-Control': f.endsWith('.ttf') || f.includes('vendor') ? 'public, max-age=86400' : 'no-cache' });
      return fs.createReadStream(f).pipe(res);
    }
    let file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (/^\/izle\/[\w-]+\/?$/.test(url.pathname)) file = path.join(PUBLIC, 'izle.html');
    else if (/^\/test\/[\w-]+\/?$/.test(url.pathname)) file = path.join(PUBLIC, 'test.html');
    else if (/^\/calisma\/[\w-]+\/?$/.test(url.pathname)) file = path.join(PUBLIC, 'calisma.html');
    else if (/^\/sinema\/?$/.test(url.pathname)) file = path.join(PUBLIC, 'sinema.html');
    else if (/^\/shorts\/?$/.test(url.pathname)) file = path.join(PUBLIC, 'shorts.html');
    else if (/^\/podcast\/?$/.test(url.pathname)) file = path.join(PUBLIC, 'podcast.html');
    else if (/^\/kukla\/?$/.test(url.pathname)) file = path.join(PUBLIC, 'kukla.html');
    else if (/^\/youtube\/?$/.test(url.pathname)) file = path.join(PUBLIC, 'youtube.html');
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html');
    const hdr = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
    if (file.endsWith('sw.js')) hdr['Service-Worker-Allowed'] = '/';
    if (file.includes(path.sep + 'icons' + path.sep)) hdr['Cache-Control'] = 'public, max-age=604800';
    res.writeHead(200, hdr);
    fs.createReadStream(file).pipe(res);
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500, { error: e.message }); }
}).listen(PORT, () => { console.log('Sunucu hazır: ' + PORT); seedAdmin().catch(e => console.error('seedAdmin', e)); resumePending().catch(e => console.error('resume', e)); resumeQuiz().catch(e => console.error('resumeQuiz', e)); });
