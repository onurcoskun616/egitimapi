// Kaynak belgeleri tarayıcıda metne çevirir: PDF, Word (DOCX/ODT), PowerPoint (PPTX/ODP), Excel (XLSX/ODS), TXT/MD/CSV, HTML, RTF.
// Dosya sunucuya yüklenmez; yalnızca çıkarılan metin gider. Sonuç: { name, pages: [sayfa/slayt/sayfa-tablo metni, ...] }
(function (root) {
  const loadScript = src => new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Kütüphane yüklenemedi (internet bağlantısını kontrol edin)')); document.head.appendChild(s); });
  const ACCEPT = '.pdf,.docx,.pptx,.xlsx,.odt,.odp,.ods,.txt,.md,.csv,.html,.htm,.rtf';

  /* ---------- küçük ZIP okuyucu (Office dosyaları ZIP'tir); tarayıcının kendi açıcısını kullanır ---------- */
  async function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf), dec = new TextDecoder();
    let e = -1; for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Dosya açılamadı (bozuk ya da Office biçiminde değil)');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = {};
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      files[name] = async () => {
        const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), data = u8.slice(start, start + csize);
        if (method === 0) return dec.decode(data);
        if (method !== 8) throw new Error('Desteklenmeyen sıkıştırma');
        if (typeof DecompressionStream === 'undefined') throw new Error('Tarayıcınız bu dosyayı açamıyor; Chrome, Edge ya da güncel Safari kullanın');
        return dec.decode(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      };
    }
    return files;
  }
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const kids = el => Array.from(el ? el.children : []);
  const all = (el, ln) => Array.from(el.getElementsByTagNameNS('*', ln));
  const first = (el, ln) => el.getElementsByTagNameNS('*', ln)[0] || null;
  const attr = (el, ln) => { for (const a of el.attributes) if (a.localName === ln) return a.value; return null; };
  // paragraf metni: t/tab/br sırasıyla
  function ptext(el) {
    let s = '';
    (function walk(n) { for (const c of kids(n)) { const l = c.localName; if (l === 't') s += c.textContent; else if (l === 'tab') s += '\t'; else if (l === 'br' || l === 'cr' || l === 'line-break') s += '\n'; else if (l === 's' && c.namespaceURI && /opendocument/.test(c.namespaceURI)) s += ' '.repeat(+attr(c, 'c') || 1); else if (l !== 'rPh' && l !== 'delText') walk(c); } })(el);
    return s;
  }
  function odtext(el) { let s = ''; (function walk(n) { for (const c of n.childNodes) { if (c.nodeType === 3) s += c.nodeValue; else if (c.nodeType === 1) { const l = c.localName; if (l === 'tab') s += '\t'; else if (l === 'line-break') s += '\n'; else if (l === 's') s += ' '.repeat(+attr(c, 'c') || 1); else walk(c); } } })(el); return s; }
  const rels = async (z, path) => { const f = z[path]; const m = {}; if (!f) return m; for (const r of all(xml(await f()), 'Relationship')) m[r.getAttribute('Id')] = { target: r.getAttribute('Target'), type: r.getAttribute('Type') || '' }; return m; };
  const resolve = (base, t) => { if (t.startsWith('/')) return t.slice(1); const parts = base.split('/'); parts.pop(); for (const s of t.split('/')) { if (s === '..') parts.pop(); else if (s !== '.') parts.push(s); } return parts.join('/'); };

  async function docx(z) {
    if (!z['word/document.xml']) throw new Error('Word belgesi okunamadı');
    const body = first(xml(await z['word/document.xml']()), 'body'); const out = [];
    (function walk(n) {
      for (const c of kids(n)) {
        if (c.localName === 'p') out.push(ptext(c));
        else if (c.localName === 'tbl') { for (const tr of kids(c).filter(x => x.localName === 'tr')) out.push(kids(tr).filter(x => x.localName === 'tc').map(tc => all(tc, 'p').map(ptext).join(' ').trim()).join(' | ')); out.push(''); }
        else if (c.localName !== 'sectPr') walk(c);
      }
    })(body);
    return chunk(out.join('\n'));
  }
  async function pptx(z) {
    const pr = await rels(z, 'ppt/_rels/presentation.xml.rels');
    const rid = el => { const a = Array.from(el.attributes).find(a => a.localName === 'id' && /relationships/.test(a.namespaceURI || '')); return a ? a.value : ''; };
    let order = z['ppt/presentation.xml'] ? all(xml(await z['ppt/presentation.xml']()), 'sldId').map(s => pr[rid(s)]).filter(Boolean).map(r => resolve('ppt/presentation.xml', r.target)) : [];
    if (!order.length) order = Object.keys(z).filter(k => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
    const pages = [];
    for (const [k, path] of order.entries()) {
      if (!z[path]) continue;
      const d = xml(await z[path]()); const lines = [];
      for (const sp of all(d, 'txBody').filter(x => !x.closest || !(function up(n) { for (; n; n = n.parentElement) if (n.localName === 'tc') return true; return false; })(x))) { for (const p of kids(sp).filter(x => x.localName === 'p')) { const t = ptext(p).trim(); if (t) lines.push(t); } }
      for (const tbl of all(d, 'tbl')) for (const tr of kids(tbl).filter(x => x.localName === 'tr')) lines.push(kids(tr).filter(x => x.localName === 'tc').map(tc => all(tc, 'p').map(ptext).join(' ').trim()).join(' | '));
      // konuşmacı notları
      const sr = await rels(z, path.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels'));
      const nr = Object.values(sr).find(r => /notesSlide$/.test(r.type)); let notes = '';
      if (nr) { const np = resolve(path, nr.target); if (z[np]) { const nd = xml(await z[np]()); notes = all(nd, 'sp').filter(sp => { const ph = first(sp, 'ph'); return ph && attr(ph, 'type') === 'body'; }).flatMap(sp => all(sp, 'p').map(p => ptext(p).trim())).filter(Boolean).join('\n'); } }
      pages.push(`Slayt ${k + 1}:\n${lines.join('\n')}${notes ? '\n[Konuşmacı notu] ' + notes : ''}`);
    }
    return pages;
  }
  async function xlsx(z) {
    const ss = z['xl/sharedStrings.xml'] ? all(xml(await z['xl/sharedStrings.xml']()), 'si').map(ptext) : [];
    const wr = await rels(z, 'xl/_rels/workbook.xml.rels'); const pages = [];
    const sheets = z['xl/workbook.xml'] ? all(xml(await z['xl/workbook.xml']()), 'sheet').map(s => { const rid = Array.from(s.attributes).find(a => a.localName === 'id' && /relationships/.test(a.namespaceURI || '')); const r = rid && wr[rid.value]; return { name: s.getAttribute('name'), path: r ? resolve('xl/workbook.xml', r.target) : null }; }) : [];
    for (const sh of sheets) {
      if (!sh.path || !z[sh.path]) continue;
      const rows = all(xml(await z[sh.path]()), 'row').slice(0, 3000).map(r => all(r, 'c').map(c => { const t = c.getAttribute('t'), v = first(c, 'v'); if (t === 's') return ss[+(v && v.textContent)] || ''; if (t === 'inlineStr') return ptext(first(c, 'is') || c); return v ? v.textContent : ''; }).join(' | ')).filter(x => x.replace(/[ |]/g, ''));
      chunk(`Sayfa (sekme): ${sh.name}\n` + rows.join('\n')).forEach(p => pages.push(p));
    }
    return pages;
  }
  async function odf(z, kind) {
    if (!z['content.xml']) throw new Error('Belge okunamadı');
    const d = xml(await z['content.xml']());
    if (kind === 'odp') return all(d, 'page').map((pg, k) => `Slayt ${k + 1}:\n` + all(pg, 'p').map(odtext).filter(t => t.trim()).join('\n'));
    if (kind === 'ods') return all(d, 'table').flatMap(t => chunk(`Sayfa (sekme): ${attr(t, 'name') || ''}\n` + all(t, 'table-row').slice(0, 3000).map(r => all(r, 'table-cell').map(c => all(c, 'p').map(odtext).join(' ')).join(' | ')).filter(x => x.replace(/[ |]/g, '')).join('\n')));
    const out = []; (function walk(n) { for (const c of kids(n)) { if (c.localName === 'p' || c.localName === 'h') out.push(odtext(c)); else if (c.localName === 'table-row') out.push(kids(c).map(x => all(x, 'p').map(odtext).join(' ')).join(' | ')); else walk(c); } })(first(d, 'text') || d.documentElement);
    return chunk(out.join('\n'));
  }
  function rtf(s) {
    return chunk(s.replace(/\\'([0-9a-f]{2})/gi, (_, h) => new TextDecoder('windows-1254').decode(new Uint8Array([parseInt(h, 16)]))).replace(/\\u(-?\d+)\??/g, (_, n) => String.fromCharCode(n < 0 ? 65536 + +n : +n))
      .replace(/\{\\\*[^{}]*\}/g, '').replace(/\{\\(fonttbl|colortbl|stylesheet|info)[\s\S]*?\}\s*\}/g, '').replace(/\\par[d]?\b ?/g, '\n').replace(/\\tab ?/g, '\t').replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, ''));
  }
  // Sayfası olmayan metinleri ~3000 karakterlik "sayfalara" böl
  function chunk(t) {
    const out = []; let cur = '';
    const add = (piece, sep) => { if ((cur + piece).length > 3000 && cur) { out.push(cur.trim()); cur = ''; } cur += piece + sep; };
    for (const para of String(t).split(/\n\s*\n/)) { if (para.length > 3000) for (const ln of para.split('\n')) { for (const part of ln.match(/[\s\S]{1,3000}/g) || ['']) add(part, '\n'); } else add(para, '\n\n'); }
    if (cur.trim()) out.push(cur.trim()); return out;
  }

  async function extractFile(f) {
    const name = f.name.replace(/\.[^.]+$/, '').slice(0, 100), ext = (f.name.split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') {
      await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      const doc = await window.pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise; const pages = [];
      for (let i = 1; i <= Math.min(doc.numPages, 800); i++) { const tc = await (await doc.getPage(i)).getTextContent(); let t = '', lastY = null; for (const it of tc.items) { if (lastY !== null && Math.abs(it.transform[5] - lastY) > 4) t += '\n'; t += it.str + (it.hasEOL ? '\n' : ''); lastY = it.transform[5]; } pages.push(t.replace(/[ \t]+/g, ' ').trim()); }
      return { name, pages, kind: 'PDF' };
    }
    if (['docx', 'docm', 'pptx', 'pptm', 'ppsx', 'xlsx', 'xlsm', 'odt', 'odp', 'ods'].includes(ext)) {
      const z = await unzip(await f.arrayBuffer());
      if (/^doc/.test(ext)) return { name, pages: await docx(z), kind: 'Word' };
      if (/^pp/.test(ext)) return { name, pages: await pptx(z), kind: 'PowerPoint' };
      if (/^xls/.test(ext)) return { name, pages: await xlsx(z), kind: 'Excel' };
      return { name, pages: await odf(z, ext), kind: ext.toUpperCase() };
    }
    if (['txt', 'md', 'csv', 'tsv'].includes(ext)) return { name, pages: chunk(await f.text()), kind: 'Metin' };
    if (['html', 'htm'].includes(ext)) { const d = new DOMParser().parseFromString(await f.text(), 'text/html'); d.querySelectorAll('script,style,nav,footer').forEach(x => x.remove()); return { name, pages: chunk(d.body ? d.body.innerText || d.body.textContent : ''), kind: 'Web sayfası' }; }
    if (ext === 'rtf') return { name, pages: rtf(await f.text()), kind: 'RTF' };
    if (['doc', 'ppt', 'xls', 'pps'].includes(ext)) throw new Error(`${f.name}: eski Office biçimi okunamıyor. Dosyayı Word/PowerPoint/Excel'de açıp "Farklı Kaydet" ile .${ext === 'doc' ? 'docx' : ext === 'xls' ? 'xlsx' : 'pptx'} olarak kaydedin, sonra yükleyin.`);
    throw new Error(`${f.name}: desteklenmeyen dosya türü (PDF, Word, PowerPoint, Excel, TXT yükleyin)`);
  }
  async function extractAll(files, msgEl) {
    const out = [];
    for (const f of files) {
      if (f.size > 150 * 1048576) throw new Error(`${f.name}: dosya çok büyük (en fazla 150 MB)`);
      if (msgEl) msgEl.textContent = `${f.name} okunuyor…`;
      const s = await extractFile(f); s.pages = s.pages.map(p => String(p).replace(/[ \t]+/g, ' ').replace(/( \|)+ *$/gm, '').replace(/\n{3,}/g, '\n\n').trim());
      const chars = s.pages.reduce((n, p) => n + p.length, 0);
      if (chars < 40) throw new Error(`${f.name}: metin bulunamadı. ${s.kind === 'PDF' ? 'Taranmış (fotoğraf) PDF olabilir; metin seçilebilen bir PDF yükleyin ya da Word\'e çevirin.' : 'Belge boş ya da yalnızca resimlerden oluşuyor olabilir.'}`);
      out.push({ name: s.name, pages: s.pages });
    }
    if (msgEl) msgEl.textContent = '';
    return out;
  }
  const summary = srcs => srcs.map(s => `${s.name} (${s.pages.length} sayfa, ${s.pages.reduce((n, p) => n + p.length, 0).toLocaleString('tr')} karakter)`).join(', ');
  root.Kaynak = { ACCEPT, extractFile, extractAll, summary, chunk };
})(typeof window !== 'undefined' ? window : this);
