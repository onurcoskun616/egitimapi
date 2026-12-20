// Mekanizma düzenekleri (rig). Her rig: parts{ad:{obj,y0,drop}}, cams, update(cyc,t,st,dt), overlay?
import { kit } from './parcalar.js';

const D2R = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const sm = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function hull(pts) { // monoton zincir (2B)
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = []; for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// ======================= 4 ZAMANLI MOTOR =======================
function motor({ THREE, scene, M, opts }) {
  const K = kit(THREE, M);
  const parts = {}; const add = (name, obj, o = {}) => { scene.add(obj); parts[name] = { obj, y0: obj.position.y, drop: o.drop ?? 9, ...o }; return obj; };
  const R = 2.4, L = 8.6, BORE = 4.6, PR = 4.45, PH = 4.2, DECK = 14.2, CEIL = 14.9, CAMY = 23.3, LIFT = 1.1;
  const VX = 2.1, GAP = 13;           // supap x konumu, silindir aralığı
  const N = 4, OFF = [0, 540, 180, 360];   // ateşleme sırası 1-3-4-2 (silindir 1..4 çevrim kayması)
  const pinY = c => { const a = c * D2R; return R * Math.cos(a) + Math.sqrt(L * L - Math.pow(R * Math.sin(a), 2)); };
  const lift = (c, a0, len) => { const x = ((c - a0) % 720 + 720) % 720; return x < len ? Math.sin(Math.PI * x / len) : 0; };

  // --- taban ve yataklar
  const base = K.grp(); const plate = K.rbox(26, 14, .8, .4, M.koyu); plate.rotation.x = Math.PI / 2; plate.position.set(-.5, -5.4, 0); base.add(plate);
  for (const x of [-4.6, 4.6]) {
    const ped = K.grp(); const leg1 = K.box(1.2, 6, 1.2, M.blok); leg1.position.set(0, -2.7, -1.6); leg1.rotation.x = -.28; ped.add(leg1);
    const leg2 = leg1.clone(); leg2.position.z = 1.6; leg2.rotation.x = .28; ped.add(leg2);
    const ring = K.cyl(1.35, 1.35, 1.3, M.blok, 28); ring.rotation.z = Math.PI / 2; ped.add(ring); ped.position.x = x; base.add(ped);
  }
  // blok taşıyıcı arka direkler
  for (const x of [-5, 5]) { const post = K.box(1.6, 11.6, 1.6, M.blok); post.position.set(x, .4, -5.2); base.add(post); }
  add('taban', base, { drop: 0 });

  // --- krank mili (tek silindir) ve uzantı
  function crankUnit(xc) {
    const g = K.grp(); const spin = K.grp(); g.add(spin);
    for (const dx of [-1.05, 1.05]) { const web = K.rbox(.55, 5.2, 2.6, .5, M.celik); web.position.set(dx, R / 2 - .6, 0); spin.add(web); }
    const pin = K.cyl(.75, .75, 2.6, M.celik, 20); pin.rotation.z = Math.PI / 2; pin.position.y = R; spin.add(pin);
    const cw = K.cyl(2.2, 2.2, 2.6, M.celik, 28, false, Math.PI * .65, Math.PI * .7); cw.rotation.z = Math.PI / 2; cw.position.y = -.2; spin.add(cw);
    g.position.x = xc; g.userData.spin = spin; return g;
  }
  const crank = K.grp(); const shaft = K.cyl(.7, .7, 19.5, M.celik, 20); shaft.rotation.z = Math.PI / 2; shaft.position.x = -.4; crank.add(shaft);
  const cu0 = crankUnit(0); crank.add(cu0); add('krank', crank, { drop: 6 });

  // --- silindir ünitesi (blok + gömlek + kafa)
  function cylUnit() {
    const g = K.grp();
    g.add(K.halfBlock(12, 6.6, 6.0, DECK, BORE, M.blok));
    g.add(K.liner(BORE - .04, 6.0, DECK, M.ic));
    const head = K.grp(); head.add(K.halfBlock(12, 6.6, DECK, CEIL, 3.9, M.blokAcik)); head.add(K.halfBlock(12, 6.6, CEIL, 17.6, 0, M.blokAcik));
    const dome = K.liner(3.86, DECK, CEIL, M.ic); head.add(dome);
    g.add(head); return g;
  }
  add('silindir', cylUnit(), { drop: 12 });

  // --- piston, biyel
  const piston = K.piston(PR, PH); add('piston', piston, { drop: 10 });
  const rod = K.rod(L, M.kirmizi); add('biyel', rod, { drop: 8 });

  // --- buji, enjektör
  const plug = K.plug(); plug.position.set(0, CEIL - .15, 0); add('buji', plug, { drop: 8 });
  const inj = K.injector(); inj.position.set(-VX, CEIL - .1, 0); inj.rotation.z = -.12; add('enjektor', inj, { drop: 8 });

  // --- supaplar + yaylar
  const vIn = K.valve(M.mavi, 7.4); add('emme_supabi', vIn, { drop: 8 });
  const vEx = K.valve(M.egzoz, 7.4); add('egzoz_supabi', vEx, { drop: 8 });
  const springs = K.grp(); const spr = [];
  for (const x of [-VX, VX]) { const s = K.spring(.8, 3.4, 6.5); s.position.set(x, 17.6, 0); springs.add(s); const cap = K.cyl(1.05, 1.05, .25, M.celik, 24); cap.position.set(x, 21.1, 0); springs.add(cap); spr.push([s, cap]); }
  add('yaylar', springs, { drop: 7 });

  // --- emme / egzoz boruları (yana)
  const pin_ = K.pipe([[-VX, CEIL + .4, 0], [-VX - .6, 16.4, 0], [-4.6, 17.0, 0], [-8, 17.0, 0], [-11.5, 17.0, 0]], .95);
  add('emme_borusu', pin_, { drop: 6 });
  const pex = K.pipe([[VX, CEIL + .4, 0], [VX + .6, 16.4, 0], [4.6, 17.0, 0], [8, 17.0, 0], [11.5, 17.0, 0]], .95);
  add('egzoz_borusu', pex, { drop: 6 });

  // --- eksantrik mili (x boyunca) + kamlar
  function camLobe() {
    const s = new THREE.Shape(); const n = 48;
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; const nose = Math.pow(Math.max(0, Math.cos(a)), 3) * LIFT; const r = 1.0 + nose; const x = Math.sin(a) * r, y = -Math.cos(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.0, bevelEnabled: true, bevelSize: .05, bevelThickness: .05, bevelSegments: 1 }); g.translate(0, 0, -.5); g.rotateY(Math.PI / 2);
    return K.mesh(g, M.celik);
  }
  const cam = K.grp(); const camShaft = K.cyl(.45, .45, 13.8, M.celik, 16); camShaft.rotation.z = Math.PI / 2; camShaft.position.x = 2.4; cam.add(camShaft);
  const lobeIn = camLobe(), lobeEx = camLobe(); lobeIn.position.x = -VX; lobeEx.position.x = VX; cam.add(lobeIn, lobeEx);
  for (const x of [-4.4, 4.4]) { const b = K.box(1, 2.2, 1.6, M.blok); b.position.set(x, -1.2, -.2); cam.add(b); const r = K.cyl(.8, .8, 1.1, M.blok, 20); r.rotation.z = Math.PI / 2; r.position.x = x; cam.add(r); }
  cam.position.y = CAMY; add('eksantrik', cam, { drop: 6 });

  // --- triger: dişliler + kayış (x = +8.6 düzleminde)
  function timing(xp) {
    const g = K.grp(); const gc = K.gear(1.3, 14, .7, M.disli); gc.rotation.y = Math.PI / 2; gc.position.set(xp, 0, 0); g.add(gc);
    const gk = K.gear(2.6, 28, .7, M.disli); gk.rotation.y = Math.PI / 2; gk.position.set(xp, CAMY, 0); g.add(gk);
    const pts = []; for (let i = 0; i < 64; i++) { const a = i / 64 * Math.PI * 2; pts.push([Math.cos(a) * 1.75, Math.sin(a) * 1.75]); pts.push([Math.cos(a) * 3.05, CAMY + Math.sin(a) * 3.05]); }
    const h = hull(pts); const curve = new THREE.CatmullRomCurve3(h.map(([z, y]) => new THREE.Vector3(xp, y, z)), true);
    const tex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 8; const x = c.getContext('2d'); x.fillStyle = '#26282b'; x.fillRect(0, 0, 64, 8); x.fillStyle = '#3a3d42'; for (let i = 0; i < 8; i++) x.fillRect(i * 8, 0, 4, 8); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(70, 1); return t; })();
    const bm = M.kayis.clone(); bm.map = tex;
    const belt = K.mesh(new THREE.TubeGeometry(curve, 300, .32, 6, true), bm); belt.scale.set(1, 1, 1); g.add(belt);
    g.userData = { gc, gk, tex }; return g;
  }
  const trig = timing(9.0); add('triger', trig, { drop: 6 });

  // --- teker (krank ucunda)
  const wheel = K.wheel(5.2, 2.3); wheel.rotation.y = Math.PI / 2; wheel.position.set(-10.2, 0, 0); add('teker', wheel, { drop: 9 });

  // --- fişek (hikâye başı)
  const fisek = K.grp(); const fb = K.cyl(.55, .55, 2.6, M.kirmizi, 18); fb.position.y = 1.3; fisek.add(fb);
  const fc = K.cyl(.56, .56, .3, M.seramik, 18); fc.position.y = 2.65; fisek.add(fc);
  const fuse = K.cyl(.07, .07, 1, M.koyu, 6); fuse.position.set(.15, 3.2, 0); fuse.rotation.z = -.3; fisek.add(fuse);
  const fl = new THREE.Mesh(new THREE.IcosahedronGeometry(.25, 1), new THREE.MeshBasicMaterial({ color: '#ffd36a' })); fl.position.set(.32, 3.7, 0); fisek.add(fl);
  add('fisek', fisek, { drop: 14 });

  // --- diğer silindirler (2–4) + uzun krank + manifold + 4'lü triger
  const extra = K.grp(); const units = [];
  for (let i = 1; i < N; i++) {
    const u = K.grp(); u.position.x = i * GAP;
    u.add(cylUnit()); const p = K.piston(PR, PH); u.add(p); const r = K.rod(L, M.koyu); u.add(r);
    const b = K.plug(); b.position.set(0, CEIL - .15, 0); u.add(b);
    const vi = K.valve(M.mavi, 7.4), ve = K.valve(M.egzoz, 7.4); u.add(vi, ve);
    const sp = []; for (const x of [-VX, VX]) { const s = K.spring(.8, 3.4, 6.5); s.position.set(x, 17.6, 0); u.add(s); const cp = K.cyl(1.05, 1.05, .25, M.celik, 24); cp.position.set(x, 21.1, 0); u.add(cp); sp.push([s, cp]); }
    const cuX = crankUnit(0); u.add(cuX);
    const li = camLobe(), le = camLobe(); li.position.set(-VX, CAMY, 0); le.position.set(VX, CAMY, 0); u.add(li, le);
    for (const x of [-6.5]) { const ped = K.box(1.2, 5.4, 3, M.blok); ped.position.set(x, -2.7, 0); u.add(ped); }
    extra.add(u); units.push({ u, p, r, b, vi, ve, sp, cu: cuX, li, le });
  }
  const longShaft = K.cyl(.7, .7, GAP * (N - 1), M.celik, 20); longShaft.rotation.z = Math.PI / 2; longShaft.position.x = GAP * (N - 1) / 2 + 2; extra.add(longShaft);
  const longCam = K.cyl(.45, .45, GAP * (N - 1), M.celik, 16); longCam.rotation.z = Math.PI / 2; longCam.position.set(GAP * (N - 1) / 2 + 2, CAMY, 0); extra.add(longCam);
  const plate4 = K.rbox(GAP * (N - 1) + 4, 14, .8, .4, M.koyu); plate4.rotation.x = Math.PI / 2; plate4.position.set(GAP * (N - 1) / 2 + 6, -5.4, 0); extra.add(plate4);
  // manifoldlar: arkada uzun borular
  for (const [sx, m, yy] of [[-VX, M.boru, 19.6], [VX, M.boru, 18.2]]) {
    for (let i = 0; i < N; i++) extra.add(K.pipe([[i * GAP + sx, CEIL + .4, 0], [i * GAP + sx, 17.4, -2.2], [i * GAP + sx, yy, -5.2]], .7, m));
    const mm = K.cyl(.95, .95, GAP * (N - 1) + 4, m, 20); mm.rotation.z = Math.PI / 2; mm.position.set(GAP * (N - 1) / 2 + sx, yy, -5.4); extra.add(mm);
  }
  add('silindirler', extra, { drop: 10 });
  const trig4 = timing(GAP * (N - 1) + 9.0); add('triger4', trig4, { drop: 6 });

  // --- yanma odası efektleri (her silindir için)
  const MIX = new THREE.MeshStandardMaterial({ color: '#f0a23c', roughness: .95, metalness: 0, transparent: true, opacity: .92 });
  const FIRE = new THREE.MeshBasicMaterial({ color: '#ffd04a', transparent: true, opacity: .95 });
  const SMOKE = new THREE.MeshStandardMaterial({ color: '#8f9590', roughness: 1, metalness: 0, transparent: true, opacity: .8, depthWrite: false });
  function chamberFx(xc) {
    const g = new THREE.Group(); g.position.x = xc; scene.add(g); const r = rng(7 + xc * 13); const blobs = [];
    for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), MIX); const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 3.3; blobs.push({ m, x: Math.cos(a) * rr, z: Math.sin(a) * rr * .9 + .4, v: r(), s: .55 + r() * .5, ph: r() * 6 }); g.add(m); }
    const light = new THREE.PointLight('#ffb040', 0, 30, 1.6); light.position.y = 13; g.add(light);
    const spark = new THREE.Mesh(new THREE.IcosahedronGeometry(.45, 1), new THREE.MeshBasicMaterial({ color: '#e8f4ff' })); spark.position.y = CEIL - .3; g.add(spark);
    const puffs = []; for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), SMOKE.clone()); g.add(m); puffs.push(m); }
    return { g, blobs, light, spark, puffs };
  }
  const fx = [chamberFx(0), ...units.map(u => chamberFx(u.u.position.x))];

  // --- sabit fx malzeme klonları
  const FIRE2 = new THREE.MeshBasicMaterial({ color: '#ff7a2a', transparent: true, opacity: .95 });
  const mats = fx.map(() => ({ mix: MIX.clone(), fire: FIRE.clone(), fire2: FIRE2.clone(), smoke: SMOKE.clone() }));

  const cams = {
    genel: { p: [40, 36, 92], l: [0, 9, 0], fov: 34 },
    yakin: { p: [17, 24, 44], l: [0, 13, 0], fov: 32 },
    kesit: { p: [3, 18, 62], l: [0, 12, 0], fov: 32, drift: .012 },
    ust: { p: [18, 36, 44], l: [0, 19, 0], fov: 33 },
    alt: { p: [28, 12, 56], l: [0, 4, 0], fov: 34 },
    teker: { p: [-46, 14, 30], l: [-8, 3, 0], fov: 34 },
    triger: { p: [52, 28, 50], l: [6, 12, 0], fov: 34 },
    uzak: { p: [56, 48, 124], l: [0, 9, 0], fov: 34 },
    dort: { p: [52, 46, 122], l: [GAP * 1.5, 9, 0], fov: 34 },
    dort_yakin: { p: [44, 38, 96], l: [GAP * 1.5, 12, 0], fov: 34 },
  };

  // çatışmalar: bir parça eklenince diğerleri kalkar
  const conflicts = { emme_supabi: ['enjektor', 'fisek'], buji: ['fisek'], enjektor: ['fisek'], silindirler: ['emme_borusu', 'egzoz_borusu', 'triger'], triger4: ['triger'] };

  let beltOff = 0;
  function update(cyc, t, st, dt) {
    const on = n => parts[n] && parts[n].obj.visible;
    const k = n => (parts[n] && parts[n].k) || 0;
    const ef = st.efekt || 'yok';
    // ünite 0
    const c0 = cyc;
    const a0 = (c0 % 360) * D2R;
    cu0.userData.spin.rotation.x = a0;
    const py = pinY(c0);
    piston.position.set(0, py + .5 + (1 - eoK(k('piston'))) * 10, 0);
    // biyel: üst uç pistonda, alt uç krank piminde
    function placeRod(rodObj, c, yTop) { const a = (c % 360) * D2R; const by = R * Math.cos(a), bz = R * Math.sin(a); rodObj.position.set(rodObj.position.x, yTop, 0); rodObj.rotation.x = -Math.atan2(bz, yTop - by); }
    placeRod(rod, c0, py + (1 - eoK(k('biyel'))) * 8);
    // supaplar
    const valvesOn = on('emme_supabi');
    const liIn = lift(c0, -10, 200) * LIFT, liEx = lift(c0, 530, 200) * LIFT;
    vIn.position.set(-VX, CEIL - .05 - liIn + (1 - eoK(k('emme_supabi'))) * 8, 0);
    vEx.position.set(VX, CEIL - .05 - liEx + (1 - eoK(k('egzoz_supabi'))) * 8, 0);
    for (const [i, l] of [[0, liIn], [1, liEx]]) { const [s, cp] = spr[i]; s.scale.y = (3.5 - l) / 3.5; cp.position.y = 21.1 - l; }
    lobeIn.rotation.x = ((c0 - 90) / 2) * D2R; lobeEx.rotation.x = ((c0 - 630) / 2) * D2R;
    // triger
    for (const tg of [trig, trig4]) { tg.userData.gc.rotation.z = a0; tg.userData.gk.rotation.z = (c0 / 2) * D2R; }
    beltOff = c0 * .0009; trig.userData.tex.offset.x = beltOff; trig4.userData.tex.offset.x = beltOff;
    wheel.rotation.set(0, Math.PI / 2, 0); wheel.rotateZ(a0);
    // fişek pistonun üstünde
    fisek.position.set(0, py + .5 + PH / 2 + .1 + (1 - eoK(k('fisek'))) * 14, -.5);
    // diğer üniteler
    units.forEach((U, i) => {
      const c = c0 + OFF[i + 1]; const pyy = pinY(c); U.p.position.set(0, pyy + .5, 0); placeRod(U.r, c, pyy);
      U.cu.userData.spin.rotation.x = (c % 360) * D2R;
      const a = lift(c, -10, 200) * LIFT, b = lift(c, 530, 200) * LIFT;
      U.vi.position.set(-VX, CEIL - .05 - a, 0); U.ve.position.set(VX, CEIL - .05 - b, 0);
      U.sp[0][0].scale.y = (3.5 - a) / 3.5; U.sp[0][1].position.y = 21.1 - a; U.sp[1][0].scale.y = (3.5 - b) / 3.5; U.sp[1][1].position.y = 21.1 - b;
      U.li.rotation.x = ((c - 90) / 2) * D2R; U.le.rotation.x = ((c - 630) / 2) * D2R;
    });
    // efektler
    const multi = on('silindirler');
    fx.forEach((F, i) => {
      const c = c0 + OFF[i]; const visUnit = i === 0 ? on('silindir') : multi;
      const top = pinY(c) + .5 + PH / 2 + .15; const hgt = Math.max(.3, CEIL - top);
      let mix = 0, fire = 0, smoke = 0, sparkOn = 0;
      const cc = ((c % 720) + 720) % 720;
      if (ef === 'dongu' || (i > 0 && multi)) {
        if (cc < 180) mix = sm(0, 170, cc); else if (cc < 360) mix = 1;
        if (cc >= 356 && cc < 372) sparkOn = 1;
        if (cc >= 360 && cc < 470) fire = 1 - sm(420, 470, cc);
        if (cc >= 400) smoke = (1 - sm(560, 715, cc)) * sm(400, 450, cc);
      } else if (ef === 'karisim') mix = sm(st.t0, st.t0 + 1.2, t);
      else if (ef === 'kivilcim') { sparkOn = (Math.sin(t * 9) > .6) ? 1 : 0; mix = 0; }
      else if (ef === 'patlama' || ef === 'yanma') { const x = t - st.t0 - .4; sparkOn = x > -.15 && x < .05 ? 1 : 0; fire = x > 0 ? 1 - sm(.7, 1.6, x) : 0; smoke = x > .8 ? sm(.8, 1.4, x) : 0; mix = x < 0 && ef === 'yanma' ? 1 : 0; }
      else if (ef === 'duman') smoke = sm(st.t0, st.t0 + .8, t);
      if (!visUnit) { mix = fire = smoke = sparkOn = 0; }
      const m = mats[i];
      F.blobs.forEach((B, j) => {
        let s = 0, mat = m.mix;
        if (fire > .02) { s = fire * (.75 + .25 * Math.sin(t * 20 + B.ph)); mat = j % 3 === 0 ? m.fire2 : m.fire; }
        else if (smoke > .02) { s = smoke; mat = m.smoke; }
        else if (mix > .02) { s = mix; mat = m.mix; }
        B.m.visible = s > .02; if (!B.m.visible) return; B.m.material = mat;
        const ss = Math.min(1.1, Math.max(fire > .02 ? .75 : 0, hgt * .34)) * B.s * s * (fire > .02 ? 1.2 : 1);
        B.m.scale.setScalar(Math.max(.05, ss));
        B.m.position.set(B.x * Math.min(1, .55 + s * .45) + Math.sin(t * 1.3 + B.ph) * .15, top + ss * .7 + B.v * Math.max(0, hgt - ss * 1.4), B.z);
      });
      F.light.intensity = fire * 120 + sparkOn * 30; F.light.position.y = top + hgt / 2;
      F.spark.visible = sparkOn > 0 && visUnit; F.spark.scale.setScalar(.6 + Math.random() * .6);
      // egzoz dumanı (boru ucundan)
      const exOpen = (ef === 'dongu' || (i > 0 && multi)) && cc >= 540 && on('egzoz_supabi') ? 1 : 0;
      F.puffs.forEach((P, j) => {
        const ph = ((t * .8 + j / F.puffs.length) % 1);
        const end = multi ? [VX, 18.6, -7.5 - ph * 4] : [11.5 + ph * 3, 17.2 + ph * 5, 0];
        P.visible = exOpen > 0 && ph < .95 && (i === 0 || multi) && (multi ? true : on('egzoz_borusu'));
        if (!P.visible) return; P.position.set(end[0] + (multi ? 0 : 0), end[1] + ph * 2, end[2]); P.scale.setScalar(.6 + ph * 1.8); P.material.opacity = .7 * (1 - ph);
      });
    });
  }
  function eoK(x) { x = clamp(x); return 1 - Math.pow(1 - x, 3); }

  // ateşleme sırası göstergesi (4 silindirde)
  function overlay({ ox, W, H, t, st, cyc, strokeText }) {
    if (!st.ates_sirasi) return; const S = Math.min(W, H) / 1080; const order = [1, 3, 4, 2];
    const cur = Math.floor((((cyc % 720) + 720) % 720) / 180);   // 0..3 → sırayla
    strokeText('ATEŞLEME SIRASI', W / 2, H * .16, 34 * S, '#fff', '#111', 8 * S, 'Baslik');
    order.forEach((n, i) => { const x = W / 2 + (i - 1.5) * 120 * S; const on = i === cur; strokeText(String(n), x, H * .16 + 110 * S, (on ? 120 : 84) * S, on ? '#ffc928' : '#ffffff', '#111', 12 * S, 'Baslik'); if (i < 3) strokeText('-', x + 60 * S, H * .16 + 100 * S, 70 * S, '#fff', '#111', 8 * S, 'Baslik'); });
  }

  return { parts, cams, update, overlay, conflicts, tuketilen: ['fisek'], baslangic: opts.baslangic || [] };
}

// ======================= DİSK FREN SİSTEMİ =======================
function fren({ THREE, scene, M, opts }) {
  const K = kit(THREE, M);
  const parts = {}; const add = (name, obj, o = {}) => { scene.add(obj); parts[name] = { obj, y0: obj.position.y, drop: o.drop ?? 9, ...o }; return obj; };
  const ax = (o) => { o.rotation.z = Math.PI / 2; return o; };   // silindiri x eksenine yatır
  // taban + aks yatağı
  const base = K.grp(); const plate = K.rbox(36, 15, .8, .4, M.koyu); plate.rotation.x = Math.PI / 2; plate.position.set(7, -5.6, 0); base.add(plate);
  const ped = K.box(1.6, 5.6, 2.4, M.blok); ped.position.set(3.4, -2.8, 0); base.add(ped); const br = ax(K.cyl(1.2, 1.2, 1.7, M.blok, 24)); br.position.x = 3.4; base.add(br);
  const shaft = ax(K.cyl(.6, .6, 8.4, M.celik, 18)); shaft.position.x = -.4; base.add(shaft);
  add('taban', base, { drop: 0 });
  // teker (dışta) + göbek
  const wheel = K.wheel(5.6, 2.6); wheel.rotation.y = Math.PI / 2; wheel.position.set(-3.6, 0, 0); add('teker', wheel, { drop: 9 });
  const hub = K.grp(); const hb = ax(K.cyl(1.7, 1.7, 1.2, M.celik, 28)); hb.position.x = -1.5; hub.add(hb);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; const st = ax(K.cyl(.18, .18, 1.6, M.celik, 8)); st.position.set(-2.2, Math.cos(a) * 1.15, Math.sin(a) * 1.15); hub.add(st); }
  add('gobek', hub, { drop: 6 });
  // disk (havalandırmalı, delikli)
  const DR = 4.3, DX = .1;
  const disc = K.grp(); const dm = M.disk.clone(); dm.emissive = new THREE.Color('#000'); const discMats = [dm];
  for (const dx of [-.33, .33]) { const pl = ax(K.cyl(DR, DR, .28, dm, 64)); pl.position.x = DX + dx; disc.add(pl); }
  for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; const v = K.box(.4, DR - 1.9, .18, M.koyu); v.position.set(DX, Math.cos(a) * (DR + 1.9) / 2, Math.sin(a) * (DR + 1.9) / 2); v.rotation.x = -a; disc.add(v); }
  const hat = ax(K.cyl(1.9, 1.9, 1.0, dm, 40)); hat.position.x = DX - .7; disc.add(hat);
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2 + (i % 2) * .1; const r = 2.6 + (i % 3) * .55; const h = ax(K.cyl(.13, .13, .9, M.koyu, 8)); h.position.set(DX, Math.cos(a) * r, Math.sin(a) * r); disc.add(h); }
  add('disk', disc, { drop: 8 });
  // ABS dişli halkası + sensör + beyin
  const abs = K.grp(); const tr = K.gear(2.15, 36, .35, M.celik, .18, 0); tr.rotation.y = Math.PI / 2; tr.position.x = -.85; abs.add(tr);
  const sen = K.cyl(.32, .32, 1.6, M.koyu, 14); sen.position.set(-.85, -3.0, 0); abs.add(sen);
  const wire = K.pipe([[-.85, -3.8, 0], [-.6, -4.6, 1.2], [3, -4.7, 3.5], [7.5, -4.6, 3.5]], .1, M.koyu); abs.add(wire);
  const ecu = K.rbox(2.6, 1.4, 1.8, .3, M.koyu); ecu.position.set(8.8, -4.4, 3.5); abs.add(ecu);
  const led = new THREE.Mesh(new THREE.SphereGeometry(.22, 12, 8), new THREE.MeshBasicMaterial({ color: '#3a3a3a' })); led.position.set(8.8, -3.62, 3.5); abs.add(led);
  add('abs', abs, { drop: 7 });
  // kaliper (diskin üstünde, iki yanda balata)
  const CY = 3.25;
  const cal = K.grp(); const cIn = K.rbox(1.5, 3.0, 4.0, .4, M.kaliper); cIn.position.set(DX + 1.45, CY, 0); cal.add(cIn);
  const cOut = K.rbox(1.1, 2.6, 3.6, .4, M.kaliper); cOut.position.set(DX - 1.35, CY, 0); cal.add(cOut);
  const bridge = K.rbox(3.9, .9, 2.4, .3, M.kaliper); bridge.position.set(DX, CY + 1.7, 0); cal.add(bridge);
  const bolt = ax(K.cyl(.28, .28, 4.3, M.celik, 10)); bolt.position.set(DX, CY + 1.7, 1.4); cal.add(bolt);
  const brk = K.box(.6, 3.2, 1.0, M.blok); brk.position.set(DX + 2.4, CY - 2.2, -1.3); cal.add(brk);
  add('kaliper', cal, { drop: 8 });
  const pads = K.grp(); const padL = K.grp(), padR = K.grp();
  for (const [g, sgn] of [[padL, -1], [padR, 1]]) { const lin = K.rbox(.42, 1.5, 3.4, .3, M.balata); g.add(lin); const bk = K.box(.18, 1.7, 3.6, M.celik); bk.position.x = sgn * .3; g.add(bk); pads.add(g); g.position.y = CY - .2; }
  add('balatalar', pads, { drop: 7 });
  const cpis = ax(K.cyl(.85, .85, .9, M.krom, 24)); cpis.position.set(DX + .95, CY - .2, 0); add('fren_pistonu', cpis, { drop: 6 });
  // hortum + hidrolik
  const hp = [[DX + 2.2, CY + .9, 0], [4.2, 7.2, 0], [8.5, 7.8, 0], [12.4, 6.4, 0]];
  const hose = K.pipe(hp, .24, M.kayis); add('hortum', hose, { drop: 5 });
  const curve = new THREE.CatmullRomCurve3(hp.map(p => new THREE.Vector3(...p)));
  const FL = new THREE.MeshBasicMaterial({ color: '#ffb52e' }); const drops = []; const fluid = new THREE.Group(); scene.add(fluid);
  for (let i = 0; i < 18; i++) { const d = new THREE.Mesh(new THREE.SphereGeometry(.3, 10, 8), FL); fluid.add(d); drops.push(d); }
  // ana merkez + depo + servo + pedal
  const mc = K.grp(); const body = ax(K.cyl(.95, .95, 3.4, M.celik, 28)); body.position.set(14.1, 6.2, 0); mc.add(body);
  const res = K.rbox(2.2, 1.5, 1.6, .3, new THREE.MeshStandardMaterial({ color: '#f3e3a0', roughness: .3, transparent: true, opacity: .75 })); res.position.set(14.1, 7.8, 0); mc.add(res);
  const cap = K.cyl(.5, .5, .35, M.koyu, 16); cap.position.set(14.1, 8.75, 0); mc.add(cap);
  const mcp = ax(K.cyl(.7, .7, 1.0, M.koyu, 16)); mcp.position.set(13.0, 6.2, 0); mc.add(mcp);
  add('ana_merkez', mc, { drop: 7 });
  const servo = K.grp(); const drum = ax(K.cyl(2.4, 2.4, 1.8, M.koyu, 40)); drum.position.set(16.9, 6.2, 0); servo.add(drum);
  const rim2 = new THREE.Mesh(new THREE.TorusGeometry(2.4, .12, 8, 40), M.celik); rim2.rotation.y = Math.PI / 2; rim2.position.set(16.9, 6.2, 0); servo.add(rim2);
  add('servo', servo, { drop: 7 });
  const pedal = K.grp(); const piv = K.grp(); piv.position.set(21.5, 10.4, 0); pedal.add(piv);
  const arm = K.rbox(.6, 10.2, .6, .25, M.celik); arm.position.y = -5.1; piv.add(arm);
  const pad = K.rbox(2.4, .6, 2.0, .25, M.koyu); pad.position.set(-.5, -10.3, 0); pad.rotation.z = .3; piv.add(pad);
  const pv = K.cyl(.45, .45, 1.4, M.celik, 16); pv.rotation.x = Math.PI / 2; piv.add(pv);
  const stand = K.box(1.0, 15.6, 1.0, M.blok); stand.position.set(22.6, 2.6, -1); pedal.add(stand);
  const rodP = ax(K.cyl(.15, .15, 3.4, M.celik, 8)); pedal.add(rodP);
  add('pedal', pedal, { drop: 7 });
  // kıvılcımlar (sürtünme)
  const SP = new THREE.MeshBasicMaterial({ color: '#ffcf5a' }); const sparks = []; for (let i = 0; i < 16; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.1, 6, 4), SP); scene.add(m); sparks.push({ m, ph: i / 16 }); }

  const cams = {
    genel: { p: [40, 26, 66], l: [8, 2, 0], fov: 34 }, yakin: { p: [24, 14, 34], l: [0, 2.5, 0], fov: 32 }, disk: { p: [30, 9, 30], l: [0, 1, 0], fov: 32 },
    kaliper: { p: [18, 20, 24], l: [0, 3.4, 0], fov: 30 }, hortum: { p: [26, 24, 44], l: [8, 5, 0], fov: 34 }, pedal: { p: [38, 16, 34], l: [16, 5, 0], fov: 34 },
    teker: { p: [-34, 10, 30], l: [-3, 1, 0], fov: 34 }, abs: { p: [22, 1, 28], l: [3, -2.5, 1.5], fov: 32 }, uzak: { p: [52, 36, 92], l: [8, 2, 0], fov: 34 },
  };
  let W = 0, sp = 1, lastC = null, b = 0;
  function update(cyc, t, st, dt) {
    const on = n => parts[n] && parts[n].obj.visible; const ef = st.efekt || 'yok';
    const dθ = lastC == null ? 0 : cyc - lastC; lastC = cyc;
    // fren kuvveti hedefi
    const x = t - st.t0; let bt = 0;
    if (ef === 'fren' || ef === 'isinma' || ef === 'surtunme') bt = clamp((x - .2) / .5);
    else if (ef === 'abs') bt = x < .2 ? 0 : (Math.sin(x * 2 * Math.PI * 6) > 0 ? 1 : .35);
    else if (ef === 'kilit') bt = x > .2 ? 1 : 0;
    else if (ef === 'basinc') bt = clamp((x - .2) / .8) * .8;
    b += (bt - b) * Math.min(1, dt * (ef === 'abs' ? 30 : 10));
    // teker yavaşlar (kilitlenmede bir anda durur)
    const dec = ef === 'kilit' ? 50 : ef === 'abs' ? .55 : ef === 'basinc' ? .3 : .9;
    if (bt > .05 && (on('balatalar') || ef === 'kilit')) sp = Math.max(0, sp - dt * dec * (ef === 'kilit' ? 1 : b)); else sp = Math.min(1, sp + dt * 1.5);
    W += dθ * D2R * sp;
    wheel.rotation.set(0, Math.PI / 2, 0); wheel.rotateZ(W);
    for (const o of [disc, hub]) o.rotation.x = W; tr.rotation.set(W, Math.PI / 2, 0);
    // balata, piston, pedal
    const gap = .22 * (1 - b);
    padL.position.x = DX - .45 - .21 - gap; padR.position.x = DX + .45 + .21 + gap; cpis.position.x = DX + 1.2 + gap;
    piv.rotation.z = b * .3;
    const pa = new THREE.Vector3(0, -4.2, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), b * .3).add(piv.position);
    rodP.position.set((pa.x + 17.8) / 2, (pa.y + 6.2) / 2, 0); rodP.scale.y = Math.max(.3, Math.abs(pa.x - 17.8) / 3.4); rodP.rotation.z = Math.PI / 2 + Math.atan2(pa.y - 6.2, pa.x - 17.8);
    mcp.position.x = 13.0 - b * .5;
    // hidrolik akış
    const flow = on('hortum') && (b > .05 || ef === 'basinc');
    drops.forEach((d, i) => { d.visible = flow; if (!flow) return; const u = 1 - ((i / drops.length + t * .9) % 1); d.position.copy(curve.getPoint(u)); d.scale.setScalar(.7 + b * .5); });
    // ısınma: disk kızarır
    const heat = ef === 'isinma' ? sm(st.t0 + .4, st.t0 + 2.4, t) : Math.max(0, (dm.emissiveIntensity || 0) - dt * .4);
    dm.emissive.set('#ff4410'); dm.emissiveIntensity = heat * 1.6;
    // sürtünme kıvılcımları
    const spk = (ef === 'surtunme' || ef === 'kilit') && on('balatalar') && sp > .05;
    sparks.forEach(S => { S.m.visible = spk; if (!spk) return; const u = (S.ph + t * 2.2) % 1; S.m.position.set(DX + (Math.random() - .5) * .9, CY - 1.0 - u * 3, 2.0 + u * 3.5); S.m.scale.setScalar(1 - u); });
    // ABS ışığı
    led.material.color.set(ef === 'abs' && Math.sin(t * 20) > 0 ? '#ffb020' : on('abs') ? '#2fbf5a' : '#333');
  }
  function overlay({ ox, W: w, H, st, strokeText }) {
    if (!st.hiz_goster) return; const S = Math.min(w, H) / 1080; strokeText(`${Math.round(sp * 100)} km/sa`, w / 2, H * .2, 90 * S, '#fff', '#111', 12 * S, 'Baslik');
  }
  return { parts, cams, update, overlay, conflicts: {}, tuketilen: [], baslangic: opts.baslangic || [] };
}

// ======================= DEBRİYAJ + MANUEL ŞANZIMAN =======================
function sanziman({ THREE, scene, M, opts }) {
  const K = kit(THREE, M);
  const parts = {}; const add = (name, obj, o = {}) => { scene.add(obj); parts[name] = { obj, y0: obj.position.y, drop: o.drop ?? 9, ...o }; return obj; };
  const ax = o => { o.rotation.z = Math.PI / 2; return o; };
  const gearX = (r, x, y = 0, z = 0, m = M.disli, w = .9) => { const n = Math.max(10, Math.round(r * 9)); const g = K.gear(r, n, w, m, .32, r > 1.8 ? 5 : 0); const h = K.grp(g); g.rotation.y = Math.PI / 2; h.position.set(x, y, z); return h; };
  const CY = -5.2, RI = 2, RC0 = 3.2;
  const OG = { 1: { x: 7.2, rc: 1.5, ro: 3.7 }, 2: { x: 3.7, rc: 2.1, ro: 3.1 }, 3: { x: .6, rc: 2.6, ro: 2.6 } };
  // taban + motor ucu
  const base = K.grp(); const plate = K.rbox(44, 15, .8, .4, M.koyu); plate.rotation.x = Math.PI / 2; plate.position.set(-1, -10.6, 0); base.add(plate);
  for (const x of [-15, 13]) { const l = K.box(1.6, 9.4, 1.6, M.blok); l.position.set(x, -5.6, -3); base.add(l); }
  add('taban', base, { drop: 0 });
  const eng = K.grp(); const blk = K.rbox(5.4, 9, 7, .6, M.blok); blk.position.set(-20, -1, 0); eng.add(blk); const cs = ax(K.cyl(.7, .7, 4, M.celik, 16)); cs.position.x = -16; eng.add(cs);
  add('motor', eng, { drop: 6 });
  // volan (marş dişlili) + debriyaj
  const vol = K.grp(); const fw = ax(K.cyl(5, 5, .9, M.celik, 64)); vol.add(fw); const ring = K.gear(5.05, 72, .6, M.disli2, .3, 0); ring.rotation.y = Math.PI / 2; vol.add(ring); vol.position.x = -13.6;
  add('volan', vol, { drop: 8 });
  const disc = K.grp(); const fr = ax(K.cyl(3.7, 3.7, .45, M.balata, 48)); disc.add(fr); const core = ax(K.cyl(2.0, 2.0, .5, M.celik, 32)); disc.add(core);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; const sp = K.spring(.28, 1.0, 4, .07); sp.rotation.z = Math.PI / 2; sp.rotation.x = a; sp.position.set(.5, Math.cos(a) * 1.3, Math.sin(a) * 1.3); disc.add(sp); }
  disc.position.x = -12.7; add('debriyaj_diski', disc, { drop: 7 });
  const pp = K.grp(); const plateP = ax(K.cyl(3.9, 3.9, .5, M.celik, 48)); pp.add(plateP);
  const cover = ax(K.cyl(4.6, 4.6, 1.5, M.blokAcik, 48, true)); cover.position.x = .8; cover.material = M.blokAcik.clone(); cover.material.side = THREE.DoubleSide; pp.add(cover);
  const fingers = K.grp(); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; const f = K.box(.15, 2.2, .7, M.yay); f.position.set(1.5, Math.cos(a) * 1.9, Math.sin(a) * 1.9); f.rotation.x = -a; fingers.add(f); } pp.add(fingers);
  pp.position.x = -11.8; add('baski_plakasi', pp, { drop: 7 });
  const fork = K.grp(); const bear = ax(K.cyl(1.0, 1.0, .8, M.celik, 24)); bear.position.x = -9.6; fork.add(bear);
  const arm = K.rbox(.5, 7, .7, .2, M.kirmizi); arm.position.set(-9.2, 2.6, 0); fork.add(arm); add('debriyaj_catali', fork, { drop: 6 });
  // milller ve dişliler
  const inS = K.grp(); const sh = ax(K.cyl(.55, .55, 10, M.celik, 16)); sh.position.x = -8; inS.add(sh); const gi = gearX(RI, -4, 0, 0, M.disli, 1.0); inS.add(gi);
  const dogA = gearX(1.1, -3.0, 0, 0, M.celik, .4); inS.add(dogA); add('giris_mili', inS, { drop: 6 });
  const cnt = K.grp(); const csh = ax(K.cyl(.5, .5, 15.6, M.celik, 16)); csh.position.set(2.4, CY, 0); cnt.add(csh);
  const gc0 = gearX(RC0, -4, CY, 0, M.disli2, 1.0); cnt.add(gc0); const gck = {}; for (const k of [1, 2, 3]) { gck[k] = gearX(OG[k].rc, OG[k].x, CY, 0, M.disli2); cnt.add(gck[k]); }
  const gcR = gearX(1.4, 10.4, CY, 0, M.disli2, .8); cnt.add(gcR);
  add('ara_mil', cnt, { drop: 6 });
  const out = K.grp(); const osh = ax(K.cyl(.55, .55, 18, M.celik, 16)); osh.position.x = 6.5; out.add(osh);
  const gok = {}; for (const k of [1, 2, 3]) { gok[k] = gearX(OG[k].ro, OG[k].x); out.add(gok[k]); }
  const goR = gearX(2.4, 10.4, 0, 0, M.disli, .8); out.add(goR);
  const fl = ax(K.cyl(1.6, 1.6, .5, M.celik, 24)); fl.position.x = 15.2; out.add(fl);
  add('cikis_mili', out, { drop: 6 });
  const idler = gearX(1.2, 10.4, -3.2, 1.66, M.disli, .8); add('geri_dislisi', idler, { drop: 6 });
  // kavrama manşonları (senkromeç)
  const mk = () => { const g = K.grp(); const c = ax(K.cyl(1.35, 1.35, 1.1, M.krom, 32)); g.add(c); const gr = new THREE.Mesh(new THREE.TorusGeometry(1.36, .14, 8, 32), M.koyu); gr.rotation.y = Math.PI / 2; g.add(gr); return g; };
  const colA = mk(), colB = mk(); const cols = K.grp(colA, colB); add('kavramalar', cols, { drop: 6 });
  // vites kolu + çatallar
  const lev = K.grp(); const ball = new THREE.Mesh(new THREE.SphereGeometry(.9, 20, 14), M.koyu); ball.castShadow = true; ball.position.set(4, 6.4, 0); lev.add(ball);
  const stick = K.grp(); stick.position.copy(ball.position); lev.add(stick); const st1 = K.cyl(.22, .22, 6, M.celik, 10); st1.position.y = 3; stick.add(st1);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(.85, 20, 14), M.koyu); knob.position.y = 6.2; knob.castShadow = true; stick.add(knob);
  const rodA = ax(K.cyl(.2, .2, 9, M.celik, 8)); rodA.position.set(1, 3.6, -1); const rodB = ax(K.cyl(.2, .2, 9, M.celik, 8)); rodB.position.set(5, 3.6, 1); lev.add(rodA, rodB);
  const fkA = K.box(.35, 2.4, 2.8, M.kirmizi), fkB = K.box(.35, 2.4, 2.8, M.kirmizi); lev.add(fkA, fkB);
  add('vites_kolu', lev, { drop: 7 });
  // gövde (arka yarısı)
  const box = K.grp(); const bm = M.blokAcik; const back = K.box(26, 15, .6, bm); back.position.set(2, -2.4, -4.6); box.add(back);
  const bot = K.box(26, .6, 4.6, bm); bot.position.set(2, -9.6, -2.3); box.add(bot); const top = K.box(26, .6, 4.6, bm); top.position.set(2, 4.8, -2.3); box.add(top);
  for (const x of [-10.8, 14.8]) { const e = K.box(.6, 15, 4.6, bm); e.position.set(x, -2.4, -2.3); box.add(e); }
  const bell = ax(K.cyl(5.6, 5.6, 4.2, bm, 48, true, Math.PI / 2, Math.PI)); bell.material = bm.clone(); bell.material.side = THREE.DoubleSide; bell.position.set(-12.4, 0, 0); box.add(bell);
  add('kutu', box, { drop: 10 });
  // çıkış tekeri
  const wh = K.wheel(4.4, 2.2); wh.rotation.y = Math.PI / 2; wh.position.set(17.4, 0, 0); add('teker', wh, { drop: 8 });
  const SP = new THREE.MeshBasicMaterial({ color: '#ffcf5a' }); const sparks = []; for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.1, 6, 4), SP); scene.add(m); sparks.push({ m, ph: i / 14 }); }

  const cams = {
    genel: { p: [30, 26, 72], l: [-3, -1, 0], fov: 34 }, debriyaj: { p: [0, 12, 34], l: [-12, 0, 0], fov: 32 }, disliler: { p: [22, 8, 38], l: [3, -2.6, 0], fov: 32 },
    kol: { p: [22, 22, 30], l: [3, 5, 0], fov: 33 }, ust: { p: [6, 40, 26], l: [2, -2, 0], fov: 34 }, cikis: { p: [34, 10, 30], l: [12, -1, 0], fov: 32 },
    kesit: { p: [2, 2, 56], l: [1, -2, 0], fov: 32, drift: .01 }, uzak: { p: [44, 36, 100], l: [0, -1, 0], fov: 34 },
  };
  const LEV = { 0: [0, 0], 1: [-.35, .3], 2: [-.35, -.3], 3: [0, .3], 4: [0, -.3], R: [.35, .3] };   // [yan, ileri]
  let Ai = 0, Ao = 0, e = 1, lastC = null, cA = 0, cB = 0, lx = 0, lz = 0, idz = 0;
  function update(cyc, t, st, dt) {
    const on = n => parts[n] && parts[n].obj.visible; const ef = st.efekt || 'yok';
    const dθ = lastC == null ? 0 : (cyc - lastC) * D2R; lastC = cyc;
    const v = st.vites == null ? 0 : st.vites;
    const deb = st.debriyaj || 'birak'; const eT = deb === 'bas' ? 0 : deb === 'yarim' ? .45 : 1;
    e += (eT - e) * Math.min(1, dt * 4);
    const engaged = on('debriyaj_diski') && on('baski_plakasi') ? e : (on('giris_mili') ? 1 : 0);
    vol.rotation.x += dθ; cs.rotation.x = vol.rotation.x;
    Ai += dθ * engaged; const Ac = -Ai * RI / RC0;
    disc.rotation.x = Ai; pp.rotation.x = vol.rotation.x;
    disc.position.x = -12.7 + (1 - e) * .35; plateP.position.x = (1 - e) * .5; fingers.position.x = -(1 - e) * .5; bear.position.x = -9.6 - (1 - e) * .7; arm.rotation.z = (1 - e) * .25;
    inS.rotation.x = Ai;
    // ara mil kendi ekseninde döner: grubun dönme merkezi y=CY
    for (const g of [gc0, gck[1], gck[2], gck[3], gcR]) g.rotation.x = Ac; csh.rotation.x = Ac;
    const ok = {}; for (const k of [1, 2, 3]) { ok[k] = -Ac * OG[k].rc / OG[k].ro; gok[k].rotation.x = ok[k]; }
    // vites: manşon hedefleri
    const tA = v === 4 ? -1.2 : v === 3 ? 1.15 : 0, tB = v === 2 ? -1.15 : v === 1 ? 1.15 : 0;
    cA += (tA - cA) * Math.min(1, dt * 6); cB += (tB - cB) * Math.min(1, dt * 6);
    colA.position.x = -1.7 + cA; colB.position.x = 5.45 + cB;
    const tIdz = v === 'R' ? 0 : 2.4; idz += (tIdz - idz) * Math.min(1, dt * 5); idler.position.z = 1.66 + idz;
    let wOut = null;
    if (v === 1 || v === 2 || v === 3) wOut = ok[v]; else if (v === 4) wOut = Ai; else if (v === 'R') wOut = Ac * 1.4 / 2.4;
    if (wOut != null) { const target = wOut; Ao += (target - Ao) * Math.min(1, dt * 12); if (Math.abs(target - Ao) < .02) Ao = target; } 
    const idA = -Ac * 1.4 / 1.2; idler.rotation.x = idA;
    for (const o of [osh, fl, colA, colB, goR]) o.rotation.x = Ao;
    wh.rotation.set(0, Math.PI / 2, 0); wh.rotateZ(Ao);
    // kol ve çatallar
    const [sx, sz] = LEV[v] || LEV[0]; lx += (sx - lx) * Math.min(1, dt * 6); lz += (sz - lz) * Math.min(1, dt * 6);
    stick.rotation.set(-lx, 0, -lz);
    fkA.position.set(colA.position.x, 2.2, 0); fkB.position.set(colB.position.x, 2.2, 0);
    // güç akışı vurgusu
    const flow = ef === 'akis' ? .45 + .35 * Math.sin(t * 6) : 0;
    const glow = (g, k) => g.traverse(o => { if (o.isMesh && o.material && o.material.emissive) { if (!o.userData.mm) { o.material = o.material.clone(); o.userData.mm = 1; } o.material.emissive.set(k > 0 ? '#ff9a20' : '#000'); o.material.emissiveIntensity = k; } });
    const path = new Set(); if (flow) { path.add(gi); path.add(gc0); if (v >= 1 && v <= 3) { path.add(gck[v]); path.add(gok[v]); path.add(v === 3 ? colA : colB); } if (v === 4) path.add(colA); if (v === 'R') { path.add(gcR); path.add(idler); path.add(goR); } }
    for (const g of [gi, gc0, gck[1], gck[2], gck[3], gok[1], gok[2], gok[3], colA, colB, gcR, idler, goR]) glow(g, path.has(g) ? flow : 0);
    const spk = (ef === 'surtunme' || deb === 'yarim') && on('debriyaj_diski') && Math.abs(dθ) > 0;
    sparks.forEach(S => { S.m.visible = spk; if (!spk) return; const u = (S.ph + t * 2) % 1; const a = S.ph * 6.28 + t; S.m.position.set(-12.4, Math.cos(a) * (3.7 + u * 2), Math.sin(a) * (3.7 + u * 2) + 1); S.m.scale.setScalar(1 - u); });
  }
  function overlay({ ox, W, H, st, strokeText }) {
    if (st.vites == null || st.vites_goster === false) return; const S = Math.min(W, H) / 1080; const v = st.vites;
    const R = { 1: '3,95 : 1', 2: '2,36 : 1', 3: '1,60 : 1', 4: '1 : 1', R: 'GERİ' };
    strokeText(v === 0 ? 'BOŞ' : (v === 'R' ? 'R' : v + '. VİTES'), W * .5, H * .2, 70 * S, '#fff', '#111', 10 * S, 'Baslik');
    if (R[v]) strokeText(R[v], W * .5, H * .2 + 64 * S, 44 * S, '#ffc928', '#3b2600', 8 * S, 'Baslik');
  }
  return { parts, cams, update, overlay, conflicts: {}, tuketilen: [], kalici: ['vites', 'debriyaj'], baslangic: opts.baslangic || [] };
}

// ======================= DİFERANSİYEL =======================
function diferansiyel({ THREE, scene, M, opts }) {
  const K = kit(THREE, M);
  const parts = {}; const add = (name, obj, o = {}) => { scene.add(obj); parts[name] = { obj, y0: obj.position.y, drop: o.drop ?? 9, ...o }; return obj; };
  // konik (ayna/pinyon) dişli: kesik koni + yüzeyde dişler; eksen +y yönünde, dişli yüz yukarı
  function bevel(r0, r1, h, n, m) {
    const g = K.grp(); g.add(K.cyl(r1, r0, h, m, 48));
    const tilt = Math.atan2(r0 - r1, h), slant = Math.hypot(r0 - r1, h), rm = (r0 + r1) / 2, tw = Math.PI * rm / n;
    for (let i = 0; i < n; i++) { const hd = K.grp(); hd.rotation.y = -i / n * Math.PI * 2; const tt = K.box(.24, slant * .96, tw, m); tt.position.x = rm + .02; tt.rotation.z = tilt; hd.add(tt); g.add(hd); }
    return g;
  }
  const yx = o => { o.rotation.z = -Math.PI / 2; return o; };   // +y eksenini +x'e çevir
  const RR = 4.2, RP = 1.4;
  const base = K.grp(); const plate = K.rbox(34, 16, .8, .4, M.koyu); plate.rotation.x = Math.PI / 2; plate.position.set(0, -6.0, 2); base.add(plate);
  for (const x of [-6.5, 6.5]) { const p_ = K.box(1.5, 5.4, 2.2, M.blok); p_.position.set(x, -3.3, 0); base.add(p_); const r = K.cyl(1.1, 1.1, 1.6, M.blok, 24); r.rotation.z = Math.PI / 2; r.position.x = x; base.add(r); }
  const pst = K.box(1.6, 5.2, 1.6, M.blok); pst.position.set(0, -3.4, 9); base.add(pst);
  add('taban', base, { drop: 0 });
  // kardan + pinyon (z ekseni boyunca, önden gelir)
  const kardan = K.grp(); const ks = K.cyl(.6, .6, 14, M.celik, 16); ks.rotation.x = Math.PI / 2; ks.position.z = 11; kardan.add(ks);
  for (const z of [6, 16]) { const u = K.box(1.6, .5, .6, M.koyu); u.position.z = z; kardan.add(u); const u2 = K.box(.5, 1.6, .6, M.koyu); u2.position.z = z + .4; kardan.add(u2); }
  kardan.position.set(0, -.2, 0); add('kardan', kardan, { drop: 6 });
  const pin = bevel(RP, RP * .55, 1.3, 11, M.disli2); pin.rotation.x = -Math.PI / 2; pin.position.set(0, -.2, RR * .55 + 1.2); const pinH = K.grp(pin); add('pinyon', pinH, { drop: 6 });
  // ayna dişli + kafes (x ekseni etrafında döner)
  const carrier = K.grp(); add('kafes', carrier, { drop: 7 });
  const ring = bevel(RR, RR - .9, 1.0, 41, M.disli2); yx(ring); ring.position.x = 1.6; const ringH = K.grp(ring); add('ayna', ringH, { drop: 7 });
  const cage = K.grp(); const cb2 = K.cyl(2.0, 2.0, .4, M.celik, 40); cb2.rotation.z = Math.PI / 2; cb2.position.x = -2.5; cage.add(cb2);
  for (const sgn of [-1, 1]) { const bar = K.box(3.9, .45, .9, M.celik); bar.position.set(-.6, sgn * 2.35, 0); cage.add(bar); }
  const pinS = K.cyl(.32, .32, 4.6, M.celik, 12); pinS.position.x = -.65; cage.add(pinS); carrier.add(cage);
  // uydu dişliler (kafesle döner + kendi pimi etrafında)
  const sats = []; for (const sgn of [-1, 1]) { const s_ = bevel(1.05, .6, .7, 10, M.disli); s_.rotation.x = sgn > 0 ? Math.PI : 0; const h = K.grp(s_); h.position.set(-.65, sgn * 1.3, 0); sats.push(h); }
  const satG = K.grp(...sats); carrier.add(satG); add('uydular', satG, { drop: 5 });
  // yan dişliler + akslar + tekerler
  const sideL = K.grp(), sideR = K.grp(); const sgL = bevel(1.15, .65, .7, 12, M.disli); sgL.rotation.z = -Math.PI / 2; sideL.add(sgL); sideL.position.x = -1.95;
  const sgR = bevel(1.15, .65, .7, 12, M.disli); sgR.rotation.z = Math.PI / 2; sideR.add(sgR); sideR.position.x = .65; add('yan_disliler', K.grp(sideL, sideR), { drop: 5 });
  const axL = K.grp(), axR = K.grp(); const aL = K.cyl(.5, .5, 11, M.celik, 16); aL.rotation.z = Math.PI / 2; aL.position.x = -7.3; axL.add(aL); const aR = aL.clone(); aR.position.x = 6.0; axR.add(aR);
  add('akslar', K.grp(axL, axR), { drop: 5 });
  const wL = K.wheel(4.8, 2.4), wR = K.wheel(4.8, 2.4); wL.position.set(-13, 0, 0); wR.position.set(12, 0, 0); add('tekerler', K.grp(wL, wR), { drop: 8 });
  // gövde (arka yarı)
  const hs = K.grp(); const shell = new THREE.Mesh(new THREE.SphereGeometry(4.6, 40, 24, Math.PI / 2, Math.PI), M.blokAcik.clone()); shell.material.side = THREE.DoubleSide; shell.position.x = -.5; shell.castShadow = true; hs.add(shell);
  for (const sgn of [-1, 1]) { const tube = K.cyl(1.1, 1.1, 7, M.blokAcik, 24, false, Math.PI / 2, Math.PI); tube.rotation.z = Math.PI / 2; tube.position.x = -.5 + sgn * 7.4; tube.material = M.blokAcik.clone(); tube.material.side = THREE.DoubleSide; hs.add(tube); }
  add('kutu', hs, { drop: 9 });

  const cams = {
    genel: { p: [30, 30, 70], l: [0, 0, 2], fov: 34 }, yakin: { p: [22, 16, 40], l: [-.4, 0, 1], fov: 32 }, ust: { p: [5, 38, 22], l: [-.4, 0, 1], fov: 32 },
    uydular: { p: [-9, 10, 22], l: [-.6, 0, 0], fov: 30 }, kardan: { p: [22, 14, 40], l: [0, 0, 6], fov: 34 }, tekerler: { p: [0, 18, 58], l: [0, 0, 0], fov: 34 },
    sol: { p: [-30, 10, 26], l: [-11, 0, 0], fov: 34 }, sag: { p: [30, 10, 26], l: [10, 0, 0], fov: 34 }, uzak: { p: [30, 36, 84], l: [0, 0, 2], fov: 34 },
  };
  let P = 0, C = 0, L = 0, Rr = 0, Sp = 0, lastC = null, dif = 0;
  function update(cyc, t, st, dt) {
    const dθ = lastC == null ? 0 : (cyc - lastC) * D2R; lastC = cyc;
    const v = st.viraj || 'duz'; const tgt = v === 'sol' ? -.35 : v === 'sag' ? .35 : v === 'kayma' ? 1 : v === 'kayma_sol' ? -1 : 0;
    dif += (tgt - dif) * Math.min(1, dt * 3);
    P += dθ; const dC = dθ * RP / RR * 2.2; C += dC;          // ayna/kafes, pinyondan yavaş döner
    L += dC * (1 + dif); Rr += dC * (1 - dif); Sp += dC * dif * 1.15 / 1.05 * 2;
    pin.rotation.set(-Math.PI / 2, P, 0); ks.rotation.set(Math.PI / 2, P, 0); kardan.children.forEach((c, i) => { if (i) c.rotation.z = P; });
    ring.rotation.set(0, C, -Math.PI / 2); cage.rotation.x = C; satG.rotation.x = C;
    sats.forEach((h, i) => h.children[0].rotation.y = (i ? -1 : 1) * Sp);
    sideL.rotation.x = L; sideR.rotation.x = Rr; axL.rotation.x = L; axR.rotation.x = Rr;
    wL.rotation.set(0, Math.PI / 2, 0); wL.rotateZ(L); wR.rotation.set(0, Math.PI / 2, 0); wR.rotateZ(Rr);
    // güç akışı
    const ef = st.efekt || 'yok'; const k = ef === 'akis' ? .4 + .3 * Math.sin(t * 6) : 0;
    for (const g of [pin, ring, cage, satG, sideL, sideR]) g.traverse(o => { if (o.isMesh && o.material && o.material.emissive) { if (!o.userData.mm) { o.material = o.material.clone(); o.userData.mm = 1; } o.material.emissive.set(k ? '#ff9a20' : '#000'); o.material.emissiveIntensity = k; } });
    lastDif = dif;
  }
  let lastDif = 0;
  function overlay({ ox, W, H, st, strokeText }) {
    if (!st.hiz_goster) return; const S = Math.min(W, H) / 1080; const l = Math.round(100 * (1 + lastDif)), r = Math.round(100 * (1 - lastDif));
    strokeText('SOL %' + Math.max(0, l), W * .27, H * .2, 58 * S, '#fff', '#111', 10 * S, 'Baslik'); strokeText('SAĞ %' + Math.max(0, r), W * .73, H * .2, 58 * S, '#fff', '#111', 10 * S, 'Baslik');
  }
  return { parts, cams, update, overlay, conflicts: {}, tuketilen: [], kalici: ['viraj'], baslangic: opts.baslangic || [] };
}

// ======================= SERBEST DÜZENEK (Claude konuya göre tasarlar) =======================
// opts.duzenek = { parcalar:[{id, sekil, boyut, konum, donme, renk, malzeme, ebeveyn, eksen, yol, yazi, etiket}], hareketler:[{id, parca, tur, ...}] }
function serbest({ THREE, scene, M, opts }) {
  const K = kit(THREE, M); const D = opts.duzenek || { parcalar: [], hareketler: [] };
  const parts = {}, objs = {}, info = {};
  const root = new THREE.Group(); root.position.y = -6.2; scene.add(root);   // Claude'un zemini y=0
  const MAT = {
    mat: c => new THREE.MeshStandardMaterial({ color: c, roughness: .82, metalness: .02 }),
    plastik: c => new THREE.MeshStandardMaterial({ color: c, roughness: .42, metalness: .05 }),
    metal: c => new THREE.MeshStandardMaterial({ color: c, roughness: .32, metalness: .85 }),
    krom: c => new THREE.MeshStandardMaterial({ color: c, roughness: .16, metalness: 1, envMapIntensity: 1.2 }),
    cam: c => new THREE.MeshStandardMaterial({ color: c, roughness: .08, metalness: .1, transparent: true, opacity: .32, depthWrite: false }),
    lastik: c => new THREE.MeshStandardMaterial({ color: c, roughness: .95, metalness: 0 }),
    ahsap: c => new THREE.MeshStandardMaterial({ color: c, roughness: .75, metalness: 0 }),
    isik: c => new THREE.MeshStandardMaterial({ color: c, roughness: .4, emissive: new THREE.Color(c), emissiveIntensity: .9 }),
  };
  const num = (v, d, a = -200, b = 200) => { v = +v; return isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
  const v3 = (a, d = [0, 0, 0]) => Array.isArray(a) ? [0, 1, 2].map(i => num(a[i], d[i])) : d.slice();
  const col = c => /^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : '#9aa1a9';
  const axisRot = (o, e) => { if (e === 'x') o.rotation.z = Math.PI / 2; else if (e === 'z') o.rotation.x = Math.PI / 2; };
  function screenTex(txt, bg, fg, w, h) {
    const c = document.createElement('canvas'); c.width = 512; c.height = Math.max(64, Math.round(512 * h / Math.max(.1, w))); const x = c.getContext('2d');
    x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    const lines = String(txt || '').split('\n').slice(0, 3); let fs = Math.min(c.height / (lines.length + .6), 140);
    x.font = `bold ${fs}px Cap, sans-serif`; while (lines.some(l => x.measureText(l).width > c.width * .9) && fs > 20) { fs -= 4; x.font = `bold ${fs}px Cap, sans-serif`; }
    lines.forEach((l, i) => x.fillText(l, c.width / 2, c.height / 2 + (i - (lines.length - 1) / 2) * fs * 1.1));
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function build(p) {
    const b = Array.isArray(p.boyut) ? p.boyut.map(x => num(x, 1, .02, 120)) : [1, 1, 1];
    const m = (MAT[p.malzeme] || MAT.mat)(col(p.renk)); let o;
    switch (p.sekil) {
      case 'silindir': o = K.cyl(b[0] || 1, b[2] != null && p.sekil2 ? b[2] : (b[0] || 1), b[1] || 1, m, 40); axisRot(o, p.eksen); break;
      case 'kure': o = K.mesh(new THREE.SphereGeometry(b[0] || 1, 32, 20), m); break;
      case 'koni': o = K.cyl(0.001, b[0] || 1, b[1] || 1, m, 36); axisRot(o, p.eksen); break;
      case 'halka': o = K.mesh(new THREE.TorusGeometry(b[0] || 1, Math.min((b[1] || .2), (b[0] || 1) * .9), 16, 48), m); if (p.eksen === 'y') o.rotation.x = Math.PI / 2; else if (p.eksen === 'x') o.rotation.y = Math.PI / 2; break;
      case 'disli': o = K.gear(b[0] || 1, Math.round(num(b[2], 14, 6, 60)), b[1] || .5, m, Math.max(.12, (b[0] || 1) * .12), (b[0] || 1) > 1.5 ? 5 : 0); if (p.eksen === 'y') o.rotation.x = Math.PI / 2; else if (p.eksen === 'x') o.rotation.y = Math.PI / 2; break;
      case 'yay': o = K.spring(b[0] || .5, b[1] || 2, num(b[2], 6, 1, 30), Math.max(.05, (b[0] || .5) * .14), m); if (p.eksen === 'x') o.rotation.z = -Math.PI / 2; else if (p.eksen === 'z') o.rotation.x = Math.PI / 2; break;
      case 'boru': { const yol = (Array.isArray(p.yol) ? p.yol : []).slice(0, 16).map(q => new THREE.Vector3(...v3(q))); if (yol.length < 2) yol.push(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 2, 0)); const cv = new THREE.CatmullRomCurve3(yol); o = K.mesh(new THREE.TubeGeometry(cv, Math.max(20, yol.length * 16), b[0] || .2, 14), m); o.userData.curve = cv; break; }
      case 'kapsul': o = K.mesh(new THREE.CapsuleGeometry(b[0] || .5, b[1] || 1, 8, 20), m); axisRot(o, p.eksen); break;
      case 'ekran': { const w = b[0] || 3, h = b[1] || 2; o = K.grp(); const fr = K.rbox(w + .3, h + .3, .25, .12, MAT.plastik('#23262b')); o.add(fr); const tex = screenTex(p.yazi || '', p.ekran_renk || '#0f1a24', p.yazi_renk || '#7cf0a0', w, h); const sc = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); sc.position.z = .27; o.add(sc); o.userData.screen = { sc, w, h, bg: p.ekran_renk || '#0f1a24', fg: p.yazi_renk || '#7cf0a0', txt: p.yazi || '' }; break; }
      case 'ok': { const L = b[0] || 2; o = K.grp(); const sh = K.cyl(L * .06, L * .06, L * .7, m, 16); sh.position.y = L * .35; o.add(sh); const hd = K.cyl(.001, L * .16, L * .3, m, 20); hd.position.y = L * .85; o.add(hd); break; }
      default: { const r = Math.min(.25, Math.min(b[0] || 1, b[1] || 1, b[2] || 1) * .18); o = K.rbox(b[0] || 1, b[1] || 1, b[2] || 1, Math.max(.02, r), m); }
    }
    const g = new THREE.Group(); g.add(o); const pos = v3(p.konum), rot = v3(p.donme);
    g.position.set(...pos); g.rotation.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R); g.userData.base = { pos, rot: g.rotation.clone(), mesh: o, mat: m };
    return g;
  }
  const list = (D.parcalar || []).slice(0, 60);
  for (const p of list) { if (!p || !p.id || objs[p.id]) continue; objs[p.id] = build(p); info[p.id] = p; }
  for (const p of list) { if (!objs[p.id]) continue; const par = p.ebeveyn && objs[p.ebeveyn] && p.ebeveyn !== p.id ? objs[p.ebeveyn] : null; (par || root).add(objs[p.id]); }
  // görünürlük sahnede ebeveyne göre: alt parça kendi kaydını taşır
  for (const [id, g] of Object.entries(objs)) parts[id] = { obj: g, y0: g.position.y, drop: num((info[id] || {}).dusme, 6, 0, 30) };
  // hareketler
  const H = (D.hareketler || []).slice(0, 40).filter(h => h && h.id && objs[h.parca]);
  const st8 = {}; H.forEach(h => st8[h.id] = { k: 0, ang: 0 });
  const FL = {}; H.filter(h => h.tur === 'akis' && objs[h.parca].userData.base.mesh.userData.curve).forEach(h => {
    const mm = new THREE.MeshBasicMaterial({ color: col(h.renk || '#ffb52e'), toneMapped: false }); const arr = []; const n = Math.round(num(h.adet, 14, 3, 40)), rr = num(h.boyut, .22, .05, 2);
    for (let i = 0; i < n; i++) { const d = new THREE.Mesh(new THREE.SphereGeometry(rr, 10, 8), mm); d.visible = false; objs[h.parca].add(d); arr.push(d); } FL[h.id] = arr; });
  const LT = {}; H.filter(h => h.tur === 'parla').forEach(h => { const L = new THREE.PointLight(col(h.renk || '#ffd04a'), 0, 9, 2); objs[h.parca].add(L); LT[h.id] = L; });
  const RG = {}; H.filter(h => h.tur === 'sinyal').forEach(h => { const arr = []; for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(1, .06, 6, 48), new THREE.MeshBasicMaterial({ color: col(h.renk || '#4d9be6'), transparent: true, toneMapped: false })); r.visible = false; if ((h.eksen || 'y') === 'y') r.rotation.x = Math.PI / 2; else if (h.eksen === 'x') r.rotation.y = Math.PI / 2; objs[h.parca].add(r); arr.push(r); } RG[h.id] = arr; });

  // kameralar: kutu sınırından otomatik
  const box = new THREE.Box3(); const tmp = new THREE.Box3();
  const fit = (bb, dir, mul = 1) => { const c = bb.getCenter(new THREE.Vector3()), s = bb.getSize(new THREE.Vector3()); const w = Math.max(s.x, s.z * .7, 3.2), h = Math.max(s.y, 3.2);
    const dist = Math.max(w * 2.55, h * 1.75) * mul + 4; const d = new THREE.Vector3(...dir).normalize().multiplyScalar(dist); return { p: c.clone().add(d), l: c, fov: 34, drift: .02 }; };
  const DIRS = { genel: [0.55, 0.42, 1], on: [0, 0.18, 1], ust: [0.25, 1.4, 0.7], yan: [1, 0.3, 0.25], uzak: [0.6, 0.5, 1], arka: [-0.5, 0.4, -1] };
  const cache = {};
  function camFn(name) {
    name = String(name || 'genel'); if (cache[name]) return cache[name];
    root.updateMatrixWorld(true);
    let bb = null;
    if (name.startsWith('yakin:')) { const o = objs[name.slice(6)]; if (o) { bb = new THREE.Box3().setFromObject(o); if (bb.isEmpty()) bb = null; } }
    if (!bb) { box.makeEmpty(); for (const g of Object.values(objs)) { tmp.setFromObject(g); if (!tmp.isEmpty()) box.union(tmp); } bb = box.isEmpty() ? new THREE.Box3(new THREE.Vector3(-5, -6, -5), new THREE.Vector3(5, 4, 5)) : box.clone(); }
    const r = fit(bb, name.startsWith('yakin:') ? [0.5, 0.75, 1] : DIRS[name] || DIRS.genel, name === 'uzak' ? 1.45 : name.startsWith('yakin:') ? 1.5 : 1);
    if (name.startsWith('yakin:')) r.p.y = Math.max(r.p.y, -5);
    const out = { p: r.p, l: r.l, fov: r.fov, drift: r.drift }; cache[name] = out; return out;
  }
  // kameraları sahne değiştirmeden önce (parçalar yerindeyken) hesapla
  for (const k of Object.keys(DIRS)) camFn(k); for (const id of Object.keys(objs)) camFn('yakin:' + id);
  const yaziNow = {};
  function update(cyc, t, st, dt) {
    const act = new Set(Array.isArray(st.aktif) ? st.aktif : []);
    for (const h of H) {
      const g = objs[h.parca], B = g.userData.base, S = st8[h.id], on = act.has(h.id), sp = num(h.hiz, 90, -3000, 3000), per = num(h.sure, 1.6, .2, 20);
      if (h.tur === 'don') { if (on) S.ang += sp * D2R * dt; const ax = h.eksen || 'y'; g.rotation.copy(B.rot); g.rotateOnAxis(new THREE.Vector3(ax === 'x' ? 1 : 0, ax === 'y' ? 1 : 0, ax === 'z' ? 1 : 0), S.ang); }
      else if (h.tur === 'git_gel' || h.tur === 'git') {
        const off = v3(h.hedef); if (on) S.ph = (S.ph || 0) + dt;
        const k = h.tur === 'git' ? (S.k = on ? Math.min(1, S.k + dt / per) : S.k) : (on || S.k > 0 ? (S.k = .5 - .5 * Math.cos((S.ph || 0) / per * Math.PI * 2)) : 0);
        const kk = h.tur === 'git' ? k * k * (3 - 2 * k) : k;
        g.position.set(B.pos[0] + off[0] * kk, (parts[h.parca].k < 1 ? g.position.y : B.pos[1]) + off[1] * kk, B.pos[2] + off[2] * kk);
      } else if (h.tur === 'salla') { if (on) S.ph = (S.ph || 0) + dt; const a = num(h.aci, 20, -180, 180) * D2R * Math.sin((S.ph || 0) / per * Math.PI * 2) * (on ? 1 : 0); g.rotation.copy(B.rot); const ax = h.eksen || 'z'; g.rotateOnAxis(new THREE.Vector3(ax === 'x' ? 1 : 0, ax === 'y' ? 1 : 0, ax === 'z' ? 1 : 0), a); }
      else if (h.tur === 'yanip_son' || h.tur === 'parla') {
        const k = on ? (h.tur === 'parla' ? 1 : (Math.sin(t / per * Math.PI * 2) > 0 ? 1 : .1)) : 0;
        g.traverse(o => { if (o.isMesh && o.material && o.material.emissive && !o.userData.fx) { if (!o.userData.own) { o.material = o.material.clone(); o.userData.own = 1; o.userData.e0 = o.material.emissive.clone(); o.userData.ei0 = o.material.emissiveIntensity; } if (k > 0) { o.material.emissive.set(col(h.renk || '#ffd04a')); o.material.emissiveIntensity = 1.1 * k; } else { o.material.emissive.copy(o.userData.e0); o.material.emissiveIntensity = o.userData.ei0; } } });
        if (LT[h.id]) LT[h.id].intensity = on ? 14 * k : 0;
      } else if (h.tur === 'nabiz') { const k = on ? 1 + .12 * Math.sin(t * 6) : 1; B.mesh.scale.setScalar(k); }
      else if (h.tur === 'akis' && FL[h.id]) { const cv = B.mesh.userData.curve; const arr = FL[h.id]; arr.forEach((d, i) => { d.visible = on; d.userData.fx = 1; if (!on) return; let u = (i / arr.length + t * (sp / 360)) % 1; if (u < 0) u += 1; d.position.copy(cv.getPoint(h.ters ? 1 - u : u)); }); }
      else if (h.tur === 'sinyal' && RG[h.id]) { RG[h.id].forEach((r, i) => { r.visible = on; if (!on) return; const u = (t / per + i / 3) % 1; const R = .4 + u * num(h.boyut, 3, .5, 20); r.scale.set(R, R, R); r.material.opacity = 1 - u; }); }
    }
    // ekran yazıları (adımda "yazi": {ekranId: "metin"}; sonraki adımlarda sürer)
    if (st.yazi && typeof st.yazi === 'object') for (const [id, txt] of Object.entries(st.yazi)) {
      const sc = objs[id] && objs[id].userData.base.mesh.userData.screen; if (!sc || yaziNow[id] === txt) continue;
      yaziNow[id] = txt; sc.sc.material.map.dispose(); sc.sc.material.map = screenTex(txt, sc.bg, sc.fg, sc.w, sc.h); sc.sc.material.needsUpdate = true;
    }
  }
  // parça etiketleri (adımda "etiket": true ya da vurgulanan parça) — ekranda parçanın yanında
  function overlay({ ox, W, H, t, st, strokeText, camera }) {
    const ids = new Set(); if (st.etiket) for (const id of Object.keys(objs)) if (objs[id].visible && info[id] && info[id].etiket) ids.add(id);
    const vz = Array.isArray(st.vurgu) ? st.vurgu : st.vurgu ? [st.vurgu] : []; for (const id of vz) if (objs[id] && info[id] && info[id].etiket) ids.add(id);
    const S = Math.min(W, H) / 1080; const k = Math.min(1, Math.max(0, (t - st.t0 - .4) / .3));
    for (const id of ids) {
      const bb = new THREE.Box3().setFromObject(objs[id]); if (bb.isEmpty()) continue; const c = bb.getCenter(new THREE.Vector3()); c.y = bb.max.y; const p = c.project(camera); if (p.z > 1) continue;
      const x = (p.x * .5 + .5) * W, y = (-p.y * .5 + .5) * H - 24 * S; const txt = String(info[id].etiket).slice(0, 24);
      ox.save(); ox.globalAlpha = k; ox.font = `${30 * S}px Cap`; const tw = ox.measureText(txt).width;
      ox.fillStyle = 'rgba(20,22,26,.82)'; ox.beginPath(); ox.roundRect(x - tw / 2 - 16 * S, y - 40 * S, tw + 32 * S, 48 * S, 12 * S); ox.fill();
      ox.beginPath(); ox.moveTo(x - 10 * S, y + 8 * S); ox.lineTo(x + 10 * S, y + 8 * S); ox.lineTo(x, y + 20 * S); ox.fill();
      strokeText(txt, x, y - 6 * S, 30 * S, '#fff', '#000', 0, 'Cap'); ox.restore();
    }
  }
  return { parts, cams: {}, camFn, update, overlay, conflicts: {}, tuketilen: [], kalici: ['yazi'], baslangic: opts.baslangic || [] };
}

export const RIGS = { motor, fren, sanziman, diferansiyel, serbest };
