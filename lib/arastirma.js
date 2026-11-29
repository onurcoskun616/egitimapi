// Sinema → Araştırma (yalnızca yönetici): bir dizi bölümünün tarihî olaylarını kaynağa dayalı hazırlar.
// kaynak ajanları (Osmanlı · Mısır/Arap · Avrupa · Levant/Balkan, web araması açık, paralel) → hakem (olay kartları)
// → senarist (bölüm senaryosu) → bağımsız tarih editörü (kontrol) → perde perde Sinema film projeleri.
// Claude adımları generate.yml'de (gen_tasks) aboneliğinizle çalışır. Tablo kendi sunucuda açılışta otomatik kurulur.
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const R = require('./arastirma-prompts');
const A = require('./ajan-prompts');

module.exports = function arastirma({ on, db, q, send, readBody, ctxFor, logClaude, now, startFilm }) {
  const T = 'sinema_arastirma';
  const STAGES = ['research', 'cards', 'script', 'check', 'done'];
  const STAGE_NAMES = { research: 'Kaynak araştırması', cards: 'Olay kartları (hakem)', script: 'Bölüm senaryosu', check: 'Tarih kontrolü', done: 'Tamamlandı' };
  const FIELDS = ['title', 'period', 'scope', 'seed', 'notes', 'narrator', 'duration', 'agents', 'stage', 'status', 'progress', 'error', 'reports', 'cards', 'dropped', 'gaps', 'summary', 'script', 'review', 'projects', 'meta', 'package', 'continuity', 'lexicon'];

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

  // Senaryonun düz metni (telaffuz ajanı için): anlatım, diyalog, kadro adları
  const scriptText = s => [s.title, ...(s.cast || []).map(c => c.name), ...(s.acts || []).flatMap(a => a.scenes.flatMap(x => [x.place, x.narration, ...(x.dialogue || []).map(d => d.who + ': ' + d.line)]))].filter(Boolean).join('\n').slice(0, 30000);
  // Perde başlarının zaman damgaları (YouTube bölüm başlıkları)
  const fmt = sec => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
  function chaptersOf(s) { let t = 0; return (s.acts || []).map(a => { const c = { t: fmt(t), name: a.name }; t += a.scenes.reduce((b, x) => b + (+x.sec || 0), 0); return c; }); }
  // Açıklamaya eklenecek kaynakça: onaylı kartların bağlantılı kaynakları (uydurma riski yok; ajanların açtığı sayfalar)
  function sourcesOf(r) {
    const seen = new Set(), out = [];
    for (const c of R.approvedCards(r)) for (const s of c.sources || []) { if (!s.url || seen.has(s.url)) continue; seen.add(s.url); out.push({ title: s.title || s.url, author: s.author || '', url: s.url, kind: s.kind || '' }); }
    return out.sort((a, b) => (a.kind === 'birincil' ? 0 : 1) - (b.kind === 'birincil' ? 0 : 1)).slice(0, 40);
  }
  // Dizinin öbür bölümleri (süreklilik ajanı için): kadro, olay başlıkları, kurgu
  async function otherEpisodes(r) {
    const rows = await db.select(T, `select=id,title,period,script,cards&id=neq.${q(r.id)}&order=created_at.asc&limit=60`).catch(() => []);
    return rows.filter(x => x.script).map(x => ({ title: x.script.title || x.title, period: x.period, cast: (x.script.cast || []).map(c => ({ name: c.name, role: c.role, look_en: c.look_en })), events: R.approvedCards(x).map(c => `${c.date_text || c.date} · ${c.title}`).slice(0, 60), fiction: x.script.fiction || [] }));
  }
  // Öbür bölümlerde belirlenmiş yazım ve telaffuzlar: dizi boyunca aynı kalsın
  async function seriesLexicon(exceptId) {
    const rows = await db.select(T, `select=lexicon&id=neq.${q(exceptId)}`).catch(() => []);
    const m = new Map();
    for (const x of rows) for (const e of (x.lexicon && x.lexicon.entries) || []) if (!m.has(e.w)) m.set(e.w, { w: e.w, say: e.say });
    return [...m.values()].slice(0, 200);
  }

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
        // Yeni kart eklenince kimlikler kayar (E05 → E06); onay ve notlar kimlikle değil tarih + başlıkla eşleşir
        const sig = c => `${c.date || ''}|${String(c.title || '').toLocaleLowerCase('tr').trim()}`;
        const old = Object.fromEntries((x.cards || []).map(c => [sig(c), c]));
        x.cards = j.cards.map(c => { const o = old[sig(c)]; return { ...c, kind: c.kind === 'baglam' ? 'baglam' : 'ana', status: (o && o.status) || 'bekliyor', user_note: (o && o.user_note) || '' }; });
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
    // Tarih editörü + süreklilik + isim/telaffuz + YouTube paketleme: dört ajan aynı GitHub Actions işinde paralel çalışır
    async check(id) {
      const r = await one(id);
      if (!r.script) throw new Error('Kontrol edilecek senaryo yok');
      const others = await otherEpisodes(r);
      const chapters = chaptersOf(r.script);
      const known = await seriesLexicon(r.id);
      await progress(id, 'Tarih editörü, süreklilik, telaffuz ve YouTube paketleme ajanları çalışıyor (GitHub Actions, 2–5 dk)…');
      const items = [
        { system: R.EDITOR_SYSTEM, user: R.editorUser(r) },
        { system: A.CONTINUITY_SYSTEM, user: A.continuityUser(r, others) },
        { system: A.LEXICON_SYSTEM, user: A.lexiconUser(scriptText(r.script), known) },
        { system: A.PACKAGE_SYSTEM, user: A.packageUser(r, chapters) },
      ];
      const res = await ctxFor(null, 'arastirma_kontrol').viaActions(items, await model());
      logClaude(null, res.map(x => x && x.usage), 'araştırma: kontrol ajanları').catch(() => {});
      const out = res.map(x => { try { return parse(x); } catch (e) { return { error: String(e.message).slice(0, 300) }; } });
      if (out[0].error) throw new Error('Tarih editörü: ' + out[0].error);
      await mutate(id, x => {
        x.review = { ...out[0], at: now() };
        x.continuity = { ...out[1], at: now() };
        x.lexicon = out[2].error ? x.lexicon : { spelling: out[2].spelling || [], entries: (out[2].entries || []).filter(e => e && e.w && e.say), at: now() };
        x.package = out[3].error ? { error: out[3].error } : { ...out[3], chapters: chapters.map((c, i) => ({ t: c.t, name: ((out[3].chapters || [])[i] || {}).name || c.name })), sources: sourcesOf(x), at: now() };
      });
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
      case 'agent': if (!R.AGENTS[b.agent]) return send(res, 400, { error: 'Bilinmeyen ajan' });
        // Sonradan eklenen ajan (ör. Dönemin dünyası) dosyanın ajan listesine girer
        await mutate(id, x => { const a = x.agents || Object.keys(R.AGENTS).filter(k => k !== b.agent); if (!a.includes(b.agent)) x.agents = [...a, b.agent]; });
        start(id, 'research', { only: b.agent }); break;
      case 'regenerate':
        if (!['cards', 'script'].includes(r.stage)) return send(res, 400, { error: 'Bu aşamada kullanılamaz' });
        start(id, r.stage, { feedback: String(b.feedback || 'Daha iyi bir versiyon yaz.').slice(0, 4000) }); break;
      case 'fix': { // tarih editörünün, süreklilik ajanının ve yazım birliğinin bulduklarını senariste uygulat (ayrıca kancayı/sonu iyileştir isteğe bağlı)
        const ed = (r.review && r.review.issues) || [], unc = (r.review && r.review.uncovered_cards) || [];
        const co = (r.continuity && r.continuity.issues) || [], sp = (r.lexicon && r.lexicon.spelling) || [];
        const pk = b.package && r.package ? [r.package.hook, r.package.cliffhanger].filter(h => h && h.verdict === 'zayif' && h.suggest).map(h => h.suggest) : [];
        if (!ed.length && !unc.length && !co.length && !sp.length && !pk.length) return send(res, 400, { error: 'Uygulanacak düzeltme yok' });
        const parts = [];
        if (ed.length) parts.push('Tarih editörünün bulduğu sorunları düzelt: ' + JSON.stringify(ed));
        if (unc.length) parts.push('Senaryoda kullanılmayan kartları da işle: ' + unc.join(', '));
        if (co.length) parts.push('Süreklilik sorunlarını düzelt (dizinin öbür bölümleriyle çelişenler): ' + JSON.stringify(co));
        if (sp.length) parts.push('Adların yazımını birleştir; her yerde şu yazımı kullan: ' + JSON.stringify(sp.map(x => ({ kullan: x.use, yerine: x.variants }))));
        if (pk.length) parts.push('Açılış kancasını ve bölüm sonunu tarihî gerçeğe sadık kalarak şu önerilere göre güçlendir: ' + JSON.stringify(pk));
        start(id, 'script', { feedback: parts.join(' ') });
        break;
      }
      case 'goto':
        if (!STAGES.includes(b.stage) || STAGES.indexOf(b.stage) > STAGES.indexOf(r.stage)) return send(res, 400, { error: 'Geçersiz aşama' });
        await mutate(id, x => { x.stage = b.stage; x.status = 'review'; x.error = null; }); break;
      case 'save': await mutate(id, x => {
        for (const k of ['title', 'period', 'scope', 'seed', 'notes', 'narrator']) if (b[k] !== undefined) x[k] = String(b[k]).slice(0, k === 'seed' ? 20000 : 4000);
        if (b.duration !== undefined) x.duration = Math.max(5, Math.min(60, +b.duration || 25));
        if (Array.isArray(b.agents)) x.agents = b.agents.filter(k => R.AGENTS[k]);
        if (Array.isArray(b.lexicon)) x.lexicon = { ...(x.lexicon || {}), entries: b.lexicon.filter(e => e && e.w && e.say).map(e => ({ w: String(e.w).slice(0, 80), say: String(e.say).slice(0, 80), note: String(e.note || '').slice(0, 200) })).slice(0, 300) };
        if (Array.isArray(b.cards)) {
          const m = Object.fromEntries(b.cards.map(c => [c.id, c]));
          x.cards = (x.cards || []).map(c => m[c.id] ? { ...c, status: ['bekliyor', 'onaylandi', 'cikarildi'].includes(m[c.id].status) ? m[c.id].status : c.status, certainty: ['kesin', 'rivayet', 'tartismali'].includes(m[c.id].certainty) ? m[c.id].certainty : c.certainty, user_note: String(m[c.id].user_note || '').slice(0, 1000) } : c);
        }
      }); break;
      default: return send(res, 400, { error: 'Bilinmeyen işlem' });
    }
    send(res, 200, { ok: true });
  }, 'admin');
  // Dizi oyuncu kadrosu: bir perdede yüzü görünecek karakterleri bulur; daha önce bu diziden üretilmiş bir filmde
  // görseli çizilmiş olanları aynı görselle taşır (yüz bölümler ve perdeler boyunca aynı kalır), yenilerini "referans görseli üret" açık gönderir.
  const TITLES = new Set(['pasa', 'efendi', 'bey', 'aga', 'seyyid', 'sultan', 'sehzade', 'general', 'amiral', 'kaptan', 'sir', 'lord', 'baron', 'mustafa', 'mehmed', 'mehmet', 'ahmed', 'ahmet', 'ali', 'muhammed']);
  const norm = t => String(t || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  // Ayırt edici ad parçaları: unvanlar, yaygın adlar ve memleket lakapları (Kavalalı, Halepli, Bosnalı…) sayılmaz
  const keyTokens = name => norm(name).split(' ').filter(w => w.length >= 4 && !TITLES.has(w) && !(w.length >= 6 && /l[iu]$/.test(w)));
  // Aynı kişi: adlar birebir aynı ya da kısa adın bütün ayırt edici parçaları uzun adda var ("Napolyon" ↔ "Napolyon Bonapart").
  // Tek bir ortak parça yetmez; ayırt edici parçası olmayan adlar yalnızca birebir eşleşir.
  const HONOR = new Set(['pasa', 'efendi', 'bey', 'aga', 'seyyid', 'sultan', 'sehzade', 'general', 'amiral', 'kaptan', 'sir', 'lord', 'baron', 'hz']);
  const core = name => norm(name).split(' ').filter(w => w && !HONOR.has(w) && !(w.length >= 6 && /l[iu]$/.test(w))).join(' ');
  const sameName = (a, b) => {
    const A = norm(a), B = norm(b); if (A === B) return true;
    const ca = core(a), cb = core(b); if (ca && ca === cb) return true; // unvan ve memleket lakabı farkı: "Kavalalı Mehmed Ali Paşa" = "Mehmed Ali"
    const ta = keyTokens(a), tb = keyTokens(b); if (!ta.length || !tb.length) return false;
    const [short, long] = ta.length <= tb.length ? [ta, new Set(tb)] : [tb, new Set(ta)];
    return short.every(w => long.has(w));
  };
  const mentions = (text, name) => { const T = ' ' + norm(text) + ' '; const toks = keyTokens(name); return toks.length ? toks.some(w => T.includes(' ' + w + ' ')) : T.includes(' ' + norm(name) + ' '); };
  async function seriesFaces() {
    const rows = await db.select('sinema_projects', 'select=id,opts,characters,created_at&order=created_at.asc&limit=500').catch(() => []);
    const faces = [];
    for (const p of rows) {
      if (!p.opts || !p.opts.source) continue;
      for (const c of p.characters || []) if (c.image && c.name && !faces.some(f => sameName(f.name, c.name))) faces.push({ name: c.name, role: c.role, about: c.about, look_en: c.look_en, image: c.image, src_ref: c.src_ref || null, voice: c.voice, from: p.id });
    }
    return faces;
  }
  async function castFor(r, actIndex) {
    const acts = r.script.acts || [], act = acts[actIndex];
    const actText = act.scenes.map(s => [s.what, s.narration, s.visual, ...(s.dialogue || []).map(d => d.who + ' ' + d.line)].join(' ')).join(' ');
    const allScenes = acts.flatMap(a => a.scenes);
    const faces = await seriesFaces();
    const people = [];
    const add = (name, info) => { if (!name || people.some(x => sameName(x.name, name))) return; people.push({ name, ...info }); };
    const hasCast = Array.isArray(r.script.cast) && r.script.cast.length && allScenes.some(s => Array.isArray(s.who));
    if (hasCast) {
      // 1) Senaristin kadrosu: yalnızca bu perdede "who" alanında açıkça ekranda görünenler (adı anlatımda geçen ama görünmeyen girmez)
      for (const c of r.script.cast.filter(c => c.on_screen !== false)) {
        const here = act.scenes.filter(s => (s.who || []).some(w => sameName(w, c.name))).length;
        const total = allScenes.filter(s => (s.who || []).some(w => sameName(w, c.name))).length;
        if (here) add(c.name, { role: c.role, look_en: c.look_en, voice: c.voice, here, total });
      }
    } else {
      // 2) Kadrosu olmayan eski senaryolar: bu diziden daha önce çizilmiş yüzler, perdede adı geçiyorsa
      for (const f of faces) if (mentions(actText, f.name)) add(f.name, { role: f.role, look_en: f.look_en, voice: f.voice, here: 1, total: 2 });
    }
    for (const x of people) x.face = faces.find(f => sameName(f.name, x.name)) || null;
    // Perdede yüzü görünen bütün adlı karakterler kadroya girer (dizinin ilerisinde yeniden görünebilirler);
    // çizilmiş yüzü olanlar, sonra bu perdede ve bölümde en çok görünenler öncelikli; en fazla 6 (Sinema sınırı)
    const pick = people.sort((a, b) => (!!b.face - !!a.face) || ((b.here || 0) - (a.here || 0)) || ((b.total || 0) - (a.total || 0))).slice(0, 6);
    return pick.map((x, i) => {
      const f = x.face;
      const m = { id: 'k' + (i + 1), name: (f && f.name) || x.name, desc: [x.role || (f && f.role), f && f.about].filter(Boolean).join(' — ').slice(0, 300), look_en: (f && f.look_en) || x.look_en || '', voice: (f && f.voice) || x.voice || 'erkek', path: (f && f.src_ref) || null };
      if (f) m.image = f.image;
      return m;
    });
  }
  // Senaryoyu okunur ve yazdırılabilir sayfa olarak ver (tarayıcıda "PDF olarak kaydet")
  on('GET', B + '/:id/senaryo', async (req, res, { id }) => {
    const r = await db.one(T, `id=eq.${q(id)}`);
    if (!r) return send(res, 404, 'Bulunamadı');
    if (!r.script) return send(res, 400, 'Bu bölümün henüz senaryosu yok');
    send(res, 200, require('./senaryo-pdf').senaryoHtml(r, R.approvedCards(r)), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  }, 'admin');
  on('GET', B + '/:id/kadro', async (req, res, { id }) => {
    const r = await one(id); if (!r || !r.script) return send(res, 200, []);
    send(res, 200, await Promise.all((r.script.acts || []).map(async (a, i) => (await castFor(r, i)).map(m => ({ name: m.name, carried: !!m.image })))));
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
      cast: await castFor(r, +b.act), places: [], source, lexicon: ((r.lexicon && r.lexicon.entries) || []).map(e => ({ w: e.w, say: e.say })),
    };
    const topic = `${r.script.title} — ${act.name}: ${act.scenes.map(s => s.what).join(' ')}`.slice(0, 2000);
    const p = await db.insert('sinema_projects', { owner_id: req.user.id, topic, title: `${r.script.title} · ${act.name}`.slice(0, 60), opts, auto: false, stage: 'script', status: 'working' });
    await mutate(id, x => { x.projects = [...(x.projects || []), { id: p.id, act: act.name, at: now() }]; });
    startFilm(p.id, 'script');
    send(res, 200, p);
  }, 'admin');
};
