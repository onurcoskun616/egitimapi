// Ortak 3D parça yapıcıları (kodla çizilen modeller — telifsiz)
export function kit(THREE, M) {
  const mesh = (g, m, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; return o; };
  const grp = (...ch) => { const g = new THREE.Group(); ch.forEach(c => c && g.add(c)); return g; };
  const cyl = (r1, r2, h, m, seg = 40, open = false, ts = 0, tl = Math.PI * 2) => mesh(new THREE.CylinderGeometry(r1, r2, h, seg, 1, open, ts, tl), m);
  const box = (w, h, d, m) => mesh(new THREE.BoxGeometry(w, h, d), m);
  const rbox = (w, h, d, r, m) => { // yuvarlatılmış kutu
    const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: Math.min(r, .25), bevelThickness: Math.min(r, .25), bevelSegments: 3, curveSegments: 8 });
    g.translate(0, 0, -d / 2); return mesh(g, m);
  };
  // Yarım (kesit) blok: üstten bakışta dikdörtgen, ön yarısı yok, ortasında yarım silindir boşluk. y0..y1 arası.
  function halfBlock(w, d, y0, y1, bore, m, opts = {}) {
    const s = new THREE.Shape(); const hw = w / 2;
    s.moveTo(-hw, 0); s.lineTo(-hw, -d); s.lineTo(hw, -d); s.lineTo(hw, 0);
    if (bore > 0) { s.lineTo(bore, 0); s.absarc(0, 0, bore, 0, -Math.PI, true); }
    s.lineTo(-hw, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: !!opts.bevel, bevelSize: .2, bevelThickness: .2, bevelSegments: 2, curveSegments: 40 });
    // şekil düzlemi (x, y) → dünya (x, z); ekstrüzyon aşağı → yukarı
    g.rotateX(Math.PI / 2); g.translate(0, y1, 0);
    const o = mesh(g, m); return o;
  }
  // iç gömlek (yalnız arka yarı)
  const liner = (r, y0, y1, m) => { const o = cyl(r, r, y1 - y0, m, 48, true, Math.PI / 2, Math.PI); o.material = m.clone(); o.material.side = THREE.BackSide; o.castShadow = false; o.receiveShadow = false; o.position.y = (y0 + y1) / 2; return o; };
  function piston(r, h, m = M.krom) {
    const g = grp(); const body = cyl(r, r, h, m, 56); g.add(body);
    for (const k of [.28, .16, .04]) { const ring = mesh(new THREE.TorusGeometry(r * 1.002, .09, 8, 56), M.koyu); ring.rotation.x = Math.PI / 2; ring.position.y = h / 2 - h * k - .25; g.add(ring); }
    const top = cyl(r * .96, r, .18, m, 56); top.position.y = h / 2 + .05; g.add(top);
    const pin = cyl(.45, .45, r * 1.9, M.celik, 20); pin.rotation.z = Math.PI / 2; pin.position.y = -h * .12; g.add(pin);
    return g;
  }
  function rod(L, m = M.koyu) { // y=0 küçük uç (pim), y=-L büyük uç
    const g = grp(); const beam = rbox(.9, L - 1.2, .7, .3, m); beam.position.y = -L / 2; g.add(beam);
    const e1 = cyl(.85, .85, .8, m, 28); e1.rotation.z = Math.PI / 2; g.add(e1);
    const e2 = cyl(1.3, 1.3, .9, m, 28); e2.rotation.z = Math.PI / 2; e2.position.y = -L; g.add(e2);
    const cap = cyl(.5, .5, 1.0, M.celik, 16); cap.rotation.z = Math.PI / 2; cap.position.y = -L; g.add(cap);
    return g;
  }
  function gear(r, teeth, depth, m = M.disli, th = .45, holes = 5) {
    const s = new THREE.Shape(); const n = teeth * 4;
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, q = i % 4; const rr = (q === 1 || q === 2) ? r + th : r; const x = Math.cos(a) * rr, y = Math.sin(a) * rr; i ? s.lineTo(x, y) : s.moveTo(x, y); }
    for (let i = 0; i < holes; i++) { const a = i / holes * Math.PI * 2; const h = new THREE.Path(); h.absarc(Math.cos(a) * r * .55, Math.sin(a) * r * .55, r * .14, 0, Math.PI * 2, false); s.holes.push(h); }
    const hub = new THREE.Path(); hub.absarc(0, 0, r * .16, 0, Math.PI * 2, false); s.holes.push(hub);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: .06, bevelThickness: .06, bevelSegments: 1, curveSegments: 24 }); g.translate(0, 0, -depth / 2);
    return mesh(g, m);
  }
  function spring(r, h, turns, wire = .13, m = M.yay) {
    class Helix extends THREE.Curve { getPoint(u) { const a = u * turns * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * r, u * h, Math.sin(a) * r); } }
    return mesh(new THREE.TubeGeometry(new Helix(), Math.round(turns * 28), wire, 8, false), m);
  }
  function wheel(R = 5, w = 2.2) {
    const g = grp();
    const tire = mesh(new THREE.TorusGeometry(R - .95, .95, 18, 60), M.lastik); tire.scale.z = w / 1.9; g.add(tire);
    for (const zz of [-w * .22, w * .22]) { const gr = mesh(new THREE.TorusGeometry(R - .02, .1, 6, 60), M.koyu); gr.position.z = zz; g.add(gr); }
    const rim = cyl(R - 1.75, R - 1.75, w * .7, M.jant, 48); rim.rotation.x = Math.PI / 2; g.add(rim);
    const face = cyl(R - 2.1, R - 2.1, w * .72, M.koyu, 48); face.rotation.x = Math.PI / 2; face.scale.set(1, 1.02, 1); g.add(face);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; const sp = box(.9, R - 2.4, .5, M.jant); sp.position.set(Math.cos(a) * (R - 2.4) / 2, Math.sin(a) * (R - 2.4) / 2, w * .38); sp.rotation.z = a - Math.PI / 2; g.add(sp); }
    const hub = cyl(.9, .9, w * .9, M.jant, 24); hub.rotation.x = Math.PI / 2; g.add(hub);
    return g; // eksen: z
  }
  function valve(color, len = 7, head = 1.25) { // y=0 tabla altı, gövde yukarı
    const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(head, 0), new THREE.Vector2(head, .18), new THREE.Vector2(.5, .55), new THREE.Vector2(.2, 1.0), new THREE.Vector2(.2, len), new THREE.Vector2(0, len)];
    const v = mesh(new THREE.LatheGeometry(pts, 36), color); return v;
  }
  function plug() { // y=0 elektrot ucu
    const g = grp();
    const el = cyl(.12, .12, .5, M.celik, 10); el.position.y = .25; g.add(el);
    const thr = cyl(.55, .55, 1.6, M.celik, 20); thr.position.y = 1.3; g.add(thr);
    const hex = cyl(.95, .95, .8, M.celik, 6); hex.position.y = 2.5; g.add(hex);
    const cer = cyl(.5, .62, 3.2, M.seramik, 24); cer.position.y = 4.5; g.add(cer);
    for (let i = 0; i < 4; i++) { const r = mesh(new THREE.TorusGeometry(.58, .08, 6, 24), M.seramik); r.rotation.x = Math.PI / 2; r.position.y = 3.6 + i * .5; g.add(r); }
    const tip = cyl(.25, .25, .8, M.celik, 12); tip.position.y = 6.4; g.add(tip);
    return g;
  }
  function injector() {
    const g = grp(); const n = cyl(.2, .35, 1.2, M.celik, 12); n.position.y = .6; g.add(n);
    const b = cyl(.7, .7, 2.8, M.bakir, 20); b.position.y = 2.6; g.add(b);
    const c = cyl(.85, .85, .6, M.koyu, 20); c.position.y = 4.2; g.add(c);
    const hose = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 4.4, 0), new THREE.Vector3(0, 5.8, 0), new THREE.Vector3(1.6, 6.4, 0), new THREE.Vector3(3.6, 5.8, 0)]), 20, .22, 8), M.bakir); g.add(hose);
    return g;
  }
  function pipe(points, r, m = M.boru) { return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), 40, r, 20), m); }
  function blob(m) { return mesh(new THREE.IcosahedronGeometry(1, 2), m, false); }
  return { mesh, grp, cyl, box, rbox, halfBlock, liner, piston, rod, gear, spring, wheel, valve, plug, injector, pipe, blob };
}
