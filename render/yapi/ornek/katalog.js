// Hazır parçaların deneme sergisi: her plan bir küme gösterir (kütüphane değişince gözle denetlemek için)
import * as K from './motor/dunya.js';
const { M, ar, sm, grup, kutu, silindir } = K, PI = Math.PI;
const P = (ad, say, yer, bak, aci = 42, ek = {}) => ({ ad, say, sure: 3, kamera: { bas: { yer, bak, aci } }, ...ek });
export const bilgi = { baslik: 'Katalog', kapak: 'KATALOG', kapak_plan: 1, muzik: 'merak', check: [], sources: [] };
const X = i => i * 1000;
export const planlar = [
  P('araçlar', 'otomobil, kamyon, otobüs', [19, 9, 30], [1, 1, -4]),
  P('iş makineleri', 'ekskavatör, damperli, mikser', [X(1) + 16, 9, 26], [X(1), 1.5, -4]),
  P('kule vinç, şehir', 'kule vinç, bina, ev, ağaç', [X(2) + 34, 24, 96], [X(2) + 3, 20, -10], 46),
  P('insanlar', 'dur, işaret, çalış, yürü, bağır', [X(3), 2.2, 9], [X(3), .9, 0], 44),
  P('tren ve ray', 'tren, yol, ray', [X(4) + 26, 8, 26], [X(4) + 2, 1.5, -4], 42),
  P('tünel içi', 'tunel eksen z', [X(5), .2, -2], [X(5), -.4, -40], 60, { ortam: 'ic' }),
  P('tünel kesiti', 'kesit içinde makine', [X(6) + 4, -12, 40], [X(6), -16, 0], 42),
  P('kesici kafa', 'tunelMakinesi', [X(7) + 14, 3, 14], [X(7), 0, 0], 42, { ortam: 'kapali' }),
  P('gemiler', 'gemi, römorkör, duba, konteyner', [X(8) + 60, 34, 120], [X(8), 0, -40], 46),
  P('parçacıklar', 'fışkıran su, toz, taş, kıvılcım', [X(9), 6, 24], [X(9), 3, 0], 46),
  P('gece şehir', 'gece ortamı', [X(10) + 20, 24, 90], [X(10), 18, -60], 48, { ortam: 'gece' }),
  P('çelik işleri', 'kafes, I kiriş, boru, torna, moloz', [X(11) + 9, 7, 20], [X(11), 3, -2], 44)];
const G = {};
export function kur(D) { const S = []; for (let i = 0; i < 12; i++) { const g = grup(); g.position.x = X(i); D.sahne.add(g); S.push(g); } G.S = S; const k = (i, o, p, r) => { if (p) o.position.set(...p); if (r) o.rotation.y = r; S[i].add(o); return o; }, z = (i, m = M.cim) => S[i].add(K.zemin(m, { gen: 600 }), K.kesit({ ust: 0 }));
  z(0); k(0, K.yol(200, 12), [0, 0, -7]); G.a = [k(0, K.otomobil('#b52f2a'), [-5, .05, -4]), k(0, K.kamyon('#2f6f8f', { tur: 'tir' }), [5, .05, -4]), k(0, K.otobus(), [-3, .05, -10], PI), k(0, K.otomobil('#e0a326'), [7, .05, -10], PI)]; k(0, K.agaclar([[-14, 0, -18, 8], [-5, 0, -20, 6], [6, 0, -19, 9], [14, 0, -22, 7]]));
  z(1, M.toprak); G.e = k(1, K.ekskavator(), [-6, 0, -4]); G.d = k(1, K.kamyon(), [6, 0, -5]); G.m = k(1, K.kamyon('#1e8f8a', { tur: 'mikser' }), [0, 0, -13]); k(1, K.moloz(120, 6, 1.6, 4), [-1, 0, -1]);
  z(2); G.k = k(2, K.kuleVinc(), [-10, 0, -10]); k(2, K.bina(18, 24, 14, 'apart'), [16, 0, -24]); k(2, K.ev(), [22, 0, -6]); k(2, K.agaclar([[-22, 0, -6, 8], [8, 0, -4, 6], [12, 0, -3, 7]], { tur: 'cam' })); k(2, K.sehir(), [0, 0, 0]);
  z(3, M.asfalt); G.i = ['dur', 'isaret', 'calis', 'yuru', 'bagir', 'tut'].map((p, i) => k(3, K.isci({ poz: p, yelek: i % 2 ? M.yelekSari : M.yelek }), [-2 + i * .8, 0, 0], .35));
  z(4); k(4, K.ray(200), [0, .1, -4]); G.t = k(4, K.tren(), [6, .4, -4]); k(4, K.yol(200, 9), [0, 0, -14]);
  k(5, K.tunel({ uzun: 120 })); k(5, K.isci({ poz: 'yuru' }), [.9, -2.7, -9]);
  k(6, K.kesit({ ust: 0, derin: 40, katmanlar: [{ tur: 'toprak', kalin: 4 }, { tur: 'kil', kalin: 7 }, { tur: 'kaya', kalin: 40 }], oyuk: [[[-60, -11.6], [9.4, -11.6], [9.4, -20.4], [-60, -20.4]]] })); k(6, K.zemin()); k(6, K.sehir({ z0: -80, z1: -20, adet: 30, enCok: 30 })); k(6, K.tunel({ r: 4, uzun: 60, eksen: 'x', kesitli: true }), [-32, -16, 0]); G.mk = k(6, K.tunelMakinesi({ kesitli: true }), [8.6, -16, 0]);
  z(7, M.betonDuz); S[7].children.forEach(o => o.position.y -= 4.4); G.mk2 = k(7, K.tunelMakinesi(), [0, 0, 0]); k(7, K.isci({ poz: 'isaret' }), [5, -4.4, 5], -2);
  G.dz = k(8, K.deniz()); k(8, K.kesit({ ust: -30, gen: 400, derin: 40 })); k(8, K.suYuz(-200, 200, -30)); k(8, K.gemi(), [0, 0, -70]); k(8, K.romorkor(), [-36, 0, -30]); const du = k(8, K.duba(), [26, 0, -26]); du.add(K.paletliVinc()); k(8, K.kiyi());
  z(9, M.betonDuz); G.f = k(9, K.fiskiye({ yer: [-5, .2, 0], yon: [0, 9, 0], omur: 1.8, yerY: 0 })); G.tz = k(9, K.toz({ yer: [4, .5, -3] })); G.dg = k(9, K.dagilma({ yer: [0, .5, 0] })); G.kv = k(9, K.kivilcim({ yer: [3.5, 2, 1] }));
  z(10, M.asfalt); k(10, K.sehir({ z0: -200, z1: -40, adet: 90 })); k(10, K.yol(300, 14), [0, 0, -16]);
  z(11, M.betonDuz); k(11, K.kafes([-5, 0, -3], [-5, 9, -3], 1.4)); k(11, K.Ikiris(6, .6, .4), [2, .3, 1]); k(11, K.boru([[-3, .3, 0], [0, .3, 0], [1, 3, -2], [5, 3, -2]], .25, M.mavi)); k(11, K.torna([[0, 0], [0, 1], [2, 1.4], [4, .6], [4, 0]], M.celik), [0, 5, -3]); k(11, silindir(1, 2, M.krom), [6, 1, -1]); k(11, K.taslar(30, i => ({ p: [-3 + i * .2, .2, 3], s: .12 + .2 * K.h1(i, 3) }))); k(11, K.konteyner(), [4, 0, -7]);
}
export function durum(D, p, u, t, su) { G.S.forEach((g, i) => { g.visible = i === p; }); G.a.forEach((a, i) => a.yurut(t * 5)); G.e.ayar({ don: -.5 + u, bom: .1 + .3 * u, kol: -1.4, kova: -.8 }); G.d.kasa.rotation.z = -.6 * sm(ar(u, .3, 1)) * -1; G.m.tambur.rotation.x = t * 2; G.k.ayar({ don: -.3 + .5 * u, araba: .7, kanca: 18 }); G.i.forEach((a, i) => a.oynat(t, i)); G.mk.kafa.rotation.x = G.mk2.kafa.rotation.x = t; G.f.oynat(su + 3); G.tz.oynat(su + 3); G.dg.oynat(.2 + su * .5); G.kv.oynat(su); G.dz.position.x = 0; }
export function yazi(D, Y, p) { Y.etiket({ ekran: [.5, .08] }, planlar[p].ad, { boy: 60 }); }
