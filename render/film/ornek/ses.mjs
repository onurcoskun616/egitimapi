// Örnek filmin müziği ve efektleri: sahne zamanlarına yazılmış besteler + ayak basma anlarından adım sesleri
import { rng } from './motor/cekirdek.mjs';
export default function ({ ayak, sure, kutuk0: s2, kutuk1: r2, ucurum0: s3, ucurum1: u1, fren }) {
  const muzik = [], sis = [], efekt = [], r = rng(7), U = (a, b) => a + r() * (b - a);
  const n = (c, t, d, m, v) => muzik.push([c, t, d, m, v]), ak = (c, t, d, ms, v) => ms.forEach((m, i) => n(c, t + .012 * i, d, m, v)), s = (...a) => sis.push(a), e = (tip, t, g, o = {}) => efekt.push({ tip, t, g, ...o });
  // 1 sakin (Re majör): yaylılar, arp, flüt
  s('yaylilar', 0, 2.5, 20, 80); ak('yaylilar', .2, 3.5, [50, 57, 62, 66], 52); ak('yaylilar', 3.5, 3.3, [47, 54, 62, 66], 52); s('yaylilar', 5.4, 6.8, 80, 25);
  [62, 66, 69, 74, 78, 74, 69, 66, 59, 62, 66, 71, 74, 78, 74, 71].forEach((m, i) => n('arp', .6 + i * .38, 1.6, m, i % 4 ? 50 : 60));
  for (const [t, d, m] of [[1.6, .9, 81], [2.5, .45, 78], [2.95, 1.3, 76], [4.5, .5, 74], [5, .5, 76], [5.5, 1.2, 78]]) n('flut', t, d, m, 62);
  // 2 aslan (Re minör, alçak), 3 nefes, 4 göz: yükseliş
  s('kontrbas', 6.5, 8, 40, 115); n('kontrbas', 6.6, 4.9, 38, 80); n('kontrbas', 6.6, 4.9, 26, 80); s('trem', 7, 11, 15, 85); ak('trem', 6.9, 7.3, [50, 53], 58);
  for (const t of [7.2, 8.5, 9.8, 10.45, 11]) { n('spic', t, .4, 38, 74); n('cello', t + .02, .6, t < 9 ? 41 : 44, 58); n('timpani', t, .8, 38, 42); }
  s('keman', 11.4, 14.2, 10, 78); ak('keman', 11.4, 4.6, [86, 87], 46); s('trem', 14.3, 16.1, 40, 127); ak('trem', 14.3, 1.72, [50, 51, 56, 57], 92); s('korno', 14.6, 16.1, 10, 120); ak('korno', 14.6, 1.5, [45, 51], 86);
  for (let i = 0; i < 9; i++) n('timpani', 15.2 + i * .106, .12, 38, 36 + i * 8);
  // 5–10 kovalamaca, 168 vuruş/dk; ağır çekimde davul susar, yerini koro alır
  const h = 16.24, b = 60 / 168, A1 = [[38, 50, 53, 57], [34, 50, 53, 58], [36, 48, 52, 55], [33, 49, 52, 57]], A2 = [[41, 53, 56, 60], [37, 53, 56, 61], [39, 51, 55, 58], [36, 52, 55, 60]], pat = [0, 0, 2, 0, 3, 0, 2, 1];
  n('taiko', h, 2, 36, 127); n('taiko', h, 2, 41, 127); n('timpani', h, 2, 38, 127); ak('bakir', h, .55, [38, 45, 50, 53, 57], 122); s('trem', h, h + .1, 95, 95); s('kontrbas', h, h + .1, 118, 118); s('yaylilar', h, h + .1, 96, 96);
  for (let t = h + b * 2, i = 0; t < s3 - .05; t += b / 2, i++) { if (t > s2 - .05 && t < r2 - .03) continue; const y = t > r2, P = (y ? A2 : A1)[(i >> 4) % 4], g = .82 + .2 * Math.min(1, (t - h) / 14) + (y ? .12 : 0);
    n('spic', t, b * .4, (pat[i % 8] ? P[pat[i % 8]] : P[0] + 12) + (y && i % 2 ? 12 : 0), (i % 4 ? 66 : 84) * g); n('cello', t, b * .42, P[0] + (i % 4 ? 12 : 0), (i % 4 ? 72 : 96) * g);
    if (i % 4 === 0) { n('taiko', t, .4, 38, 100 * g); n('timpani', t, .4, 38, 82 * g); } if (i % 8 === 3 || i % 8 === 6) n('taiko', t, .3, 45, 86 * g); if (i % 2) n('taiko', t, .2, 52, 46 * g);
    if (i % 16 === 0) { n('kontrbas', t, b * 8, P[0], 88); ak('trem', t, b * 8, P.slice(1).map(p => p + 12), 62 * g); if (t > 19) ak('korno', t, b * 7.4, [P[1], P[3]], 84 * g); } if ((i % 32 === 28 || i % 32 === 30) && t > 19) ak('bakir', t, b * .6, P.slice(1), 100 * g); }
  for (const [t, d, m] of [[19, 1.05, 69], [20.1, .35, 70], [20.45, 1, 69], [21.6, .7, 65], [22.3, 1.3, 62], [24, .7, 74], [24.7, .35, 72], [25.05, 1.2, 70], [26.6, .9, 69], [27.5, .9, 72], [28.4, 1.7, 74], [33, .6, 77], [33.6, .35, 75], [33.95, 1, 72], [35, .6, 80], [35.6, 1.2, 77], [36.8, .95, 79]]) { n('keman', t, d, m, 88); n('korno', t, d, m - 12, 82); }
  const agir = (a, z, ms, v) => { s('koro', a - .15, z, 35, 120); ak('koro', a - .1, z - a + .25, ms, v); s('yaylilar', a - .1, z, 50, 122); ak('yaylilar', a - .05, z - a + .1, [...ms.map(m => m - 12), ms[ms.length - 1]], v); };
  s('keman', 18.8, 18.9, 112, 112); agir(s2, r2, [62, 65, 69, 72], 82); n('taiko', r2, 1.5, 36, 122); n('timpani', r2, 1.4, 41, 116); ak('bakir', r2, .5, [41, 53, 56, 60], 112);
  n('taiko', s3, 1.6, 36, 112); agir(s3 + .12, u1, [62, 67, 71, 74], 80); [67, 71, 74, 79, 83, 86, 91, 86, 83, 79, 74, 71, 74].forEach((m, j) => n('arp', s3 + .5 + j * .17, 1.4, m, 58));
  n('taiko', u1, 2, 36, 124); n('timpani', u1, 2, 38, 118); ak('yaylilar', u1 + .03, 2.9, [38, 50, 57, 62, 66], 78); ak('korno', u1, 2.4, [50, 57, 62], 86); s('yaylilar', u1 + 1, 43.7, 100, 30); s('korno', u1 + .6, 43.3, 105, 20);
  // 12 aslan kıyıda: yalnız çello; 13 şafak: ana ezgi döner
  s('yaylilar', 43.8, 43.9, 44, 44); ak('yaylilar', 43.9, 3.8, [43, 50, 58], 44); for (const [t, d, m] of [[43.9, 1.1, 58], [45, .6, 57], [45.6, .9, 55], [46.5, 1.3, 50]]) n('cello', t, d, m, 78);
  s('yaylilar', 47.6, 50.5, 30, 104); for (const [t, ms] of [[47.8, [50, 57, 62, 66]], [50, [43, 55, 59, 66]], [52.2, [47, 54, 62, 66]], [54, [43, 50, 59, 67]], [55.1, [50, 57, 62, 69, 74]]]) ak('yaylilar', t, 2.35, ms, 62);
  for (let j = 0; j < 20; j++) { const t = 48 + j * .37; n('piyano', t, 1.5, (t > 50 && t < 52.2 ? [59, 62, 67, 71, 74, 71, 67, 62] : [62, 66, 69, 74, 78, 74, 69, 66])[j % 8], j % 8 ? 46 : 54); }
  for (const [t, d, m] of [[49, .9, 81], [49.9, .45, 78], [50.35, 1.4, 76], [52.1, .5, 78], [52.6, .5, 79], [53.1, 1.5, 81], [54.6, .5, 79], [55.1, 2, 78]]) { n('flut', t, d, m, 70); n('keman', t, d, m - 12, 50); }
  s('koro', 52, 55.5, 10, 72); ak('koro', 52.2, 4.3, [62, 66, 69], 50); for (const c of ['yaylilar', 'flut', 'koro', 'keman']) s(c, 55.9, sure, 80, 5);
  // efektler
  for (const [t, k] of ayak) { const y = t >= 23.9 && t < 26.6 ? (k === 'l' ? 1.25 : .35) : t >= 26.6 && t < 29.4 ? (k === 'g' ? 1.15 : .55) : t > 36.8 ? .42 : .72; e('adim', t, y * .34 * U(.8, 1.15), { agir: k === 'l' ? 1 : 0, p: k === 'g' ? .6 : .4 }); }
  e('ruzgar', 0, .07, { sure: 16.2 }); e('ruzgar', 16.2, .1, { sure: 21.6, ust: 2600 }); e('ruzgar', 37.8, .15, { sure: 5.9, alt: 200, ust: 900 }); e('ruzgar', 43.7, .07, { sure: sure - 43.7 });
  for (let i = 0; i < 13; i++) e('kus', U(.3, 10.4), .12, { p: r() }); for (let i = 0; i < 11; i++) e('kus', U(48.2, 55.5), .12, { p: r() }); for (let t = 6.75; t < 10.1; t += .52) e('yaprak', t, .1, { sure: .32 });
  [[12.75, .2], [13.55, .25], [14.35, .3], [15.05, .36], [15.65, .4]].forEach(([t, g]) => e('kalp', t, g));
  e('kukreme', 16.2, .42, { sure: 1.7, p: .35 }); e('kukreme', 34.9, .3, { sure: 1, f: 92, p: .42 }); e('kukreme', 24.6, .14, { sure: .8, f: 70 }); e('kukreme', 41.9, .16, { sure: 2, f: 60, p: .25 });
  for (const t of [19.65, 21.5, 23.25, 36.52]) e('vuus', t - .12, .4, { p: .9, p2: .1 }); e('vuus', s2 - .1, .32, { sure: 1 }); e('vuus', s3 - .1, .36, { sure: 1.3 }); e('darbe', r2, .7); e('darbe', u1, .85); e('darbe', 35.7, .6);
  e('kayma', fren, .28, { p: .3 }); e('cakil', fren + .15, .2, { sure: 1.1, p: .35 }); e('nefes', 43.7, .3, { sure: 3.6, p: .45 });
  return { muzik, sis, efekt };
}
