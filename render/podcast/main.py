# Podcast videosu işçisi: podcast sesi + konuşma/kelime zamanları → stüdyo kartlı MP4 (16:9 ve/veya 9:16) + kapak.
# Konuşan sunucu öne çıkar (renkli çerçeve + ses dalgası), altyazı kelime kelime akar, konuya göre ara görseller değişir.
# GitHub Actions'ta (podcast.yml) gen_tasks görevini alır. Yerelde:  python3 main.py manifest.json CIKTI_KLASORU
import os, sys, json, math, shutil, subprocess, tempfile, urllib.request, time
from multiprocessing import get_context
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, '..', 'shorts', 'fonts')
FPS = 25

def _ffmpeg():
    p = shutil.which('ffmpeg')
    if p: return p
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()
FFMPEG = _ffmpeg()

def font(size, bold=True):
    f = os.path.join(FONTS, 'Poppins-Bold.ttf' if bold else 'Poppins-Medium.ttf')
    try: return ImageFont.truetype(f, size)
    except Exception: return ImageFont.load_default()

def tr_upper(s): return (s or '').replace('i', 'İ').replace('ı', 'I').upper()

def hexrgb(h, a=None):
    h = h.lstrip('#'); c = tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    return c + ((a,) if a is not None else ())

LAYOUT = {
    'yatay': dict(W=1920, H=1080, head=(60, 34), title_size=40, title_w=1180, title_lines=1,
                  panel=(60, 140, 1180, 664), cards=[(1290, 140, 570, 320), (1290, 484, 570, 320)], avatar=150,
                  cap=(60, 838, 1800, 190), cap_size=46, cap_lines=2, prog=(60, 1052, 1800, 6)),
    'dikey': dict(W=1080, H=1920, head=(50, 60), title_size=48, title_w=980, title_lines=2,
                  panel=(40, 250, 1000, 562), cards=[(40, 852, 485, 360), (555, 852, 485, 360)], avatar=160,
                  cap=(50, 1270, 980, 540), cap_size=62, cap_lines=4, prog=(50, 1840, 980, 8)),
}
BG1, BG2 = (20, 17, 15), (34, 28, 23)
INK, MUTE, DIM = (242, 235, 226), (168, 156, 143), (110, 100, 90)

def rounded_mask(w, h, r):
    m = Image.new('L', (w, h), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255); return m

def wrap(draw, text, f, maxw, maxlines):
    words = text.split(); lines = []; cur = ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=f) <= maxw or not cur: cur = t
        else: lines.append(cur); cur = w
    if cur: lines.append(cur)
    if len(lines) > maxlines:
        lines = lines[:maxlines]; l = lines[-1]
        while l and draw.textlength(l + '…', font=f) > maxw: l = l[:-1]
        lines[-1] = l.rstrip() + '…'
    return lines

def cover_fit(img, w, h):
    iw, ih = img.size; s = max(w / iw, h / ih)
    img = img.resize((max(w, int(iw * s + 0.5)), max(h, int(ih * s + 0.5))), Image.LANCZOS)
    x = (img.size[0] - w) // 2; y = (img.size[1] - h) // 2
    return img.crop((x, y, x + w, y + h))

class Scene:
    """Bir formatın tüm sabit katmanları ve kare çizimi."""
    def __init__(self, m, fmt, assets):
        L = self.L = LAYOUT[fmt]; self.m = m; self.fmt = fmt
        W, H = L['W'], L['H']
        self.hosts = m['hosts']; self.colors = [hexrgb(h.get('color') or ('#e0a458' if i == 0 else '#7fa8d6')) for i, h in enumerate(self.hosts)]
        self.lines = m['timeline']; self.sec = float(m['sec'])
        self.segs = sorted(m.get('segments') or [{'t0': 0, 'title': m.get('title', '')}], key=lambda s: s['t0'])
        # arka plan
        g = np.linspace(0, 1, H)[:, None, None]
        bg = (np.array(BG1) * (1 - g) + np.array(BG2) * g).astype(np.uint8).repeat(W, axis=1)
        base = Image.fromarray(bg, 'RGB')
        glow = Image.new('L', (W, H), 0); ImageDraw.Draw(glow).ellipse((int(W * .45), -int(H * .35), int(W * 1.3), int(H * .45)), fill=70)
        base.paste(Image.new('RGB', (W, H), (90, 62, 30)), (0, 0), glow.filter(ImageFilter.GaussianBlur(160)))
        d = ImageDraw.Draw(base)
        hx, hy = L['head']
        show = tr_upper(m.get('show') or 'PODCAST') + ('  ·  BÖLÜM ' + str(m['episode']) if m.get('episode') else '')
        d.text((hx, hy), show, font=font(26 if fmt == 'yatay' else 30), fill=hexrgb('#e0a458'))
        tf = font(L['title_size']); ty = hy + (40 if fmt == 'yatay' else 48)
        for i, ln in enumerate(wrap(d, m.get('title', ''), tf, L['title_w'], L['title_lines'])):
            d.text((hx, ty + i * int(L['title_size'] * 1.2)), ln, font=tf, fill=INK)
        self.base = base
        # panel görselleri (segment başına hazır)
        px, py, pw, ph = L['panel']; self.pmask = rounded_mask(pw, ph, 26)
        self.panels = []
        for k, sg in enumerate(self.segs):
            im = assets.get('seg%d' % k)
            if im is not None: pim = cover_fit(im, pw, ph)
            else:
                c = self.colors[k % 2]; arr = np.zeros((ph, pw, 3), np.uint8)
                gg = np.linspace(0, 1, pw)[None, :, None]; arr[:] = (np.array(BG2) * (1 - gg) + np.array(c) * 0.35 * gg).astype(np.uint8)
                pim = Image.fromarray(arr, 'RGB')
            pd = ImageDraw.Draw(pim, 'RGBA')
            title = sg.get('title') or ''
            if title:
                if im is not None:
                    sh = Image.new('L', (pw, ph), 0); sd = ImageDraw.Draw(sh)
                    for yy in range(ph // 2, ph): sd.line((0, yy, pw, yy), fill=int(200 * (yy - ph // 2) / (ph // 2)))
                    pim.paste(Image.new('RGB', (pw, ph), (0, 0, 0)), (0, 0), sh)
                    f = font(38 if fmt == 'yatay' else 40); lines = wrap(pd, title, f, pw - 80, 2)
                    for i, ln in enumerate(lines): pd.text((40, ph - 40 - (len(lines) - i) * 50), ln, font=f, fill=INK)
                    pd.rectangle((40, ph - 40 - len(lines) * 50 - 18, 120, ph - 40 - len(lines) * 50 - 12), fill=hexrgb('#e0a458'))
                else:
                    f = font(64 if fmt == 'yatay' else 58); lines = wrap(pd, title, f, pw - 120, 3)
                    th = len(lines) * int(f.size * 1.25)
                    for i, ln in enumerate(lines):
                        tw = pd.textlength(ln, font=f); pd.text(((pw - tw) / 2, (ph - th) / 2 + i * int(f.size * 1.25)), ln, font=f, fill=INK)
            self.panels.append(pim)
        # sunucu kartları: pasif ve aktif hâller
        self.cards = []
        for i, (cx, cy, cw, ch) in enumerate(L['cards']):
            states = []
            for active in (False, True):
                card = Image.new('RGBA', (cw, ch), (0, 0, 0, 0)); cd = ImageDraw.Draw(card)
                col = self.colors[i]
                if active:
                    gl = Image.new('RGBA', (cw, ch), (0, 0, 0, 0)); ImageDraw.Draw(gl).rounded_rectangle((6, 6, cw - 7, ch - 7), 26, outline=col + (200,), width=10)
                    card.alpha_composite(gl.filter(ImageFilter.GaussianBlur(8)))
                cd.rounded_rectangle((8, 8, cw - 9, ch - 9), 24, fill=(36, 30, 26, 255) if active else (30, 26, 23, 255), outline=col + (255,) if active else (74, 64, 56, 255), width=4 if active else 2)
                A = L['avatar']; ax = (cw - A) // 2; ay = 30
                av = assets.get('host%d' % i)
                if av is not None:
                    a = cover_fit(av, A, A).convert('RGBA'); mk = Image.new('L', (A, A), 0); ImageDraw.Draw(mk).ellipse((0, 0, A - 1, A - 1), fill=255)
                    card.paste(a, (ax, ay), mk)
                else:
                    cd.ellipse((ax, ay, ax + A, ay + A), fill=col + (255,))
                    f = font(int(A * 0.5)); ini = (self.hosts[i].get('name') or '?')[:1].upper(); tw = cd.textlength(ini, font=f)
                    cd.text((ax + (A - tw) / 2, ay + A * 0.18), ini, font=f, fill=(26, 19, 11))
                cd.ellipse((ax - 4, ay - 4, ax + A + 4, ay + A + 4), outline=col + (255,) if active else (74, 64, 56, 255), width=5 if active else 3)
                nf = font(40 if self.fmt == 'yatay' else 42); nm = self.hosts[i].get('name') or ''
                tw = cd.textlength(nm, font=nf); cd.text(((cw - tw) / 2, ay + A + 14), nm, font=nf, fill=INK if active else MUTE)
                if not active:
                    dim = Image.new('RGBA', (cw, ch), (20, 17, 15, 70)); card.alpha_composite(dim)
                states.append(card)
            self.cards.append(states)
        self.bars_y = [int((cy + 30 + L['avatar'] + 14 + 56 + cy + ch - 12) / 2) for (cx, cy, cw, ch) in L['cards']]
        self.cap_font = font(L['cap_size']); self.name_font = font(int(L['cap_size'] * 0.55))
        self.cap_cache = {}
        self._dd = ImageDraw.Draw(Image.new('RGB', (10, 10)))
        self.pages = [self.paginate(ln) for ln in self.lines]

    def paginate(self, ln):
        # satırın kelimelerini altyazı sayfalarına böler (her sayfa cap_lines satıra sığar)
        cx, cy, cw, chh = self.L['cap']; f = self.cap_font; maxl = self.L['cap_lines']
        pages = []; cur = []; rows = 1; width = 0; sp = self._dd.textlength(' ', font=f)
        for k, w in enumerate(ln['w']):
            wl = self._dd.textlength(w[0], font=f)
            if cur and width + sp + wl > cw:
                rows += 1; width = 0
                if rows > maxl: pages.append(cur); cur = []; rows = 1
            cur.append(k); width = (width + sp + wl) if width else wl
        if cur: pages.append(cur)
        return pages

    def caption(self, li, wi):
        key = (li, wi)
        if key in self.cap_cache: return self.cap_cache[key]
        if len(self.cap_cache) > 40: self.cap_cache.clear()
        ln = self.lines[li]; cx, cy, cw, chh = self.L['cap']; f = self.cap_font
        page = next((p for p in self.pages[li] if wi in p), self.pages[li][0] if self.pages[li] else [])
        img = Image.new('RGBA', (cw, chh), (0, 0, 0, 0)); d = ImageDraw.Draw(img)
        col = self.colors[ln['h']]
        nm = tr_upper(self.hosts[ln['h']].get('name') or '')
        d.text((0, 0), nm, font=self.name_font, fill=col)
        rows = []; cur = []; width = 0; sp = d.textlength(' ', font=f)
        for k in page:
            wl = d.textlength(ln['w'][k][0], font=f)
            if cur and width + sp + wl > cw: rows.append(cur); cur = []; width = 0
            cur.append((k, wl)); width = (width + sp + wl) if width else wl
        if cur: rows.append(cur)
        lh = int(f.size * 1.28); y0 = int(self.name_font.size * 1.5)
        for r, row in enumerate(rows):
            x = 0
            if self.fmt == 'dikey':
                tw = sum(w for _, w in row) + sp * (len(row) - 1); x = (cw - tw) / 2
            for k, wl in row:
                fill = col if k == wi else (INK if k < wi else (120, 110, 100))
                d.text((x + 2, y0 + r * lh + 3), ln['w'][k][0], font=f, fill=(0, 0, 0, 140))
                d.text((x, y0 + r * lh), ln['w'][k][0], font=f, fill=fill)
                x += wl + sp
        self.cap_cache[key] = img; return img

    def frame(self, t, env):
        L = self.L; img = self.base.copy()
        # panel: segment ve geçiş (0,6 sn çapraz geçiş)
        k = 0
        for i, s in enumerate(self.segs):
            if t >= s['t0']: k = i
        px, py, pw, ph = L['panel']
        pim = self.panels[k]
        dt = t - self.segs[k]['t0']
        if k > 0 and dt < 0.6: pim = Image.blend(self.panels[k - 1], pim, max(0.0, dt / 0.6))
        img.paste(pim, (px, py), self.pmask)
        # etkin konuşmacı(lar)
        act = [False, False]; li = None
        for j, ln in enumerate(self.lines):
            if ln['t0'] - 0.05 <= t <= ln['t1'] + 0.12:
                act[ln['h']] = True
                if li is None or self.lines[j]['t0'] > self.lines[li]['t0']: li = j
        if li is None:   # konuşma arası: son konuşmanın altyazısı kısa süre kalır
            prev = [j for j, ln in enumerate(self.lines) if ln['t1'] < t]
            if prev and t - self.lines[prev[-1]]['t1'] < 0.8: li = prev[-1]
        for i, (cx, cy, cw, ch) in enumerate(L['cards']):
            img.paste(self.cards[i][1 if act[i] else 0], (cx, cy), self.cards[i][1 if act[i] else 0])
        d = ImageDraw.Draw(img)
        # ses dalgası çubukları (yalnızca konuşan kartta)
        for i, (cx, cy, cw, ch) in enumerate(L['cards']):
            n = 17; bw = 10; gap = 8; tot = n * bw + (n - 1) * gap; x0 = cx + (cw - tot) // 2; yb = self.bars_y[i]
            for b in range(n):
                if act[i]:
                    fi = int(t * FPS) - abs(b - n // 2)
                    v = env[max(0, min(len(env) - 1, fi))]
                    hgt = 6 + int(46 * v * (1 - 0.5 * abs(b - n // 2) / (n // 2)))
                    col = self.colors[i]
                else:
                    hgt = 5; col = (74, 64, 56)
                d.rounded_rectangle((x0 + b * (bw + gap), yb - hgt // 2, x0 + b * (bw + gap) + bw, yb + hgt // 2), 4, fill=col)
        # altyazı
        if li is not None:
            ln = self.lines[li]; wi = 0
            for k2, w in enumerate(ln['w']):
                if t >= w[1] - 0.03: wi = k2
            cap = self.caption(li, wi); cx, cy, cw, chh = L['cap']; img.paste(cap, (cx, cy), cap)
        # ilerleme çubuğu
        gx, gy, gw, gh = L['prog']
        d.rounded_rectangle((gx, gy, gx + gw, gy + gh), gh // 2, fill=(58, 50, 43))
        d.rounded_rectangle((gx, gy, gx + max(gh, int(gw * min(1, t / max(1e-3, self.sec)))), gy + gh), gh // 2, fill=hexrgb('#e0a458'))
        return img

# ---------------- işçi ----------------
SC = None; ENV = None
def _init(m, fmt, assets_dir, env):
    global SC, ENV
    assets = {}
    for f in os.listdir(assets_dir):
        try: assets[f.rsplit('.', 1)[0]] = Image.open(os.path.join(assets_dir, f)).convert('RGB')
        except Exception: pass
    SC = Scene(m, fmt, assets); ENV = env

def _chunk(args):
    a, b, out = args
    W, H = SC.L['W'], SC.L['H']
    p = subprocess.Popen([FFMPEG, '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', 'pipe:0',
                          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', out], stdin=subprocess.PIPE)
    for fi in range(a, b): p.stdin.write(SC.frame(fi / FPS, ENV).tobytes())
    p.stdin.close(); p.wait()
    if p.returncode != 0: raise RuntimeError('ffmpeg parça hatası')
    return b - a

def envelope(audio, n):
    r = subprocess.run([FFMPEG, '-v', 'error', '-i', audio, '-f', 's16le', '-ac', '1', '-ar', '16000', 'pipe:1'], capture_output=True, check=True)
    x = np.frombuffer(r.stdout, np.int16).astype(np.float32) / 32768; hop = 16000 // FPS
    m = len(x) // hop; e = np.sqrt((x[:m * hop].reshape(m, hop) ** 2).mean(1)) if m else np.zeros(1)
    e = e / max(1e-4, np.percentile(e, 97)); e = np.clip(e, 0, 1) ** 0.7
    out = np.zeros(n, np.float32); out[:min(n, len(e))] = e[:n]
    return out

def render(m, work, fmt, progress=None):
    audio = os.path.join(work, 'ses.mp3'); assets_dir = os.path.join(work, 'assets')
    total = int(math.ceil(float(m['sec']) * FPS)) + FPS // 2
    env = envelope(audio, total)
    CH = FPS * 12; jobs = []; outdir = os.path.join(work, 'parca-' + fmt); os.makedirs(outdir, exist_ok=True)
    for a in range(0, total, CH): jobs.append((a, min(total, a + CH), os.path.join(outdir, f'{a:07d}.mp4')))
    done = 0; nproc = max(1, min(os.cpu_count() or 2, 4))
    with get_context('fork').Pool(nproc, initializer=_init, initargs=(m, fmt, assets_dir, env)) as pool:
        for n in pool.imap(_chunk, jobs):
            done += n
            if progress: progress(done, total)
    lst = os.path.join(outdir, 'liste.txt')
    with open(lst, 'w') as f:
        for _, _, o in jobs: f.write(f"file '{o}'\n")
    final = os.path.join(work, f'podcast-{fmt}.mp4')
    subprocess.run([FFMPEG, '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', final], check=True)
    # kapak: ilk konuşmanın ortası + büyük başlık
    _init(m, fmt, assets_dir, env)
    t = 0.0
    if m['timeline']: t = (m['timeline'][0]['t0'] + m['timeline'][0]['t1']) / 2
    cov = SC.frame(t, env).convert('RGB'); cover = os.path.join(work, f'kapak-{fmt}.jpg'); cov.save(cover, quality=90)
    return final, cover

def http(url, data=None, method=None, headers=None):
    req = urllib.request.Request(url, data=data, method=method or ('POST' if data is not None else 'GET'), headers=headers or {})
    for k in range(4):
        try:
            with urllib.request.urlopen(req, timeout=300) as r: return r.status, r.read()
        except Exception:
            if k == 3: raise
            time.sleep(3 * (k + 1))

def fetch_assets(m, work):
    ad = os.path.join(work, 'assets'); os.makedirs(ad, exist_ok=True)
    _, b = http(m['audio_url']); open(os.path.join(work, 'ses.mp3'), 'wb').write(b)
    for k, s in enumerate(m.get('segments') or []):
        if s.get('img_url'):
            try: _, b = http(s['img_url']); open(os.path.join(ad, f'seg{k}.jpg'), 'wb').write(b)
            except Exception as e: print('Görsel indirilemedi', k, e)
    for i, h in enumerate(m.get('hosts') or []):
        if h.get('photo_url'):
            try: _, b = http(h['photo_url']); open(os.path.join(ad, f'host{i}.jpg'), 'wb').write(b)
            except Exception as e: print('Sunucu görseli indirilemedi', i, e)

def task_main():
    base = os.environ['API_BASE'].rstrip('/'); tid = os.environ['TASK_ID']; tok = os.environ['TASK_TOKEN']
    api = lambda p: f'{base}/api/task/{tid}{p}?token={tok}'
    def post(p, obj): http(api(p), json.dumps(obj).encode(), headers={'Content-Type': 'application/json'})
    try:
        _, body = http(api('')); m = json.loads(body)['items'][0]
        work = tempfile.mkdtemp(prefix='podcast-'); fetch_assets(m, work)
        fmts = m.get('formats') or ['yatay']; res = {}
        for n, fmt in enumerate(fmts):
            def prog(d, t, n=n):
                try: post('/progress', {'done': n * t + d, 'total': t * len(fmts)})
                except Exception: pass
            final, cover = render(m, work, fmt, prog)
            u = m['uploads'][fmt]
            def up(path, target, ctype):
                with open(path, 'rb') as f: http(target['url'], f.read(), 'PUT', {'Content-Type': ctype})
                return target['path']
            res[fmt] = {'video': up(final, u['video'], 'video/mp4'), 'cover': up(cover, u['cover'], 'image/jpeg'), 'mb': round(os.path.getsize(final) / 1048576, 1)}
        post('/result', {'results': [res]})
    except Exception as e:
        import traceback; traceback.print_exc()
        try: post('/result', {'error': f'{type(e).__name__}: {e}'[:800]})
        except Exception: pass
        sys.exit(1)

if __name__ == '__main__':
    if len(sys.argv) >= 3:
        m = json.load(open(sys.argv[1], encoding='utf-8')); work = sys.argv[2]; os.makedirs(work, exist_ok=True)
        if not os.path.exists(os.path.join(work, 'ses.mp3')): fetch_assets(m, work)
        for fmt in (m.get('formats') or ['yatay']):
            t0 = time.time(); print(render(m, work, fmt, None), round(time.time() - t0, 1), 'sn')
    else:
        task_main()
