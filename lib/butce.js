// Bölüm başına harcama sınırı (YouTube Stüdyosu): ücretli adımlardan önce tahmini maliyet hesaplanır;
// kanalın sınırını aşıyorsa iş durur ve kullanıcı onaylarsa devam eder. Fiyatlar settings.costs'tan (yönetim panelinden değişir).
const DEF = {
  eleven_per_1k: 0.18,   // $ / 1000 karakter seslendirme
  music_per_min: 0.50,   // $ / dakika ElevenLabs Music (tahmini)
  sfx_each: 0.03,        // $ / ses efekti (tahmini)
  stt_per_hour: 0.40,    // $ / saat ElevenLabs Scribe döküm (tahmini)
  fal_each: 0.04,        // $ / görsel (fal.ai, tahmini)
  usd_try: 49.2,
};
module.exports = function butce(db) {
  let cache = null, at = 0;
  async function costs() {
    if (cache && Date.now() - at < 10 * 60e3) return cache;
    const r = await db.one('settings', 'key=eq.costs').catch(() => null);
    cache = { ...DEF, ...((r && r.value) || {}) }; at = Date.now(); return cache;
  }
  // kalemler: [{ad, usd}] → toplam
  async function tahmin(ep, ch, adim) {
    const C = await costs(), d = (ch && ch.data) || {}, sc = ep.script || {}, o = ep.opts || {}, K = [];
    const add = (ad, usd) => { if (usd > 0.0005) K.push({ ad, usd: +usd.toFixed(3) }); };
    if (adim === 'stt') {   // kurgu: dökülmemiş kliplerin süresi
      const sec = (o.clips || []).filter(c => c.thumb && !c.words).reduce((a, c) => a + (+c.sec || 0), 0);
      add(`Döküm (${Math.round(sec / 60)} dk kayıt)`, sec / 3600 * C.stt_per_hour);
    } else if (d.style !== 'kurgu') {
      if (!ep.voice || ep.stage === 'voice') {
        const chars = (sc.scenes || []).reduce((a, s) => a + String(s.say || '').length, 0);
        if (!(o.kendi_ses && o.ses_kaydi)) add(`Seslendirme (${chars.toLocaleString('tr')} karakter)`, chars / 1000 * C.eleven_per_1k);
      }
      if (d.style === 'masal') {
        const sec = ep.voice ? +ep.voice.sec || 60 : (sc.scenes || []).reduce((a, s) => a + String(s.say || '').split(/\s+/).length, 0) / 2.4;
        if (d.music !== false && !o.music_path) add(`Fon müziği (~${Math.ceil(sec / 60)} dk)`, (sec + 4) / 60 * C.music_per_min);
        if (d.sfx !== false) { const n = (sc.scenes || []).filter(s => s.efekt && !(s.efekt_path && s.efekt_for === s.efekt)).length; if (n) add(`Ses efektleri (${n})`, n * C.sfx_each); }
      }
      if (d.visuals === 'fal') { const n = (sc.scenes || []).filter(s => s.image && !s.image.path).length; if (n) add(`Görseller (${n}, fal.ai)`, n * C.fal_each); }
    }
    const usd = +K.reduce((a, k) => a + k.usd, 0).toFixed(3);
    return { usd, try: Math.round(usd * C.usd_try), kalemler: K };
  }
  // sınır aşılıyorsa durdurur (kullanıcı "onayla" derse opts.butce_onay ≥ tahmin olur ve geçer)
  async function kapi(ep, ch, adim, setE) {
    const raw = (ch.data || {}).butce_usd, cap = raw === undefined || raw === null ? 3 : +raw; if (!(cap > 0)) return;   // varsayılan sınır 3 $; 0 = sınırsız
    const T = await tahmin(ep, ch, adim); if (T.usd <= cap || +((ep.opts || {}).butce_onay || 0) >= T.usd) return;
    await setE(ep.id, { opts: { ...(ep.opts || {}), butce_tahmin: { ...T, cap, adim, at: new Date().toISOString() } } }).catch(() => {});
    const e = new Error(`Tahmini maliyet ${T.usd.toFixed(2)} $ (≈ ${T.try} ₺), bölüm sınırı ${cap.toFixed(2)} $. Devam etmek için onaylayın.`); e.butce = true; throw e;
  }
  return { costs, tahmin, kapi };
};
