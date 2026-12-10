// GitHub Actions Claude işçisi: görevdeki istemleri Claude Code (abonelik jetonu) ile çalıştırır,
// yanıtları uygulamaya geri gönderir. Araç kullanımı kapalıdır (web: true istemlerde yalnızca web araması açılır).
import { spawn } from 'node:child_process';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { TASK_ID, API_BASE, TASK_TOKEN } = process.env;
const api = p => `${API_BASE.replace(/\/$/, '')}/api/task/${TASK_ID}${p}?token=${TASK_TOKEN}`;
const CONCURRENCY = 5;

function runClaude(system, user, model, dir, i, web, opt = {}) {
  // web: true istemlerde adım sınırı (max_turns, en fazla 120) ve süre sınırı (timeout_min, en fazla 90 dk) istemden gelebilir
  const turns = web ? Math.max(1, Math.min(120, +opt.max_turns || 30)) : 1;
  const limitMs = Math.max(1, Math.min(90, +opt.timeout_min || 40)) * 60 * 1000;
  return new Promise(async (ok) => {
    const sysFile = path.join(dir, `sys-${i}.txt`);
    await writeFile(sysFile, system);
    // web: true olan istemlerde (Shorts bilgi doğrulaması, Sinema araştırma ajanları) yalnızca web araması ve sayfa okuma açılır
    // images: istemle gelen görseller (ör. kukla karakter referansı) indirilir; Claude yalnızca Read aracıyla bunlara bakar
    let cwd;
    if (Array.isArray(opt.images) && opt.images.length) {
      cwd = await mkdtemp(path.join(dir, `img-${i}-`)); const names = [];
      for (const [j, u] of opt.images.slice(0, 16).entries()) {
        try { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); const ct = r.headers.get('content-type') || ''; const ext = /png/.test(ct) ? 'png' : /webp/.test(ct) ? 'webp' : 'jpg';
          const n = `gorsel-${j + 1}.${ext}`; await writeFile(path.join(cwd, n), Buffer.from(await r.arrayBuffer())); names.push(n); }
        catch (e) { console.error('Görsel indirilemedi:', e.message); }
      }
      if (!names.length) return ok({ error: 'görsel indirilemedi' });
      user = `${user}\n\nGörsel dosyaları (bu klasörde): ${names.join(', ')}`;
    }
    const args = cwd
      ? ['-p', '--output-format', 'json', '--system-prompt-file', sysFile, '--tools', 'Read', '--allowedTools', 'Read', '--max-turns', String(Math.max(6, Math.min(30, +opt.max_turns || 6))), '--no-session-persistence']
      : web
      ? ['-p', '--output-format', 'json', '--system-prompt-file', sysFile, '--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch', 'WebFetch', '--max-turns', String(turns), '--no-session-persistence']
      : ['-p', '--output-format', 'json', '--system-prompt-file', sysFile, '--tools', '', '--max-turns', '1', '--no-session-persistence'];
    if (model) args.push('--model', model);
    const p = spawn('claude', args, { env: process.env, stdio: ['pipe', 'pipe', 'pipe'], ...(cwd ? { cwd } : {}) });
    let out = '', err = '', timedOut = false;
    const timer = setTimeout(() => { timedOut = true; p.kill('SIGTERM'); }, limitMs);
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8'); p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('close', code => {
      clearTimeout(timer);
      if (timedOut) return ok({ error: `süre aşıldı (${Math.round(limitMs / 60000)} dk)` });
      try {
        const j = JSON.parse(out);
        if (j.subtype === 'error_max_turns') return ok({ error: `adım sınırına (${turns}) ulaşıldı; iş tamamlanamadı` });
        if (j.is_error || code !== 0) return ok({ error: (j.result || err || 'claude hata kodu ' + code).toString().slice(0, 500) });
        ok({ text: j.result, usage: j.usage ? { ...j.usage, cost_usd: j.total_cost_usd || 0 } : null });
      } catch { ok({ error: ('çıktı okunamadı: ' + (err || out)).slice(0, 500) }); }
    });
    p.stdin.end(user);
  });
}

async function main() {
  const r = await fetch(api(''));
  if (!r.ok) throw new Error('Görev alınamadı: ' + r.status + ' ' + await r.text());
  const { items, model } = await r.json();
  console.log(`İstem sayısı: ${items.length}, model: ${model || 'varsayılan'}`);
  const dir = await mkdtemp(path.join(tmpdir(), 'gen-'));
  const results = []; let next = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (next < items.length) {
      const k = next++; const t0 = Date.now();
      results[k] = await runClaude(items[k].system, items[k].user, model, dir, k, !!items[k].web, items[k]);
      console.log(`#${k + 1}: ${results[k].error ? 'HATA ' + results[k].error : 'tamam'} (${Math.round((Date.now() - t0) / 1000)} sn)`);
      done++;
      fetch(api('/progress'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ done, total: items.length }) }).catch(() => {});
    }
  }));
  if (results.every(x => x.error)) throw new Error('Tüm istemler başarısız: ' + results[0].error);
  const s = await fetch(api('/result'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ results }) });
  if (!s.ok) throw new Error('Sonuç gönderilemedi: ' + s.status);
  console.log('Gönderildi.');
}

main().catch(async e => {
  console.error(e);
  try { await fetch(api('/result'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: e.message }) }); } catch { }
  process.exit(1);
});
