// Sinema → Araştırma (yalnızca yönetici): bir dizi bölümünün tarihî olaylarını kaynağa dayalı hazırlar.
// kaynak ajanları (Osmanlı · Mısır/Arap · Avrupa · Levant/Balkan, web araması açık, paralel) → hakem (olay kartları)
// → senarist (bölüm senaryosu) → bağımsız tarih editörü (kontrol) → perde perde Sinema film projeleri.
// Claude adımları generate.yml'de (gen_tasks) aboneliğinizle çalışır. Tablo kendi sunucuda açılışta otomatik kurulur.
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const R = require('./arastirma-prompts');

module.exports = function arastirma({ on, db, q, send, readBody, ctxFor, logClaude, now, startFilm }) {
  const T = 'sinema_arastirma';
  const STAGES = ['research', 'cards', 'script', 'check', 'done'];
  const STAGE_NAMES = { research: 'Kaynak araştırması', cards: 'Olay kartları (hakem)', script: 'Bölüm senaryosu', check: 'Tarih kontrolü', done: 'Tamamlandı' };
  const FIELDS = ['title', 'period', 'scope', 'seed', 'notes', 'narrator', 'duration', 'agents', 'stage', 'status', 'progress', 'error', 'reports', 'cards', 'dropped', 'gaps', 'summary', 'script', 'review', 'projects', 'meta'];

  (function migrate() {
    if (!process.env.DB_REST_URL) return;
    const r = spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', process.env.PGDATABASE || 'egitim', '-f', path.join(__dirname, '..', 'deploy', 'arastirma.sql')], { encoding: 'utf8', timeout: 30000 });
    if (r.status === 0) console.log('Araştırma: tablo hazır');
    else console.error('Araştırma: tablo oluşturulamadı —', (r.stderr || (r.error && r.error.message) || '').slice(0, 300));
  })();

  const one = id => db.one(T, `id=eq.${q(id)}`);
  const locks = new Map();
  async function mutate(id, fn) {
    const prev = locks.get(id) || Promise.resolve();
    let release; const mine = new Promise(r => release = r);
    locks.set(id, prev.then(() => mine));
    await prev;
    try {
      const r = await one(id);
      if (!r) throw new Error('Araştırma dosyası bulunamadı');
      const before = JSON.stringify(r);
      await fn(r);
      if (JSON.stringify(r) !== before) {
        const patch = {}; for (const k of FIELDS) patch[k] = r[k];
        patch.updated_at = now();
        await db.update(T, `id=eq.${q(id)}`, patch);
      }
      return r;
    } finally { release(); if (locks.get(id) === mine) locks.delete(id); }
  }
  const progress = (id, text) => mutate(id, r => { r.progress = { text }; }).catch(() => {});
  async function model() {
    const row = await db.one('settings', 'key=eq.sinema').catch(() => null);
    return (row && row.value && row.value.claude_model) || process.env.CLAUDE_MODEL || 'claude-opus-5-5';
  }
  function parse(res) {
    if (!res || res.error) throw new Error((res && res.error) || 'yanıt yok');
    return extractJson(res.text);
  }
  function extractJson(t) {
    const m = String(t).match(/```(?:json)?\s*([\s\S]*?)```/); const s = m ? m[1] : String(t);
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b < 0) throw new Error('Claude yanıtında JSON bulunamadı');
    return JSON.parse(s.slice(a, b + 1));
  }
  async function ask(id, kind, system, user, label) {
    await progress(id, `${label} (GitHub Actions'ta, birkaç dakika)…`);
    const [res] = await ctxFor(null, 'arastirma_' + kind).viaActions([{ system, user }], await model());
    if (res && res.usage) logClaude(null, [res.usage], 'araştırma: ' + kind).catch(() => {});
    try { return parse(res); } catch (e) { throw new Error('Claude: ' + e.message); }
  }

  // Girdilerin parmak izi: kartlar ya da raporlar değişmişse eski çıktı yeniden kullanılmaz
  const keyOf = v => crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16);
  const reportsKey = r => keyOf([r.seed, r.scope, r.period, Object.entries(r.reports || {}).filter(([, v]) => v && v.data).map(([k, v]) => [k, v.at])]);
  const cardsKey = r => keyOf([r.narrator, r.duration, r.notes, R.approvedCards(r).map(c => [c.id, c.certainty, c.user_note || '', c.summary])]);

  const RUN = {
    // Kaynak ajanları paralel çalışır (web araması açık). only: tek ajanı yeniden çalıştır.
    async research(id, { only }) {
      const r = await one(id);
      const keys = (only ? [only] : (r.agents || Object.keys(R.AGENTS))).filter(k => R.AGENTS[k]);
      if (!keys.length) throw new Error('Hiç kaynak ajanı seçilmemiş');
      const items = keys.map(k => ({ system: R.sourceSystem(k, 40), user: R.sourceUser(r), web: true, max_turns: 80, timeout_min: 75 }));
      await mutate(id, x => { x.reports = { ...(x.reports || {}) }; for (const k of keys) x.reports[k] = { status: 'working' }; });
      await progress(id, `${keys.length} kaynak ajanı web'de araştırıyor (GitHub Actions). Bu adım 10–40 dakika sürebilir; sayfayı kapatabilirsiniz.`);
      const results = await ctxFor(null, 'arastirma').viaActions(items, await model(), { timeoutMin: 95 });
      logClaude(null, results.map(x => x && x.usage), 'araştırma: kaynak ajanları').catch(() => {});
      await mutate(id, x => {
        keys.forEach((k, i) => {
          try { const data = parse(results[i]); x.reports[k] = { status: 'done', data, at: now(), events: (data.events || []).length }; }
          catch (e) { x.reports[k] = { status: 'error', error: String(e.message).slice(0, 500) }; }
        });
      });
    },
    async cards(id, { feedback }) {
      const r = await one(id);
      if (!feedback && r.cards && r.cards.length && (r.meta || {}).cards_key === reportsKey(r)) return;
      if (!Object.values(r.reports || {}).some(v => v && v.data)) throw new Error('Hiçbir ajanın raporu yok; önce kaynak araştırmasını tamamlayın');
      const j = await ask(id, 'hakem', R.REFEREE_SYSTEM, R.refereeUser(r, feedback), 'Hakem raporları karşılaştırıp olay kartlarını hazırlıyor');
      if (!Array.isArray(j.cards) || !j.cards.length) throw new Error('Hakem kart döndürmedi; tekrar deneyin');
      await mutate(id, x => {
        const old = Object.fromEntries((x.cards || []).map(c => [c.id, c]));
        x.cards = j.cards.map(c => ({ ...c, status: (old[c.id] && old[c.id].status) || 'bekliyor', user_note: (old[c.id] && old[c.id].user_note) || '' }));
        x.dropped = j.dropped || []; x.gaps = j.gaps || []; x.summary = j.summary || '';
        x.meta = { ...(x.meta || {}), cards_key: reportsKey(x) };
      });
    },
    async script(id, { feedback }) {
      const r = await one(id);
      if (!feedback && r.script && (r.meta || {}).script_key === cardsKey(r)) return;
      if (!R.approvedCards(r).length) throw new Error('Onaylı olay kartı yok');
      const j = await ask(id, 'senarist', R.WRITER_SYSTEM, R.writerUser(r, feedback), 'Senarist bölümü yazıyor');
      if (!Array.isArray(j.acts) || !j.acts.length) throw new Error('Senarist perde döndürmedi; tekrar deneyin');
      let n = 0; j.acts.forEach(a => (a.scenes = a.scenes || []).forEach(s => { s.n = ++n; }));
      await mutate(id, x => { x.script = j; x.review = null; x.meta = { ...(x.meta || {}), script_key: cardsKey(x) }; });
    },
    async check(id) {
      const r = await one(id);
      if (!r.script) throw new Error('Kontrol edilecek senaryo yok');
      const j = await ask(id, 'editor', R.EDITOR_SYSTEM, R.editorUser(r), 'Tarih editörü senaryoyu kartlarla karşılaştırıyor');
      await mutate(id, x => { x.review = { ...j, at: now() }; });
    },
    async done() {},
  };

  const running = new Set();
  function start(id, stage, args) {
    const key = id + ':' + stage;
    if (running.has(key)) return;
    running.add(key);
    (async () => {
      try {
        await mutate(id, x => { x.stage = stage; x.status = 'working'; x.error = null; x.progress = { text: 'Başlıyor…' }; x.meta = { ...(x.meta || {}), args: args || {} }; });
        await RUN[stage](id, args || {});
        await mutate(id, x => { x.status = 'review'; x.progress = null; x.meta = { ...(x.meta || {}), args: null }; });
      } catch (e) {
        console.error(`[araştırma ${id}] ${stage}:`, e.message);
        await mutate(id, x => { x.status = 'error'; x.error = e.message; x.progress = null; }).catch(() => {});
      } finally { running.delete(key); }
    })();
  }
  // Sunucu yeniden başlarsa yarım kalan işleri sürdür (aynı Claude görevi yeniden kullanılır)
  setTimeout(async () => {
    try { for (const r of await db.select(T, 'select=id,stage,meta&status=eq.working')) { console.log('Araştırma sürdürülüyor:', r.id, r.stage); start(r.id, r.stage, (r.meta && r.meta.args) || {}); } }
    catch (e) { console.error('Araştırma sürdürme:', e.message); }
  }, 6000);

  const B = '/api/sinema/arastirma';
  on('GET', B, async (req, res) => send(res, 200, await db.select(T, 'select=id,title,period,stage,status,created_at,updated_at&order=created_at.desc&limit=200')), 'admin');
  on('GET', B + '-ajanlar', async (req, res) => send(res, 200, Object.entries(R.AGENTS).map(([k, a]) => ({ k, name: a.name, lens: a.lens, scope: a.scope }))), 'admin');
  on('POST', B, async (req, res) => {
    const b = await readBody(req, 60000);
    if (!b.title || !b.period) return send(res, 400, { error: 'Bölüm adı ve dönem gerekli' });
    const agents = (Array.isArray(b.agents) ? b.agents : Object.keys(R.AGENTS)).filter(k => R.AGENTS[k]);
    if (!agents.length) return send(res, 400, { error: 'En az bir kaynak ajanı seçin' });
    const r = await db.insert(T, {
      title: String(b.title).slice(0, 200), period: String(b.period).slice(0, 200), scope: String(b.scope || '').slice(0, 2000),
      seed: String(b.seed || '').slice(0, 20000), notes: String(b.notes || '').slice(0, 4000), narrator: String(b.narrator || 'Cebertî').slice(0, 100),
      duration: Math.max(5, Math.min(60, +b.duration || 25)), agents, stage: 'research', status: 'working',
    });
    start(r.id, 'research');
    send(res, 200, r);
  }, 'admin');
  on('GET', B + '/:id', async (req, res, { id }) => {
    const r = await one(id); if (!r) return send(res, 404, { error: 'Araştırma dosyası bulunamadı' });
    send(res, 200, { ...r, stages: STAGES.map(k => ({ k, name: STAGE_NAMES[k] })), agent_names: Object.fromEntries(Object.entries(R.AGENTS).map(([k, a]) => [k, a.name])), running: [...running].some(k => k.startsWith(id)) });
  }, 'admin');
  on('DELETE', B + '/:id', async (req, res, { id }) => { await db.remove(T, `id=eq.${q(id)}`); send(res, 200, { ok: true }); }, 'admin');
  on('POST', B + '/:id/action', async (req, res, { id }) => {
    const b = await readBody(req, 200000);
    const r = await one(id); if (!r) return send(res, 404, { error: 'Araştırma dosyası bulunamadı' });
    if (r.status === 'working') return send(res, 409, { error: 'Bu aşama hâlâ çalışıyor, bitmesini bekleyin' });
    switch (b.action) {
      case 'approve': { const next = STAGES[STAGES.indexOf(r.stage) + 1]; if (!next) break; if (next === 'done') await mutate(id, x => { x.stage = 'done'; x.status = 'review'; }); else start(id, next); break; }
      case 'retry': start(id, r.stage); break;
      case 'agent': if (!R.AGENTS[b.agent]) return send(res, 400, { error: 'Bilinmeyen ajan' }); start(id, 'research', { only: b.agent }); break;
      case 'regenerate':
        if (!['cards', 'script'].includes(r.stage)) return send(res, 400, { error: 'Bu aşamada kullanılamaz' });
        start(id, r.stage, { feedback: String(b.feedback || 'Daha iyi bir versiyon yaz.').slice(0, 4000) }); break;
      case 'fix': // tarih editörünün bulduklarını senariste uygulat
        if (!r.review || !((r.review.issues || []).length || (r.review.uncovered_cards || []).length)) return send(res, 400, { error: 'Uygulanacak düzeltme yok' });
        start(id, 'script', { feedback: 'Tarih editörünün bulduğu sorunları düzelt: ' + JSON.stringify(r.review.issues || []) + ((r.review.uncovered_cards || []).length ? ' Senaryoda kullanılmayan kartları da işle: ' + r.review.uncovered_cards.join(', ') : '') });
        break;
      case 'goto':
        if (!STAGES.includes(b.stage) || STAGES.indexOf(b.stage) > STAGES.indexOf(r.stage)) return send(res, 400, { error: 'Geçersiz aşama' });
        await mutate(id, x => { x.stage = b.stage; x.status = 'review'; x.error = null; }); break;
      case 'save': await mutate(id, x => {
        for (const k of ['title', 'period', 'scope', 'seed', 'notes', 'narrator']) if (b[k] !== undefined) x[k] = String(b[k]).slice(0, k === 'seed' ? 20000 : 4000);
        if (b.duration !== undefined) x.duration = Math.max(5, Math.min(60, +b.duration || 25));
        if (Array.isArray(b.agents)) x.agents = b.agents.filter(k => R.AGENTS[k]);
        if (Array.isArray(b.cards)) {
          const m = Object.fromEntries(b.cards.map(c => [c.id, c]));
          x.cards = (x.cards || []).map(c => m[c.id] ? { ...c, status: ['bekliyor', 'onaylandi', 'cikarildi'].includes(m[c.id].status) ? m[c.id].status : c.status, certainty: ['kesin', 'rivayet', 'tartismali'].includes(m[c.id].certainty) ? m[c.id].certainty : c.certainty, user_note: String(m[c.id].user_note || '').slice(0, 1000) } : c);
        }
      }); break;
      default: return send(res, 400, { error: 'Bilinmeyen işlem' });
    }
    send(res, 200, { ok: true });
  }, 'admin');
  // Onaylı senaryonun bir perdesinden Sinema film projesi oluştur
  on('POST', B + '/:id/film', async (req, res, { id }) => {
    const b = await readBody(req);
    const r = await one(id);
    if (!r || !r.script) return send(res, 400, { error: 'Önce bölüm senaryosu yazılmalı' });
    const act = (r.script.acts || [])[+b.act];
    if (!act) return send(res, 400, { error: 'Perde bulunamadı' });
    const source = R.projectSource(r, act);
    const sec = act.scenes.reduce((a, s) => a + (+s.sec || 0), 0);
    const opts = {
      duration: Math.max(20, Math.min(300, +b.duration || sec || 180)), aspect: ['1:1', '16:9', '9:16'].includes(b.aspect) ? b.aspect : '16:9',
      tone: 'sinematik tarih draması, belgesel anlatım', narration: b.narration !== false, bridge: false, tempo: 'dengeli', look: '', motion: 'video',
      notes: `Dizi: Sultan ve Paşa. Anlatıcı: ${r.narrator || 'Cebertî'}. Kesin bilgi "-dı", rivayet "-mış"; kanlı ayrıntı yok; 1827–29 öncesi fes yok, 1844 öncesi beş köşeli yıldızlı resmî bayrak yok, ekranda sahte yazı yok.`,
      cast: [], places: [], source,
    };
    const topic = `${r.script.title} — ${act.name}: ${act.scenes.map(s => s.what).join(' ')}`.slice(0, 2000);
    const p = await db.insert('sinema_projects', { owner_id: req.user.id, topic, title: `${r.script.title} · ${act.name}`.slice(0, 60), opts, auto: false, stage: 'script', status: 'working' });
    await mutate(id, x => { x.projects = [...(x.projects || []), { id: p.id, act: act.name, at: now() }]; });
    startFilm(p.id, 'script');
    send(res, 200, p);
  }, 'admin');
};
