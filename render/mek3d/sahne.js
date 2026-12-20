// 3D Mekanizma sahnesi — tarayıcıda (başsız Chrome) çalışır; render.mjs kare kare çağırır.
// Kil görünümlü, açık gri zemin, kesit (yarısı açık) motor; parçalar adım adım kurulur.
import * as THREE from './vendor/three.module.min.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { RIGS } from './rigler.js';

const D2R = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const eo = x => { x = clamp(x); return 1 - Math.pow(1 - x, 3); };
const eio = x => { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const back = x => { x = clamp(x); const c = 1.5; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const lerp = (a, b, k) => a + (b - a) * k;

let W = 1080, H = 1920;
let renderer, scene, camera, gl, ov, ox, rig, M, man, cams;
const camCur = { p: new THREE.Vector3(), l: new THREE.Vector3(), fov: 34 };

// ---------- malzemeler ----------
function materials() {
  const std = (c, r = .7, m = .05, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...extra });
  return {
    blok: std('#3d4248', .75, .1, { envMapIntensity: .45 }), blokAcik: std('#4b5158', .7, .1, { envMapIntensity: .45 }), ic: std('#8c939b', .35, .6, { envMapIntensity: .8 }),
    krom: std('#e4e7eb', .2, 1, { envMapIntensity: 1.25 }), celik: std('#a4aab2', .32, .85), koyu: std('#2b2f34', .6, .3, { envMapIntensity: .5 }),
    kirmizi: std('#d8392c', .5, .1), mavi: std('#58a6ee', .45, .2), egzoz: std('#ea5a4a', .45, .2), lastik: std('#3a2e29', .92, 0, { envMapIntensity: .3 }),
    jant: std('#c9ced4', .3, .8), seramik: std('#f4f3ef', .35, 0), bakir: std('#c9913f', .35, .7), sari: std('#f2b53b', .5, .1),
    kayis: std('#26282b', .85, 0), yay: std('#c0c6cd', .3, .9), boru: std('#6c737b', .55, .4), turuncu: std('#e96a2c', .6, 0),
    disk: std('#b9bec4', .28, .9), balata: std('#7a5a44', .9, 0), kaliper: std('#d23b2c', .45, .2), yag: std('#e2b547', .4, .1),
    disli: std('#b8bdc4', .3, .9), disli2: std('#d0a24a', .35, .8), ahsap: std('#b98a5a', .8, 0),
  };
}

function setupRenderer(w, h, q = {}) {
  W = w; H = h;
  gl = document.createElement('canvas'); gl.width = W; gl.height = H;
  renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: q.aa !== false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = q.soft === false ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.localClippingEnabled = true;
  scene = new THREE.Scene();
  const bg = new THREE.Color('#d7dadf'); scene.background = bg; scene.fog = new THREE.Fog(bg, 260, 700);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture;
  scene.add(new THREE.HemisphereLight('#ffffff', '#9aa0a8', .55));
  const sun = new THREE.DirectionalLight('#ffffff', 2.6); sun.position.set(-18, 42, 26); sun.castShadow = true;
  sun.shadow.mapSize.set(q.shadow || 2048, q.shadow || 2048); Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 140 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = .03; scene.add(sun); scene.add(sun.target);
  const fill = new THREE.DirectionalLight('#dfe8ff', .55); fill.position.set(30, 12, -10); scene.add(fill);
  // fayans zemin
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#e3e5e9'; x.fillRect(0, 0, 256, 256); x.strokeStyle = '#ccd0d6'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, 253, 253);
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(40, 40); tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshStandardMaterial({ map: tex, roughness: .9, metalness: 0 }));
  g.rotation.x = -Math.PI / 2; g.position.y = -6.2; g.receiveShadow = true; scene.add(g);
  camera = new THREE.PerspectiveCamera(34, W / H, .5, 600);
  M = materials();
}

// ---------- 2D katman (başlık, altyazı, sayaç, işaretler) ----------
const FONTS = [['Cap', 'Poppins-Bold.ttf'], ['Baslik', 'ArchivoBlack-Regular.ttf']];
async function loadFonts() {
  for (const [n, f] of FONTS) { try { const ff = new FontFace(n, `url(fonts/${f})`); await ff.load(); document.fonts.add(ff); } catch (e) { console.log('font', f, e.message); } }
}
function strokeText(t, x, y, size, fill, stroke, lw, font = 'Cap', align = 'center') {
  ox.font = `${size}px ${font}`; ox.textAlign = align; ox.textBaseline = 'alphabetic'; ox.lineJoin = 'round';
  if (lw) { ox.strokeStyle = stroke; ox.lineWidth = lw; ox.strokeText(t, x, y); }
  ox.fillStyle = fill; ox.fillText(t, x, y);
}
const TRU = s => String(s || '').replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase();

function drawCaption(t) {
  const words = man.words || []; if (!words.length || man.captions === false) return;
  // aynı anda 2–3 kelimelik grup (örnekteki gibi kısa)
  let i = words.findIndex(w => t >= w.s && t < (w.e + .25)); if (i < 0) return;
  const g0 = words[i].g, grp = words.filter(w => w.g === g0);
  const S = Math.min(W, H) / 1080, size = Math.round(54 * S), y = H * (W > H ? .88 : .735);
  ox.font = `${size}px Cap`;
  const parts = grp.map(w => ({ w, tw: ox.measureText(w.w + ' ').width }));
  const tot = parts.reduce((a, p) => a + p.tw, 0) - ox.measureText(' ').width;
  let x = W / 2 - tot / 2;
  for (const p of parts) {
    if (t + .02 < p.w.s) { x += p.tw; continue; }   // henüz söylenmedi
    const red = p.w.v; const k = eo((t - p.w.s) / .12);
    ox.save(); ox.globalAlpha = k; strokeText(p.w.w, x, y, size, red ? '#ff3b2f' : '#ffffff', '#111', 10 * S, 'Cap', 'left'); ox.restore();
    x += p.tw;
  }
}
function drawTitle(st, t) {
  if (!st.baslik) return;
  const S = Math.min(W, H) / 1080, k = eo((t - st.t0) / .25), sc = back((t - st.t0) / .3);
  const red = st.baslik_renk === 'kirmizi';
  const txt = TRU(st.baslik); let size = Math.round(92 * S); ox.font = `${size}px Baslik`;
  while (ox.measureText(txt).width > W * .86 && size > 40) { size -= 4; ox.font = `${size}px Baslik`; }
  ox.save(); ox.globalAlpha = k; ox.translate(W / 2, H * .125); ox.scale(sc, sc);
  strokeText(txt, 0, 0, size, red ? '#ff3b2f' : '#ffc928', red ? '#4a0b06' : '#3b2600', 14 * S, 'Baslik');
  ox.restore();
}
function drawCounter(st, t, cyc) {
  if (!st.sayac) return;
  const S = Math.min(W, H) / 1080, tur = cyc / 360, k = eo((t - st.t0) / .25);
  const x0 = W * .2, y0 = H * .07;
  ox.save(); ox.globalAlpha = k;
  // kadran
  ox.fillStyle = '#20242a'; ox.beginPath(); ox.arc(x0, y0, 46 * S, 0, 7); ox.fill();
  ox.strokeStyle = '#ffc928'; ox.lineWidth = 9 * S; ox.beginPath(); ox.arc(x0, y0, 34 * S, -Math.PI / 2, -Math.PI / 2 + ((tur % 1) || (tur > 0 ? 1 : 0)) * Math.PI * 2); ox.stroke();
  strokeText(String(Math.min(3, Math.floor((((cyc % 720) + 720) % 720) / 180)) + 1), x0, y0 + 14 * S, 40 * S, '#fff', '#000', 0, 'Baslik');
  const turTxt = (Math.floor(tur * 10) / 10).toFixed(1).replace('.', ',') + ' TUR';
  strokeText(turTxt, x0 + 66 * S, y0 + 22 * S, 66 * S, '#ffc928', '#3b2600', 12 * S, 'Baslik', 'left');
  const ZN = ['1 EMME', '2 SIKIŞTIRMA', '3 ATEŞLEME', '4 EGZOZ'];
  const z = Math.min(3, Math.floor((cyc % 720) / 180));
  if (W > H) strokeText(st.sayac_yazi ? TRU(st.sayac_yazi) : ZN[z], x0 - 46 * S, y0 + 110 * S, 60 * S, '#ffc928', '#3b2600', 10 * S, 'Baslik', 'left');
  else strokeText(st.sayac_yazi ? TRU(st.sayac_yazi) : ZN[z], W / 2 + 40 * S, y0 + 108 * S, 72 * S, '#ffc928', '#3b2600', 12 * S, 'Baslik');
  ox.restore();
}
function drawMark(st, t) {
  const S = Math.min(W, H) / 1080, k = eo((t - st.t0 - .2) / .3); if (!st.isaret || k <= 0) return;
  ox.save(); ox.globalAlpha = k; const x = W * .78, y = H * .3;
  if (st.isaret === 'soru') { ox.translate(x, y); ox.rotate(Math.sin(t * 3) * .12); strokeText('?', 0, 40 * S, 150 * S, '#e8392c', '#5a0d06', 14 * S, 'Baslik'); }
  else if (st.isaret === 'carpi') { ox.strokeStyle = '#e8392c'; ox.lineWidth = 18 * S; ox.lineCap = 'round'; const r = 46 * S * back((t - st.t0 - .2) / .3); ox.beginPath(); ox.moveTo(x - r, y - r); ox.lineTo(x + r, y + r); ox.moveTo(x + r, y - r); ox.lineTo(x - r, y + r); ox.stroke(); }
  else if (st.isaret === 'tik') { ox.strokeStyle = '#2fbf5a'; ox.lineWidth = 20 * S; ox.lineCap = 'round'; ox.lineJoin = 'round'; ox.beginPath(); ox.moveTo(x - 50 * S, y); ox.lineTo(x - 12 * S, y + 40 * S); ox.lineTo(x + 56 * S, y - 46 * S); ox.stroke(); }
  else if (st.isaret === 'ok_yukari' || st.isaret === 'ok_asagi') { const d = st.isaret === 'ok_yukari' ? -1 : 1, bob = Math.sin(t * 6) * 10 * S; ox.translate(x, y + bob); ox.fillStyle = '#ffc928'; ox.strokeStyle = '#3b2600'; ox.lineWidth = 8 * S; ox.beginPath(); ox.moveTo(0, 70 * S * d); ox.lineTo(0, -30 * S * d); ox.stroke(); ox.beginPath(); ox.moveTo(-34 * S, -10 * S * d); ox.lineTo(0, -64 * S * d); ox.lineTo(34 * S, -10 * S * d); ox.closePath(); ox.fill(); ox.stroke(); }
  else if (st.isaret === 'don') { ox.strokeStyle = '#4d8fe0'; ox.lineWidth = 14 * S; ox.lineCap = 'round'; const a0 = -1.2 + t * 2; ox.beginPath(); ox.arc(x - 40 * S, y + 300 * S, 120 * S, a0, a0 + 3.6); ox.stroke(); }
  ox.restore();
}
function drawBadge(t) {
  const b = man.badge; if (!b) return; const S = Math.min(W, H) / 1080;
  ox.save(); ox.font = `${30 * S}px Cap`; const tw = ox.measureText(b).width;
  ox.fillStyle = 'rgba(20,22,26,.72)'; const x = W - tw - 70 * S, y = 46 * S; ox.beginPath(); ox.roundRect(x, y, tw + 40 * S, 52 * S, 26 * S); ox.fill();
  strokeText(b, x + 20 * S, y + 37 * S, 30 * S, '#fff', '#000', 0, 'Cap', 'left'); ox.restore();
}

// ---------- adımlar ----------
function stepAt(t) { const S = man.steps; let i = S.findIndex(s => t >= s.t0 && t < s.t1); if (i < 0) i = t < S[0].t0 ? 0 : S.length - 1; return [S[i], i]; }

// parçaların görünürlüğü: her adım parca_ekle / parca_cikar; ilk adımdan önce görünen yok (rig.baslangic hariç)
function partStates() {
  const st = {}; const set = new Set(rig.baslangic || []);
  for (const n of set) st[n] = { on: -10, off: Infinity };
  for (const s of man.steps) {
    const ekle = s.parca_ekle || [];
    ekle.forEach((n, j) => { if (!rig.parts[n]) return; if (!st[n] || st[n].off < s.t0) st[n] = { on: s.t0 + Math.min(.9, j * .35), off: Infinity }; });
    for (const n of s.parca_cikar || []) if (st[n] && st[n].off === Infinity) st[n].off = s.t0;
    for (const n of ekle) for (const c of (rig.conflicts || {})[n] || []) if (st[c] && st[c].off === Infinity && st[c].on < s.t0) st[c].off = s.t0;
    // patlamada tüketilen parçalar (fişek) yok olur
    if (s.efekt === 'patlama') for (const c of rig.tuketilen || []) if (st[c] && st[c].off === Infinity && st[c].on < s.t0 + .3) st[c].off = s.t0 + .42;
  }
  return st;
}
let PS = null;

// kamera
function camFor(st, t) {
  const pre = (rig.camFn && rig.camFn(st.kamera)) || cams[st.kamera] || cams.genel || rig.camFn('genel');
  const drift = (t - st.t0) * (pre.drift ?? .035);
  const p = pre.p.clone().sub(pre.l); if (W > H) p.multiplyScalar(.62 * Math.max(.75, H / W * 1.78) / 1); const ang = drift; const c = Math.cos(ang), s = Math.sin(ang);
  const q = new THREE.Vector3(p.x * c - p.z * s, p.y, p.x * s + p.z * c).add(pre.l);
  return { p: q, l: pre.l.clone(), fov: pre.fov || 34 };
}

let lastT = -1, cyc = 0, lastStep = -1;
function stepSpeed(st) {
  // derece / saniye (krank)
  const m = st.hareket || 'dur';
  return { dur: 0, yavas: 70, calis: 220, hizli: 900, yarim_tur: 0, ileri_geri: 0, rolanti: 2600 }[m] ?? 0;
}

function update(t) {
  const [st, si] = stepAt(t);
  // krank açısını sıralı tümle
  const dt = lastT < 0 ? 0 : clamp(t - lastT, 0, .2);
  if (si !== lastStep) {
    if (st.hareket === 'yarim_tur') st._c0 = cyc;
    if (st.aci != null) st._c0 = cyc;
    lastStep = si;
  }
  if (st.hareket === 'yarim_tur') cyc = st._c0 + 180 * eio((t - st.t0 - .2) / 1.2);
  else if (st.hareket === 'ileri_geri') cyc = (st._c0 ?? cyc) * 0 + 180 + 150 * Math.sin((t - st.t0) * 2.2);
  else if (st.aci != null && st.hareket === 'dur' && st.efekt !== 'patlama') cyc = lerp(st._c0 ?? cyc, st.aci, eio((t - st.t0) / .8));
  else if (st.efekt === 'patlama' && (st.hareket || 'dur') === 'dur') {   // patlama pistonu yukarı fırlatır
    if (st._p0 == null) st._p0 = st.aci != null ? st.aci : cyc;
    const up = Math.ceil((st._p0 + 1) / 360) * 360; const x = (t - st.t0 - .62) / .4;
    cyc = x <= 0 ? (st.aci != null ? lerp(st._c0 ?? cyc, st.aci, eio((t - st.t0) / .4)) : st._p0) : lerp(st._p0, up, eo(x));
  }
  else cyc += stepSpeed(st) * dt;
  lastT = t;
  // görünürlük + kurulum animasyonu
  for (const [n, P] of Object.entries(rig.parts)) {
    const s = PS[n]; let k = 0, dy = 0;
    if (s) { const a = (t - s.on) / .55; const b = (t - s.off) / .35; k = clamp(a) * (1 - clamp(b)); dy = (1 - back(a)) * (P.drop ?? 9) + clamp(b) * 4; }
    P.obj.visible = k > .01; P.k = k;
    P.obj.position.y = (P.y0 ?? 0) + (k < 1 ? dy : 0);
    P.obj.scale.setScalar(lerp(.6, 1, eo(k * 1.4)) * (P.s0 ?? 1));
  }
  // vurgu: parlayan nabız
  const pulse = .5 + .5 * Math.sin((t - st.t0) * 7);
  for (const [n, P] of Object.entries(rig.parts)) {
    const on = (st.vurgu === n || (Array.isArray(st.vurgu) && st.vurgu.includes(n)));
    P.obj.traverse(o => { if (o.isMesh && o.material && o.material.emissive && !o.userData.fx) { if (!o.userData.m0) { o.material = o.material.clone(); o.userData.m0 = 1; o.userData.se = o.material.emissive.clone(); o.userData.si = o.material.emissiveIntensity; } if (on) { o.material.emissive.set('#ffb020'); o.material.emissiveIntensity = .25 + .35 * pulse; } else { o.material.emissive.copy(o.userData.se); o.material.emissiveIntensity = o.userData.si; } } });
  }
  rig.update(cyc, t, st, dt);
  // kamera yumuşak geçiş
  const tgt = camFor(st, t);
  if (lastT === t && camCur.init !== true) { camCur.p.copy(tgt.p); camCur.l.copy(tgt.l); camCur.fov = tgt.fov; camCur.init = true; }
  const kk = 1 - Math.pow(.0009, dt || .033);
  camCur.p.lerp(tgt.p, kk); camCur.l.lerp(tgt.l, kk); camCur.fov = lerp(camCur.fov, tgt.fov, kk);
  camera.position.copy(camCur.p); camera.fov = camCur.fov; camera.updateProjectionMatrix(); camera.lookAt(camCur.l);
  return st;
}

window.mekSetup = async function (m) {
  man = m; setupRenderer(m.w || 1080, m.h || 1920, m.q || {});
  ov = document.createElement('canvas'); ov.width = W; ov.height = H; ox = ov.getContext('2d');
  await loadFonts();
  const R = RIGS[m.rig] || RIGS.motor;
  rig = R({ THREE, scene, M, opts: m.rig_opts || {} });
  // kalıcı durumlar (vites, debriyaj, viraj): adımda yazılmadıysa önceki adımdan sürer
  const keep = {}; for (const s of man.steps) { for (const k of rig.kalici || []) { if (s[k] !== undefined && s[k] !== null && s[k] !== '') keep[k] = s[k]; else if (keep[k] !== undefined) s[k] = keep[k]; } }
  cams = {}; for (const [k, v] of Object.entries(rig.cams)) cams[k] = { p: new THREE.Vector3(...v.p), l: new THREE.Vector3(...v.l), fov: v.fov, drift: v.drift };
  PS = partStates();
  return { parts: Object.keys(rig.parts), cams: Object.keys(cams) };
};
function draw(t) {
  const st = update(t);
  renderer.render(scene, camera);
  ox.clearRect(0, 0, W, H); ox.drawImage(gl, 0, 0);
  // hafif vinyet
  const g = ox.createRadialGradient(W / 2, H * .45, H * .3, W / 2, H * .5, H * .75); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(40,44,52,.22)'); ox.fillStyle = g; ox.fillRect(0, 0, W, H);
  drawTitle(st, t); drawCounter(st, t, cyc); drawMark(st, t); drawCaption(t); drawBadge(t);
  if (rig.overlay) rig.overlay({ ox, W, H, t, st, cyc, strokeText, TRU, camera });
}
window.mekFrame = function (t, q = .9) { draw(t); return ov.toDataURL('image/jpeg', q); };
window.mekDraw = function (t) { draw(t); return ov; };   // tarayıcı önizlemesi
window.mekStep = function (t) { update(t); return true; };   // çizmeden ilerlet (parçalı çizimde başa sarma)
window.mekReady = true;
