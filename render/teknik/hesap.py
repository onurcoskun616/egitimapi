# 2B düzlem gerilme hesabı (sonlu elemanlar, ikinci derece üçgen). Girdi: {"id":{dis,delikler,catlaklar,yuk,bolge}} (mm) → ağ, gerilme katı, kuvvet akış çizgileri.
# Yalnız numpy + scipy + shapely. Gerilmeler anma gerilmesine oranlıdır (1 = parçanın düz yerindeki gerilme).
import sys, json, math
import numpy as np, scipy.sparse as sp
from scipy.sparse.linalg import splu
from scipy.spatial import Delaunay, cKDTree
from shapely.geometry import Polygon, Point, LineString, MultiPolygon
from shapely import contains_xy

def yuvarla(P):   # [[x,y,r?]…] → köşeleri r yarıçapla yuvarlatılmış çokgen
    P = [list(map(float, p)) + [0.] * (3 - len(p)) for p in P]; out = []
    for i, (x, y, r) in enumerate(P):
        a, b = np.array(P[i - 1][:2]), np.array(P[(i + 1) % len(P)][:2]); c = np.array([x, y]); u, v = a - c, b - c; lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        if r <= 0 or lu == 0 or lv == 0: out.append((x, y)); continue
        u /= lu; v /= lv; th = math.acos(max(-1, min(1, float(u @ v))))
        if th > math.pi - 1e-3: out.append((x, y)); continue
        d = min(r / math.tan(th / 2), .49 * lu, .49 * lv); r = d * math.tan(th / 2); m = c + (u + v) / np.linalg.norm(u + v) * (r / math.sin(th / 2)); p0, p1 = c + u * d, c + v * d
        a0, a1 = math.atan2(*(p0 - m)[::-1]), math.atan2(*(p1 - m)[::-1]); da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi; n = max(4, int(abs(da) / .15))
        out += [tuple(m + r * np.array([math.cos(a0 + da * k / n), math.sin(a0 + da * k / n)])) for k in range(n + 1)]
    return out

def bolge(H):
    g = Polygon(yuvarla(H['dis'])).buffer(0)
    for d in H.get('delikler') or []:
        g = g.difference(Point(d[0], d[1]).buffer(d[2], quad_segs=14) if not isinstance(d[0], (list, tuple)) else Polygon(yuvarla(d)))
    for c in H.get('catlaklar') or []: g = g.difference(LineString([p[:2] for p in c['yol']]).buffer(max(.02, float(c.get('uc', .1))), quad_segs=12))
    if isinstance(g, MultiPolygon): g = max(g.geoms, key=lambda q: q.area)
    return g

def ag(g, ince=1.):
    x0, y0, x1, y1 = g.bounds; boy = max(x1 - x0, y1 - y0); hmax = boy / 34 / ince
    halka = [np.array(r.coords)[:-1] for r in [g.exterior, *g.interiors]]; F, Fh = [], []
    for R in halka:
        L = np.linalg.norm(np.roll(R, -1, 0) - R, axis=1); h = np.minimum(L, np.roll(L, 1)); k = h < hmax; F.append(R[k]); Fh.append(np.maximum(h[k], boy / 9000))
        d0 = R - np.roll(R, 1, 0); d1 = np.roll(R, -1, 0) - R; cr = d0[:, 0] * d1[:, 1] - d0[:, 1] * d1[:, 0]; a = np.abs(np.arctan2(cr, (d0 * d1).sum(1))) > .35; F.append(R[a]); Fh.append(np.full(a.sum(), hmax * .22))   # keskin köşeler
    F = np.vstack(F); Fh = np.concatenate(Fh)
    def hs(P):
        o = np.full(len(P), hmax)
        for i in range(0, len(P), 4000): q = P[i:i + 4000]; o[i:i + 4000] = np.minimum(hmax, (Fh[None] + .16 * np.linalg.norm(q[:, None] - F[None], axis=2)).min(1))
        return o
    B = []; Hk = []
    for R in halka:
        bas = sum(map(len, B))
        for a, b in zip(R, np.roll(R, -1, 0)):
            ha, hb = hs(np.array([a, b])); ters = hb < ha
            if ters: a, b = b, a   # sık uçtan başla: çatlağın iki yanağında noktalar karşılıklı düşer
            L = np.linalg.norm(b - a); t = [0.]
            while True:
                s = t[-1] + float(hs((a + (b - a) * t[-1] / L)[None])[0]) * 1.03
                if s >= L * .999: break
                t.append(s)
            if len(t) > 2 and L - t[-1] < .5 * (t[-1] - t[-2]): t.pop()
            Q = a + (b - a) * (np.array(t + [L]) / L)[:, None]; B.append(Q[::-1][:-1] if ters else Q[:-1])
        n = sum(map(len, B)) - bas; Hk += [(bas + q, bas + (q + 1) % n) for q in range(n)]
    Hk = np.array(Hk); B = np.vstack(B); hB = hs(B); rng = np.random.default_rng(3); T = []   # iç noktalar: kademeli altıgen ızgaralar
    h = hmax
    while h > Fh.min() * .7:
        nx, ny = int((x1 - x0) / h) + 3, int((y1 - y0) / (h * .866)) + 3
        if nx * ny > 4e6:   # çok ince kademe: yalnız özelliklerin çevresi
            Q = []
            for c in F[(Fh < h * 1.6)]: r = 7 * h; m = np.arange(-8, 9); X, Y = np.meshgrid(m, m); ox, oy = np.round(c[0] / h), np.round(c[1] / (h * .866)); j = Y + oy; Q.append(np.c_[((X + ox + .5 * (j % 2)) * h).ravel(), (j * h * .866).ravel()])
            Q = np.unique(np.round(np.vstack(Q), 9), axis=0) if Q else np.zeros((0, 2))
        else: X, Y = np.meshgrid(np.arange(nx) + round(x0 / h) - 1, np.arange(ny) + round(y0 / (h * .866)) - 1); Q = np.c_[((X + .5 * (Y % 2)) * h).ravel(), (Y * h * .866).ravel()]
        Q = Q[contains_xy(g, Q[:, 0], Q[:, 1])]; q = hs(Q); T.append(Q[(q <= h * 1.0001) & (q > h / 1.3)] if h < hmax else Q[q > h / 1.3]); h /= 1.3
    I = np.vstack(T); hI = hs(I); d, j = cKDTree(B).query(I); I = I[d > .62 * np.minimum(hI, hB[j])]; Mo = (B[Hk[:, 0]] + B[Hk[:, 1]]) / 2; Yc = np.linalg.norm(B[Hk[:, 0]] - B[Hk[:, 1]], axis=1) / 2; mt = cKDTree(Mo)
    def uzakta(Q):   # iç nokta hiçbir kenar parçasının çember bölgesine giremez; böylece her kenar ağda kalır (çatlak yanakları birbirine dikilmez)
        d, j = mt.query(Q, k=min(6, len(Mo))); return (d > 1.1 * Yc[j]).all(1)
    I = I[uzakta(I)]; hI = hs(I)
    al = np.ones(len(I), bool); t = cKDTree(I); sira = np.argsort(hI, kind='stable')
    for i in sira:
        if al[i]:
            for k in t.query_ball_point(I[i], .72 * hI[i]):
                if k != i: al[k] = False
    P = np.vstack([B, I[al]]); nb = len(B); gb = g.buffer(boy * 1e-7)
    for tur in range(6):
        D = Delaunay(P).simplices; c = P[D].mean(1); D = D[contains_xy(g, c[:, 0], c[:, 1])]
        if tur == 5: break
        E = np.vstack([D[:, [0, 1]], D[:, [1, 2]], D[:, [2, 0]]]); E = np.unique(np.sort(E, 1), axis=0); S = np.zeros_like(P); n = np.zeros(len(P))
        for a, b in ((0, 1), (1, 0)): np.add.at(S, E[:, a], P[E[:, b]]); np.add.at(n, E[:, a], 1)
        Y = np.where(n[:, None] > 0, S / np.maximum(n, 1)[:, None], P); Y[:nb] = P[:nb]; ok = contains_xy(g, Y[:, 0], Y[:, 1]); ok[:nb] = False; ok[nb:] &= uzakta(Y[nb:]); P = np.where(ok[:, None], .3 * P + .7 * Y, P)
    E = np.vstack([D[:, [0, 1]], D[:, [1, 2]], D[:, [2, 0]]]); E = np.sort(E, 1); var = set(map(tuple, E.tolist())); eks = [tuple(sorted(e)) for e in Hk.tolist() if tuple(sorted(e)) not in var]
    if eks: raise ValueError(f'Ağ kenarlara oturmadı ({len(eks)} kenar): ayrıntılar birbirine çok yakın')
    a = P[D]; A = .5 * ((a[:, 1, 0] - a[:, 0, 0]) * (a[:, 2, 1] - a[:, 0, 1]) - (a[:, 2, 0] - a[:, 0, 0]) * (a[:, 1, 1] - a[:, 0, 1])); lm = max(1e-30, 1); ok = np.abs(A) > 1e-4 * (np.linalg.norm(a[:, 1] - a[:, 0], axis=1) ** 2); D = D[ok]; A = A[ok]; D[A < 0] = D[A < 0][:, ::-1]
    if abs(np.abs(A).sum() / g.area - 1) > .01: raise ValueError('Ağ parçayı tam doldurmadı: çok ince ya da üst üste binen ayrıntı var')
    u, inv = np.unique(D, return_inverse=True); return P[u], inv.reshape(D.shape)

def coz(H, ince=1.):
    g = bolge(H); P, D = ag(g, ince); n0 = len(P); E = np.sort(np.vstack([D[:, [0, 1]], D[:, [1, 2]], D[:, [2, 0]]]), 1); U, inv, say = np.unique(E, axis=0, return_inverse=True, return_counts=True); inv = inv.reshape(-1); m = len(D)
    T = np.c_[D, n0 + inv[:m], n0 + inv[m:2 * m], n0 + inv[2 * m:]]; X = np.vstack([P, P[U].mean(1)]); N = len(X); nu = .3; C = np.array([[1, nu, 0], [nu, 1, 0], [0, 0, (1 - nu) / 2]]) / (1 - nu * nu)
    kb = np.where(say == 1)[0]; kom = {}   # eğri kenarlarda ara düğüm yay üstüne taşınır (çokgen köşeleri yapay gerilme yığmaz)
    for e in kb:
        for a, c in ((U[e][0], U[e][1]), (U[e][1], U[e][0])): kom.setdefault(int(a), []).append(int(c))
    def don(o, a, c): t0, t1 = P[a] - P[o], P[c] - P[a]; t0 = t0 / np.linalg.norm(t0); t1 = t1 / np.linalg.norm(t1); return math.atan2(t0[0] * t1[1] - t0[1] * t1[0], float(t0 @ t1))
    for e in kb:
        a, c = map(int, U[e]); A0 = [q for q in kom[a] if q != c]; C0 = [q for q in kom[c] if q != a]
        if len(A0) == 1 and len(C0) == 1:
            ta, tc = don(A0[0], a, c), don(a, c, C0[0]); th = min(abs(ta), abs(tc))
            if ta * tc > 0 and .01 < th and max(abs(ta), abs(tc)) < .4: d = P[c] - P[a]; X[n0 + e] += np.array([d[1], -d[0]]) * math.copysign(th / 8, ta)
    p = P[D]; J = (p[:, 1, 0] - p[:, 0, 0]) * (p[:, 2, 1] - p[:, 0, 1]) - (p[:, 2, 0] - p[:, 0, 0]) * (p[:, 1, 1] - p[:, 0, 1])
    XE = X[T]
    def BM(l):   # → şekil değiştirme matrisi ve yerel |J|
        dN = np.array([[4 * l[0] - 1, 0, 1 - 4 * l[2], 4 * l[1], -4 * l[1], 4 * (l[2] - l[0])], [0, 4 * l[1] - 1, 1 - 4 * l[2], 4 * l[0], 4 * (l[2] - l[1]), -4 * l[0]]]); Jm = np.einsum('ab,ebc->eac', dN, XE); dt = Jm[:, 0, 0] * Jm[:, 1, 1] - Jm[:, 0, 1] * Jm[:, 1, 0]
        iv = np.stack([np.stack([Jm[:, 1, 1], -Jm[:, 0, 1]], 1), np.stack([-Jm[:, 1, 0], Jm[:, 0, 0]], 1)], 1) / dt[:, None, None]; g2 = iv @ dN; B = np.zeros((m, 3, 12)); B[:, 0, 0::2] = g2[:, 0]; B[:, 1, 1::2] = g2[:, 1]; B[:, 2, 0::2] = g2[:, 1]; B[:, 2, 1::2] = g2[:, 0]; return B, dt
    G = [(2 / 3, 1 / 6, 1 / 6), (1 / 6, 2 / 3, 1 / 6), (1 / 6, 1 / 6, 2 / 3)]; K = sum(np.einsum('eia,ij,ejb,e->eab', B, C, B, dt / 6, optimize=True) for B, dt in map(BM, G))
    dof = np.stack([2 * T, 2 * T + 1], 2).reshape(m, 12); K = sp.csc_matrix((K.ravel(), (np.repeat(dof, 12, 1).ravel(), np.tile(dof, (1, 12)).ravel())), shape=(2 * N, 2 * N))
    x0, y0, x1, y1 = g.bounds; eps = (x1 - x0) * 1e-6; tur = H.get('yuk', 'cekme'); F = np.zeros(2 * N); kn = np.where(say == 1)[0]; sag = kn[(np.abs(P[U[kn]][:, :, 0] - x1) < eps).all(1)]
    if len(sag) == 0: raise ValueError('Yük uygulanacak düz sağ kenar yok (en sağdaki kenar dik olmalı)')
    ys = P[U[sag]][:, :, 1]; ya, yb = ys.min(), ys.max(); yc, hh = (ya + yb) / 2, (yb - ya) / 2; sol = np.where(np.abs(X[:, 0] - x0) < eps)[0]
    if len(sol) < 3: raise ValueError('Tutulacak düz sol kenar yok (en soldaki kenar dik olmalı)')
    for e in sag:
        i, j = U[e]; k = n0 + e; L = np.linalg.norm(P[i] - P[j])
        for w, s in ((5 / 18, -.7745966692), (8 / 18, 0.), (5 / 18, .7745966692)):
            sh = (s * (s - 1) / 2, s * (s + 1) / 2, 1 - s * s); y = P[i, 1] * (1 - s) / 2 + P[j, 1] * (1 + s) / 2
            tx, ty = {'cekme': (1, 0), 'basma': (-1, 0), 'egilme': ((y - yc) / hh, 0), 'kesme': (0, -1)}[tur]
            for q, f in zip((i, j, k), sh): F[2 * q] += w * L * f * tx; F[2 * q + 1] += w * L * f * ty
    sab = set((2 * sol).tolist())
    if tur == 'kesme': sab |= set((2 * sol + 1).tolist())
    else: sab.add(2 * int(sol[np.argmin(np.abs(X[sol, 1] - X[sol, 1].mean()))]) + 1)
    ser = np.setdiff1d(np.arange(2 * N), list(sab)); u = np.zeros(2 * N); u[ser] = splu(K[ser][:, ser]).solve(F[ser])
    S = np.zeros((N, 3)); W = np.zeros(N); ue = u[dof]; kose = [(1, 0, 0), (0, 1, 0), (0, 0, 1), (.5, .5, 0), (0, .5, .5), (.5, 0, .5)]
    SG = np.stack([np.einsum('ij,ejb,eb->ei', C, BM(l)[0], ue) for l in G], 1); AG = np.linalg.inv(np.array(G))   # Gauss noktalarındaki (en doğru) gerilme düğümlere doğrusal taşınır
    for q, l in enumerate(kose): s = np.einsum('g,egi->ei', np.array(l) @ AG, SG); np.add.at(S, T[:, q], s * J[:, None]); np.add.at(W, T[:, q], J)
    S /= W[:, None]; nom = 1.
    if tur == 'kesme': hs = X[sol, 1].max() - X[sol, 1].min(); nom = 6 * 2 * hh * (x1 - x0) / hs ** 2
    S /= nom; ort = (S[:, 0] + S[:, 1]) / 2; R = np.hypot((S[:, 0] - S[:, 1]) / 2, S[:, 2]); asal = np.maximum(np.abs(ort + R), np.abs(ort - R)); vm = np.sqrt(np.maximum(0, S[:, 0] ** 2 - S[:, 0] * S[:, 1] + S[:, 1] ** 2 + 3 * S[:, 2] ** 2))
    ic = np.ones(N, bool); uz = .06 * (x1 - x0); ic &= (X[:, 0] > x0 + uz * (tur != 'egilme') * (tur != 'cekme') * (tur != 'basma')) & (X[:, 0] < x1 - uz)
    if H.get('bolge'): cx, cy, r = H['bolge'][:3]; ic &= np.hypot(X[:, 0] - cx, X[:, 1] - cy) <= r
    orta = np.zeros(N, bool); orta[n0:] = True   # kiriş köşelerindeki yapay sıçrama sayılmaz: tepe, kenar ortası düğümlerden okunur
    ic &= orta; tepe = int(np.argmax(np.where(ic, asal, 0))); TT = np.vstack([T[:, [0, 3, 5]], T[:, [3, 1, 4]], T[:, [5, 4, 2]], T[:, [3, 4, 5]]])
    r = {'dugum': N, 'kat': float(asal[tepe]), 'tepe': X[tepe].round(3).tolist(), 'p': X.round(3).tolist(), 'u': TT.tolist(), 's': vm.round(3).tolist(), 'kutu': [x0, y0, x1, y1], 'yuk': tur}
    if tur in ('cekme', 'basma') and H.get('akis', True): r['akis'] = akis(P, D, X, T, S, g, (x0, y0, x1, y1), int(H.get('cizgi', 15)), 1 if tur == 'cekme' else -1)
    return r

def akis(P, D, X, T, S, g, k, n, yon):   # yük akış çizgileri: (σxx, σxy) alanı kaynaksızdır; çizgi aralığı daraldıkça gerilme artar
    from matplotlib.tri import Triangulation
    x0, y0, x1, y1 = k; tr = Triangulation(P[:, 0], P[:, 1], D).get_trifinder(); vm = np.sqrt(np.maximum(0, S[:, 0] ** 2 - S[:, 0] * S[:, 1] + S[:, 1] ** 2 + 3 * S[:, 2] ** 2)); V = np.c_[S[:, 0], S[:, 2], vm] * [yon, yon, 1]
    def al(q):
        e = int(tr(q[0], q[1]))
        if e < 0: return None
        a, b, c = P[D[e]]; d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); l1 = ((q[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (q[1] - a[1])) / d; l2 = ((b[0] - a[0]) * (q[1] - a[1]) - (q[0] - a[0]) * (b[1] - a[1])) / d; l0 = 1 - l1 - l2
        return np.array([l0 * (2 * l0 - 1), l1 * (2 * l1 - 1), l2 * (2 * l2 - 1), 4 * l0 * l1, 4 * l1 * l2, 4 * l2 * l0]) @ V[T[e]]
    # sol kenarda eşit yük aralıkları
    ky = np.linspace(y0, y1, 400)[1:-1]; f = np.array([(lambda v: max(0, v[0]) if v is not None else 0)(al((x0 + (x1 - x0) * 1e-4, y))) for y in ky]); cum = np.cumsum(f); cum /= cum[-1]; out = []
    for q in range(n):
        y = float(np.interp((q + .5) / n, cum, ky)); p = np.array([x0 + (x1 - x0) * 1e-4, y]); L = [[*p, 1.]]; ds0 = (x1 - x0) / 260
        for _ in range(3000):
            v = al(p)
            if v is None: break
            h = math.hypot(v[0], v[1])
            if h < 1e-4: break
            ds = min(ds0, ds0 * 2.2 / max(1, v[2])); m = al(p + v[:2] / h * ds / 2)
            if m is None: break
            p = p + m[:2] / max(1e-9, math.hypot(m[0], m[1])) * ds; L.append([*p, v[2]])
            if p[0] >= x1 - ds: break
        if L[-1][0] > x1 - 3 * ds0: out.append([[round(a, 3), round(b, 3), round(float(s), 3)] for a, b, s in L])
    return out

if __name__ == '__main__':
    if sys.argv[1] == 'sina':   # bilinen değerlerle sınama: sonlu genişlikte ortası delik levha (Kt brüt ≈ Howland), köşe yuvarlatmalı kademeli levha (Peterson)
        k = coz({'dis': [[0, 0], [300, 0], [300, 100], [0, 100]], 'delikler': [[150, 50, 10]]}); print('delik d/W=0,2  hesap', round(k['kat'], 3), ' Howland/Heywood 3,14', k['dugum'])
        k = coz({'dis': [[0, 0], [150, 0], [150, 12.5, 5], [300, 12.5], [300, 62.5], [150, 62.5, 5], [150, 75], [0, 75]]}); print('kademe D/d=1,5 r/d=0,1  hesap', round(k['kat'], 3), ' Peterson 2,24', k['dugum'])
        import time; t = time.time(); k = coz({'dis': [[0, 0], [160, 0], [160, 80], [0, 80]], 'catlaklar': [{'yol': [[80, 81], [80, 55]], 'uc': .1}]}); print('kenar çatlağı a=25 W=80 uç r=0,1: ', round(k['kat'], 2), 'kuram 2·F·√(a/r) =', round(2 * 1.70 * (25.1 / .1) ** .5, 1), k['dugum'], round(time.time() - t, 1), 'sn', len(k['akis']))
    else: G = json.load(open(sys.argv[1])); json.dump({i: coz(h) for i, h in G.items()}, open(sys.argv[2], 'w'))
