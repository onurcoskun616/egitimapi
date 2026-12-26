// GitHub Actions Claude işçisi: görevdeki istemleri Claude Code (abonelik jetonu) ile çalıştırır,
// yanıtları uygulamaya geri gönderir. Araç kullanımı kapalıdır (web: true istemlerde yalnızca web araması açılır).
import { spawn } from 'node:child_process';
import { writeFile, mkdtemp, readFile, copyFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
import { tmpdir } from 'node:os';
let CLI_HELP = ''; try { CLI_HELP = execSync('claude --help', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { }
import path from 'node:path';
import { izle } from './durum.mjs';
let TEK = null;   // render/teknik ya da render/yapi: yalnız o görevde yüklenir
let FILM = null;   // render/film: yalnız film görevinde yüklenir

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
    // masal: Claude karakter/mekân/sahne tasarımını tasarim.json'a yazar, "node cizim.mjs" ile PNG'ye çizip bakar ve düzeltir
    if (opt.masal) {
      cwd = await mkdtemp(path.join(dir, `masal-${i}-`));
      for (const f of ['masal.mjs', 'cizim.mjs']) await copyFile(path.join(HERE, 'kukla', f), path.join(cwd, f));
      await writeFile(path.join(cwd, 'girdi.json'), JSON.stringify(opt.masal, null, 1));
      if (opt.masal.onceki) await writeFile(path.join(cwd, 'tasarim.json'), JSON.stringify(opt.masal.onceki, null, 1));
      try { execSync('which rsvg-convert', { stdio: 'ignore' }); } catch { try { execSync('sudo apt-get install -y -q librsvg2-bin fonts-dejavu-core', { stdio: 'inherit' }); } catch (e) { console.error('rsvg kurulamadı:', e.message); } }
      try { const fd = path.join(process.env.HOME || '/root', '.fonts'); await mkdir(fd, { recursive: true }); for (const f of await readdir(path.join(HERE, 'kukla', 'fonts'))) if (/\.ttf$/i.test(f)) await copyFile(path.join(HERE, 'kukla', 'fonts', f), path.join(fd, f)); execSync('fc-cache -f', { stdio: 'ignore' }); } catch { }
    }
    // film: Claude filmi canvas koduyla yazar; kod yalnızca kapalı kutuda (docker, ağsız, anahtarsız) çalışır
    const ATO = opt.teknik ? 'teknik' : opt.yapi ? 'yapi' : null;
    const iz = opt.film || opt.masal || ATO ? izle(ATO ? ATO : opt.film ? 'film' : 'masal', b => fetch(api('/progress'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })) : null;
    if (iz) await new Promise(z => setTimeout(z, 1200));   // ilk durum bildirimi gitsin
    if (opt.film) {
      try { FILM = FILM || await import('./film/gorev.mjs'); cwd = await mkdtemp(path.join(dir, `film-${i}-`)); FILM.filmBasla(cwd, opt.film); await writeFile(sysFile, system.replaceAll('{{ARAC}}', FILM.ARAC)); }
      catch (e) { return ok({ error: 'film ortamı kurulamadı: ' + String(e.message || e).slice(0, 400) }); }
    }
    if (ATO) {   // teknik: Claude yalnız teknik.json (veri) yazar; yapi: 3D sahne kodu yazar, kod yalnız kapalı kutuda çalışır
      try { TEK = TEK || await import(`./${ATO}/gorev.mjs`); cwd = await mkdtemp(path.join(dir, `${ATO}-${i}-`)); TEK.basla(cwd, opt[ATO]); await writeFile(sysFile, system.replaceAll('{{ARAC}}', TEK.ARAC)); }
      catch (e) { return ok({ error: '3D çizim ortamı kurulamadı: ' + String(e.message || e).slice(0, 400) }); }
    }
    const args = ATO ? TEK.args(sysFile, Math.max(40, Math.min(250, +opt.max_turns || 160)), !!opt.web) : opt.film ? FILM.filmArgs(sysFile, Math.max(40, Math.min(250, +opt.max_turns || 200))) : opt.masal
      ? ['-p', '--output-format', 'stream-json', '--verbose', '--system-prompt-file', sysFile, '--tools', 'Read,Write,Edit,Bash', '--permission-mode', 'acceptEdits', '--allowedTools', 'Read', 'Write', 'Edit', 'Bash(node cizim.mjs:*)', '--max-turns', String(Math.max(20, Math.min(150, +opt.max_turns || 80))), '--no-session-persistence']
      : cwd
      ? ['-p', '--output-format', 'json', '--system-prompt-file', sysFile, '--tools', 'Read', '--allowedTools', 'Read', '--max-turns', String(Math.max(6, Math.min(30, +opt.max_turns || 6))), '--no-session-persistence']
      : web
      ? ['-p', '--output-format', 'json', '--system-prompt-file', sysFile, '--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch', 'WebFetch', '--max-turns', String(turns), '--no-session-persistence']
      : ['-p', '--output-format', 'json', '--system-prompt-file', sysFile, '--tools', '', '--max-turns', '1', '--no-session-persistence'];
    args.push('--model', model || 'claude-opus-5-6');
    if (CLI_HELP.includes('--fallback-model')) args.push('--fallback-model', 'claude-opus-5-5,claude-sonnet-5-6');
    // düşünme derinliği: görev isterse onu, yoksa yaratıcı/çok adımlı işlerde yüksek (CLI destekliyorsa)
    if (CLI_HELP.includes('--effort')) args.push('--effort', ['low', 'medium', 'high', 'xhigh', 'max'].includes(opt.effort) ? opt.effort : opt.masal || opt.film || ATO ? 'xhigh' : 'high');
    const env = { ...process.env }; delete env.TASK_TOKEN; if (opt.film || ATO) { env.BASH_DEFAULT_TIMEOUT_MS = '600000'; env.BASH_MAX_TIMEOUT_MS = '600000'; }   // görev jetonu Claude sürecine verilmez
    const p = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'], ...(cwd ? { cwd } : {}) });
    let out = '', err = '', timedOut = false;
    const timer = setTimeout(() => { timedOut = true; p.kill('SIGTERM'); }, limitMs);
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8'); p.stdout.on('data', d => { if (!iz) out += d; else iz.veri(d, cwd); }); p.stderr.on('data', d => err += d);
    p.on('close', async code => {
      clearTimeout(timer); if (iz) { out = iz.sonuc(); if (opt.film || ATO) iz.asama('paket'); }
      if (ATO) {
        let j = {}; try { j = JSON.parse(out); } catch { }
        try { return ok({ text: await TEK.bitir(cwd), note: (timedOut ? 'Süre doldu; son hâl kullanıldı. ' : '') + String(j.result || '').slice(0, 1500), usage: j.usage ? { ...j.usage, cost_usd: j.total_cost_usd || 0 } : null }); }
        catch (e) { console.log('3D:', e.message, 'adım', j.num_turns, JSON.stringify((j.permission_denials || []).slice(0, 4)), String(j.result || err).slice(0, 2000)); return ok({ error: `3D video hazırlanamadı (${j.num_turns || '?'} adım): ${String(e.message).slice(0, 400)}${j.is_error || !out ? ' · Claude: ' + String(j.result || err).slice(0, 250) : ''}` }); }
      }
      if (opt.film) {   // süre/adım bitse bile çalışan son hâl teslim edilir
        let j = {}; try { j = JSON.parse(out); } catch { }
        try { return ok({ text: await FILM.filmBitir(cwd), note: (timedOut ? 'Süre doldu; son hâl kullanıldı. ' : '') + String(j.result || '').slice(0, 1500), usage: j.usage ? { ...j.usage, cost_usd: j.total_cost_usd || 0 } : null }); }
        catch (e) { const den = (j.permission_denials || []).map(d => d.tool_input && d.tool_input.command || d.tool_name).slice(0, 4); console.log('FİLM:', e.message, 'adım', j.num_turns, 'reddedilen', JSON.stringify(den), String(j.result || err).slice(0, 2000)); return ok({ error: `film tamamlanamadı (${j.num_turns || '?'} adım): ${String(e.message).slice(0, 400)}${j.is_error || !out ? ' · Claude: ' + String(j.result || err).slice(0, 250) : ''}` }); }
      }
      if (timedOut && opt.masal && existsSync(path.join(cwd, 'tasarim.json'))) { readFile(path.join(cwd, 'tasarim.json'), 'utf8').then(txt => ok({ text: txt, note: 'süre doldu; son tasarım kullanıldı' })); return; }
      if (timedOut) return ok({ error: `süre aşıldı (${Math.round(limitMs / 60000)} dk)` });
      try {
        const j = JSON.parse(out);
        if (j.subtype === 'error_max_turns' && !(opt.masal && existsSync(path.join(cwd, 'tasarim.json')))) return ok({ error: `adım sınırına (${turns}) ulaşıldı; iş tamamlanamadı` });
        if (opt.masal && existsSync(path.join(cwd, 'tasarim.json'))) { readFile(path.join(cwd, 'tasarim.json'), 'utf8').then(txt => ok({ text: txt, note: String(j.result || '').slice(0, 2000), usage: j.usage ? { ...j.usage, cost_usd: j.total_cost_usd || 0 } : null })); return; }
        if (opt.masal) {   // tasarim.json yazılmadı: nedenini kayda ve kullanıcıya ilet
          const den = (j.permission_denials || []).map(d => d.tool_name + (d.tool_input && d.tool_input.command ? ' ' + d.tool_input.command : d.tool_input && d.tool_input.file_path ? ' ' + d.tool_input.file_path : '')).slice(0, 5);
          console.log('MASAL: tasarim.json yok. Adım:', j.num_turns, 'reddedilen:', JSON.stringify(den), '\nSon yanıt:', String(j.result || err).slice(0, 3000));
          let files = []; try { files = (await readdir(cwd)).slice(0, 30); } catch { }
          console.log('Klasör:', files.join(', '));
          return ok({ error: `tasarım dosyası yazılmadı (${j.num_turns || '?'} adım${den.length ? '; reddedilen araç: ' + den.join(' | ') : ''}). Claude: ${String(j.result || err || '').replace(/\s+/g, ' ').slice(0, 350)}` });
        }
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
  console.log('Gönderildi.'); process.exit(0);   // arka planda süren kurulum beklenmez
}

main().catch(async e => {
  console.error(e);
  try { await fetch(api('/result'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: e.message }) }); } catch { }
  process.exit(1);
});
