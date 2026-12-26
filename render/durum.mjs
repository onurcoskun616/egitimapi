// Süren Claude Code işinin canlı durumu: stream-json olaylarından aşama çıkarır, siteye bildirir (aşama, son iş, kontrol turu, son kareler)
import fs from 'node:fs'; import path from 'node:path';
const TUR = {
  film: { asama: ['Hazırlık', 'Konuyu inceleme ve plan', 'Karakter, mekân ve planları çizme', 'Kareleri kontrol edip düzeltme', 'Müzik ve ses', 'Son paketleme'], ad: { hazir: 0, oku: 1, yaz: 2, bak: 3, ses: 4, paket: 5 } },
  teknik: { asama: ['Hazırlık', 'Bilgiyi araştırma ve plan', 'Parçaları ve planları kurma', 'Kareleri kontrol edip düzeltme', 'Son paketleme'], ad: { hazir: 0, oku: 1, yaz: 2, bak: 3, ses: 3, paket: 4 } },
  yapi: { asama: ['Hazırlık', 'Bilgiyi araştırma ve hikâye', '3D dünyayı kurma', 'Kareleri kontrol edip düzeltme', 'Son paketleme'], ad: { hazir: 0, oku: 1, yaz: 2, bak: 3, ses: 3, paket: 4 } },
  masal: { asama: ['Hazırlık', 'Hikâyeyi inceleme', 'Karakter ve mekânları çizme', 'Çizimleri kontrol edip düzeltme'], ad: { hazir: 0, oku: 1, yaz: 2, bak: 3, ses: 3, paket: 3 } },
};
export function izle(tur, gonder) {
  const T = TUR[tur]; let as = 0, is = 'çalışma ortamı kuruluyor', kont = 0, son = '', art = '', sonGon = 0, bekle = null, sonResim = 0, resimAt = 0, dizin = null;
  const yolla = (hemen) => { if (bekle && !hemen) return; const ara = hemen ? 0 : Math.max(0, 8000 - (Date.now() - sonGon)); clearTimeout(bekle); bekle = setTimeout(() => { bekle = null; sonGon = Date.now(); const b = { asamalar: T.asama, asama: as, is, tur: kont };
    if (dizin && ['film', 'teknik', 'yapi'].includes(tur) && Date.now() - resimAt > 45000) try { const f = path.join(dizin, 'cikti', 'kareler.jpg'), s = fs.lstatSync(f); if (s.isFile() && s.size < 1.3e6 && s.mtimeMs > sonResim) { b.onizleme = fs.readFileSync(f).toString('base64'); sonResim = s.mtimeMs; resimAt = Date.now(); } } catch { }
    Promise.resolve(gonder(b)).catch(() => {}); }, ara); bekle.unref?.(); };
  const gec = (k, metin) => { as = Math.max(as, T.ad[k]); is = metin; yolla(); };
  const olay = e => {
    if (e.type === 'result') { son = JSON.stringify(e); return; }
    for (const c of (e.type === 'assistant' && e.message && Array.isArray(e.message.content) ? e.message.content : [])) { if (c.type !== 'tool_use') continue; const g = c.input || {}, d = path.basename(String(g.file_path || '')), k = String(g.command || '');
      if (c.name === 'Bash') { if (/ ses\b/.test(k) && tur === 'film') gec('ses', 'müzik çalınıp ses düzeyleri ölçülüyor'); else { if (/ (kare|seri|buyuk)\b|cizim\.mjs/.test(k)) kont++; gec('bak', / seri\b/.test(k) ? 'hareket kare kare kontrol ediliyor' : / buyuk\b/.test(k) ? 'yakın plan inceleniyor' : / denet\b/.test(k) ? tur === 'teknik' ? 'gerilme hesapları ve eksikler denetleniyor' : tur === 'yapi' ? 'süre, akış ve eksikler denetleniyor' : 'film baştan sona denetleniyor' : 'kareler çiziliyor'); } }
      else if (c.name === 'Write' || c.name === 'Edit') { if (/^plan/.test(d)) gec('oku', 'plan listesi yazılıyor'); else if (/ses|muzik/.test(d)) gec('ses', 'müzik ve efektler yazılıyor'); else gec('yaz', (c.name === 'Edit' ? 'düzeltiliyor: ' : 'yazılıyor: ') + d.slice(0, 40)); }
      else if (c.name === 'WebSearch' || c.name === 'WebFetch') gec('oku', 'teknik bilgi web kaynaklarından doğrulanıyor');
      else if (c.name === 'Read') gec('oku', /\.(jpe?g|png)$/.test(d) ? 'çizilen karelere bakılıyor' : 'dosyalar okunuyor: ' + d.slice(0, 40)); }
    if (e.type === 'user') yolla();
  };
  yolla(true);
  return { veri(d, cwd) { dizin = cwd; art += d; let i; while ((i = art.indexOf('\n')) >= 0) { const s = art.slice(0, i); art = art.slice(i + 1); if (s.trim()) try { olay(JSON.parse(s)); } catch { } } },
    sonuc() { if (art.trim()) try { olay(JSON.parse(art)); } catch { } art = ''; return son; }, asama(k) { as = T.ad[k]; is = tur !== 'film' ? 'video planı paketleniyor' : 'film paketleniyor'; yolla(true); } };
}
