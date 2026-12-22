// Claude modeli: her zaman en güncel Opus. Ortam değişkeninde ya da ayarlarda eski bir Opus/Sonnet kayıtlıysa yenisine yükseltilir.
const EN_IYI = 'claude-opus-5-6', YEDEK = 'claude-opus-5-5';
const ESKI = /^claude-(opus|sonnet)-(4|5|5-5)(-|$)/;   // 5.6 öncesi Opus/Sonnet sürümleri
function model(m) { m = String(m || process.env.CLAUDE_MODEL || '').trim(); if (!m) return EN_IYI; const x = ESKI.exec(m); if (x) return x[1] === 'sonnet' ? 'claude-sonnet-5-6' : EN_IYI; return m; }
module.exports = { model, EN_IYI, YEDEK };
