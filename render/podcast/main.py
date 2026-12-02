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

_FC = {}
def font(size, bold=True):
    k = ('p', size, bold)
    if k in _FC: return _FC[k]
    f = os.path.join(FONTS, 'Poppins-Bold.ttf' if bold else 'Poppins-Medium.ttf')
    try: r = ImageFont.truetype(f, size)
    except Exception: r = ImageFont.load_default()
    _FC[k] = r; return r
def serif(size, bold=True):
    k = ('s', size, bold)
    if k in _FC: return _FC[k]
    try:
        r = ImageFont.truetype(os.path.join(HERE, 'fonts', 'Lora.ttf'), size)
        try: r.set_variation_by_name('Bold' if bold else 'Medium')
        except Exception: pass
    except Exception: r = font(size, bold)
    _FC[k] = r; return r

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

GOLD = (224, 164, 88)
def ease(x): x = max(0.0, min(1.0, x)); return 1 - (1 - x) ** 3
def fmt_num(v, like='', dec=None):
    like = str(like or '')
    if dec is None:
        dec = 0; m = __import__('re').search(r',(\d+)', like)
        if m: dec = len(m.group(1))
    if dec == 0 and '.' not in like and float(v).is_integer() and 1000 <= abs(v) <= 2999 and __import__('re').fullmatch(r'\s*%?\d{4}\s*', like or ''):
        s = str(int(abs(v)))   # yıl: 1462 (1.462 değil)
    else:
        s = f'{abs(v):,.{dec}f}'.replace(',', 'X').replace('.', ',').replace('X', '.')
    if v < 0: s = '-' + s
    if '%' in like: s = '%' + s
    return s

class Graphic:
    """Ara ekran grafiği: maddeler konuşmada söylendikleri anda (t) gelir."""
    def __init__(self, g, pw, ph, colors, ink=None, mute=None, fontfn=None, accent=None, y0=150, base=1180):
        self.g = g; self.pw, self.ph = pw, ph; self.sc = pw / base; self.colors = colors
        self.ink = ink or INK; self.mute = mute or MUTE; self.fontfn = fontfn or font; self.accent = accent or GOLD
        self.x0 = int(60 * self.sc); self.y0 = int(y0 * self.sc); self.w = pw - 2 * self.x0; self.h = ph - self.y0 - int(44 * self.sc)
        self.final = None; self.tend = self._tend()
        self._d = ImageDraw.Draw(Image.new('RGB', (4, 4)))
    def _tend(self):
        g = self.g; ts = []
        if g['type'] == 'compare': ts = [x.get('t', 0) for x in g['left']['items'] + g['right']['items']]
        elif g.get('items'): ts = [x.get('t', 0) for x in g['items']]
        else: ts = [g.get('t', 0)]
        return (max(ts) if ts else 0) + 1.6
    def boxfill(self, a): return (getattr(self, 'box', (30, 26, 23)) + (a,))
    def f(self, size): return self.fontfn(max(12, int(size * self.sc)))
    def draw(self, t):
        if t >= self.tend and self.final is not None: return self.final
        ov = Image.new('RGBA', (self.pw, self.ph), (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
        getattr(self, 'd_' + self.g['type'])(d, ov, t)
        if t >= self.tend: self.final = ov
        return ov
    def wraptext(self, text, f, maxw, maxl=3): return wrap(self._d, text, f, maxw, maxl)
    # --- türler ---
    def d_list(self, d, ov, t):
        items = self.g['items']; n = len(items); rh = min(int(120 * self.sc), self.h // n); f = self.f(46 if n <= 3 else 40); r = int(26 * self.sc)
        y = self.y0 + (self.h - rh * n) // 2
        for k, it in enumerate(items):
            p = ease((t - it['t']) / 0.45); a = int(255 * p)
            if a <= 0: continue
            x = self.x0 + int((1 - p) * 50 * self.sc); cy = y + k * rh + rh // 2; col = self.colors[k % 2]
            d.ellipse((x, cy - r, x + 2 * r, cy + r), fill=col + (a,))
            nf = self.f(30); num = str(k + 1); tw = d.textlength(num, font=nf); d.text((x + r - tw / 2, cy - nf.size * 0.62), num, font=nf, fill=(26, 19, 11, a))
            lines = self.wraptext(it['text'], f, self.w - 3 * r, 2); lh = int(f.size * 1.15)
            for i, ln in enumerate(lines): d.text((x + 2 * r + int(24 * self.sc), cy - lh * len(lines) / 2 + i * lh - f.size * 0.1), ln, font=f, fill=self.ink + (a,))
    def d_steps(self, d, ov, t):
        items = self.g['items']; n = len(items); gap = int(46 * self.sc); bw = (self.w - gap * (n - 1)) // n; bh = min(int(300 * self.sc), self.h - int(40 * self.sc))
        y = self.y0 + (self.h - bh) // 2; f = self.f(40 if n <= 3 else 32 if n == 4 else 28)
        for k, it in enumerate(items):
            p = ease((t - it['t']) / 0.5); a = int(255 * p)
            if a <= 0: continue
            x = self.x0 + k * (bw + gap); col = self.colors[k % 2]; dy = int((1 - p) * 30 * self.sc)
            d.rounded_rectangle((x, y + dy, x + bw, y + bh + dy), int(22 * self.sc), fill=self.boxfill(int(225 * p)), outline=col + (a,), width=max(2, int(4 * self.sc)))
            nf = self.f(28); d.text((x + int(20 * self.sc), y + dy + int(16 * self.sc)), f'{k + 1}', font=nf, fill=col + (a,))
            lines = self.wraptext(it['text'], f, bw - int(36 * self.sc), 4); lh = int(f.size * 1.18); th = lh * len(lines)
            for i, ln in enumerate(lines):
                tw = d.textlength(ln, font=f); d.text((x + (bw - tw) / 2, y + dy + (bh - th) / 2 + i * lh + int(10 * self.sc)), ln, font=f, fill=self.ink + (a,))
            if k < n - 1 and p >= 1:
                ax = x + bw + int(8 * self.sc); ay = y + bh // 2; aw = gap - int(16 * self.sc)
                d.line((ax, ay, ax + aw, ay), fill=self.accent + (230,), width=max(3, int(5 * self.sc)))
                d.polygon([(ax + aw, ay), (ax + aw - int(14 * self.sc), ay - int(10 * self.sc)), (ax + aw - int(14 * self.sc), ay + int(10 * self.sc))], fill=self.accent + (230,))
    def d_stat(self, d, ov, t):
        g = self.g; p = ease((t - g['t']) / 1.2); a = int(255 * min(1, (t - g['t']) / 0.3)) if t >= g['t'] else 0
        if a <= 0: return
        val = fmt_num(g['num'] * p, g['value']) if g.get('num') is not None else g['value']
        bf = self.f(170); uf = self.f(56); lf = self.f(46)
        vw = d.textlength(val, font=bf); uw = d.textlength(' ' + g.get('unit', ''), font=uf) if g.get('unit') else 0
        x = self.x0 + (self.w - vw - uw) / 2; cy = self.y0 + self.h * 0.42
        d.text((x, cy - bf.size * 0.7), val, font=bf, fill=self.accent + (a,))
        if uw: d.text((x + vw, cy - uf.size * 0.05), ' ' + g['unit'], font=uf, fill=self.ink + (a,))
        for i, ln in enumerate(self.wraptext(g.get('label', ''), lf, self.w, 2)):
            tw = d.textlength(ln, font=lf); d.text((self.x0 + (self.w - tw) / 2, cy + bf.size * 0.55 + i * lf.size * 1.2), ln, font=lf, fill=self.mute + (a,))
    def d_bars(self, d, ov, t):
        items = self.g['items']; n = len(items); mx = max(x['value'] for x in items) or 1
        rh = min(int(110 * self.sc), self.h // n); bh = int(rh * 0.56); lw = int(250 * self.sc); f = self.f(36); vf = self.f(34)
        y = self.y0 + (self.h - rh * n) // 2; area = self.w - lw - int(190 * self.sc)
        for k, it in enumerate(items):
            p = ease((t - it['t']) / 0.9); a = int(255 * min(1, max(0, (t - it['t']) / 0.25)))
            if a <= 0: continue
            cy = y + k * rh + rh // 2; col = self.colors[k % 2]
            lb = self.wraptext(it['label'], f, lw - int(20 * self.sc), 1)[0]; d.text((self.x0, cy - f.size * 0.62), lb, font=f, fill=self.ink + (a,))
            bx = self.x0 + lw; L = max(int(8 * self.sc), int(area * it['value'] / mx * p))
            d.rounded_rectangle((bx, cy - bh // 2, bx + L, cy + bh // 2), int(10 * self.sc), fill=col + (a,))
            dv = 0 if float(it['value']).is_integer() else min(2, len(('%g' % it['value']).split('.')[-1]))
            vs = fmt_num(it['value'] * p, '', dv) + (' ' + self.g['unit'] if self.g.get('unit') else '')
            d.text((bx + L + int(16 * self.sc), cy - vf.size * 0.62), vs, font=vf, fill=self.ink + (a,))
    def d_compare(self, d, ov, t):
        g = self.g; gap = int(80 * self.sc); cw = (self.w - gap) // 2; tf = self.f(38); f = self.f(29)
        nmax = max(len(g['left']['items']), len(g['right']['items']), 1); rh0 = int(130 * self.sc); ch = min(self.h, int(110 * self.sc) + nmax * rh0 + int(30 * self.sc)); cy0 = self.y0 + (self.h - ch) // 2
        for side, (k, x) in zip(('left', 'right'), ((0, self.x0), (1, self.x0 + cw + gap))):
            S = g[side]; p = ease((t - S['t']) / 0.5); a = int(255 * p)
            if a <= 0: continue
            col = self.colors[k]
            d.rounded_rectangle((x, cy0, x + cw, cy0 + ch), int(22 * self.sc), fill=self.boxfill(int(220 * p)), outline=col + (a,), width=max(2, int(4 * self.sc)))
            tw = d.textlength(S['title'], font=tf); d.text((x + (cw - tw) / 2, cy0 + int(22 * self.sc)), S['title'], font=tf, fill=col + (a,))
            rh = rh0
            for i, it in enumerate(S['items']):
                q = ease((t - it['t']) / 0.4); b = int(255 * q)
                if b <= 0: continue
                yy = cy0 + int(100 * self.sc) + i * rh
                d.ellipse((x + int(28 * self.sc), yy + rh // 2 - int(8 * self.sc), x + int(44 * self.sc), yy + rh // 2 + int(8 * self.sc)), fill=col + (b,))
                lns = self.wraptext(it['text'], f, cw - int(80 * self.sc), 3); lh_ = int(f.size * 1.12)
                for q_, ln in enumerate(lns): d.text((x + int(62 * self.sc), yy + rh // 2 - lh_ * len(lns) / 2 + q_ * lh_ - f.size * 0.08), ln, font=f, fill=self.ink + (b,))
        if t >= g['right']['t']:
            vf = self.f(34); d.text((self.x0 + cw + gap / 2 - d.textlength('vs', font=vf) / 2, cy0 + ch / 2 - vf.size * 0.7), 'vs', font=vf, fill=self.mute + (255,))
    def d_quote(self, d, ov, t):
        g = self.g; p = ease((t - g['t']) / 0.6); a = int(255 * p)
        if a <= 0: return
        qf = self.f(160); f = self.f(54)
        d.text((self.x0, self.y0 - int(30 * self.sc)), '“', font=qf, fill=self.accent + (a,))
        lines = self.wraptext(g['text'], f, self.w - int(120 * self.sc), 4); lh = int(f.size * 1.25); th = lh * len(lines)
        for i, ln in enumerate(lines): d.text((self.x0 + int(90 * self.sc), self.y0 + (self.h - th) / 2 + i * lh + int((1 - p) * 20 * self.sc)), ln, font=f, fill=self.ink + (a,))

class Scene:
    """Bir formatın tüm sabit katmanları ve kare çizimi."""
    def __init__(self, m, fmt, assets):
        L = self.L = LAYOUT[fmt]; self.m = m; self.fmt = fmt
        W, H = L['W'], L['H']
        self.hosts = m['hosts']; HC = ['#e0a458', '#7fa8d6', '#8fc28a', '#d98bb5', '#c9a0f0', '#e6d36b']
        self.colors = [hexrgb(h.get('color') or HC[i % len(HC)]) for i, h in enumerate(self.hosts)]
        # konuşmacı sayısına göre kart yerleşimi (2–6 kişi)
        n = max(1, len(self.hosts)); gap = 20
        if fmt == 'yatay':
            ch = int((664 - gap * (n - 1)) / n); self.crects = [(1290, 140 + i * (ch + gap), 570, ch) for i in range(n)]
            self.avatar = max(56, min(150, ch - 150)); self.namesz = 40 if n <= 2 else 32 if n <= 3 else 26
        else:
            cw = int((1000 - gap * (n - 1)) / n); self.crects = [(40 + i * (cw + gap), 852, cw, 360) for i in range(n)]
            self.avatar = max(70, min(160, cw - 70)); self.namesz = 42 if n <= 2 else 34 if n <= 3 else 28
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
            if sg.get('graphic'):
                if im is not None:
                    pim = Image.blend(pim.filter(ImageFilter.GaussianBlur(3)), Image.new('RGB', (pw, ph), (14, 12, 10)), 0.62)
                    pd = ImageDraw.Draw(pim, 'RGBA')
                sc_ = pw / 1180; f = font(int(40 * sc_)); tl_ = wrap(pd, title, f, pw - int(120 * sc_), 1)
                pd.rectangle((int(60 * sc_), int(52 * sc_), int(130 * sc_), int(58 * sc_)), fill=hexrgb('#e0a458'))
                if tl_: pd.text((int(60 * sc_), int(70 * sc_)), tl_[0], font=f, fill=INK)
                title = ''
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
        self.graphics = [Graphic(sg['graphic'], pw, ph, self.colors) if sg.get('graphic') else None for sg in self.segs]
        # sunucu kartları: pasif ve aktif hâller
        self.cards = []
        for i, (cx, cy, cw, ch) in enumerate(self.crects):
            states = []
            for active in (False, True):
                card = Image.new('RGBA', (cw, ch), (0, 0, 0, 0)); cd = ImageDraw.Draw(card)
                col = self.colors[i]
                if active:
                    gl = Image.new('RGBA', (cw, ch), (0, 0, 0, 0)); ImageDraw.Draw(gl).rounded_rectangle((6, 6, cw - 7, ch - 7), 26, outline=col + (200,), width=10)
                    card.alpha_composite(gl.filter(ImageFilter.GaussianBlur(8)))
                cd.rounded_rectangle((8, 8, cw - 9, ch - 9), 24, fill=(36, 30, 26, 255) if active else (30, 26, 23, 255), outline=col + (255,) if active else (74, 64, 56, 255), width=4 if active else 2)
                A = self.avatar; ax = (cw - A) // 2; ay = 24
                av = assets.get('host%d' % i)
                if av is not None:
                    a = cover_fit(av, A, A).convert('RGBA'); mk = Image.new('L', (A, A), 0); ImageDraw.Draw(mk).ellipse((0, 0, A - 1, A - 1), fill=255)
                    card.paste(a, (ax, ay), mk)
                else:
                    cd.ellipse((ax, ay, ax + A, ay + A), fill=col + (255,))
                    f = font(int(A * 0.5)); ini = (self.hosts[i].get('name') or '?')[:1].upper(); tw = cd.textlength(ini, font=f)
                    cd.text((ax + (A - tw) / 2, ay + A * 0.18), ini, font=f, fill=(26, 19, 11))
                cd.ellipse((ax - 4, ay - 4, ax + A + 4, ay + A + 4), outline=col + (255,) if active else (74, 64, 56, 255), width=5 if active else 3)
                nf = font(self.namesz); nm = self.hosts[i].get('name') or ''
                while cd.textlength(nm, font=nf) > cw - 24 and nf.size > 16: nf = font(nf.size - 2)
                tw = cd.textlength(nm, font=nf); cd.text(((cw - tw) / 2, ay + A + 14), nm, font=nf, fill=INK if active else MUTE)
                if not active:
                    dim = Image.new('RGBA', (cw, ch), (20, 17, 15, 70)); card.alpha_composite(dim)
                states.append(card)
            self.cards.append(states)
        self.bars_y = [int((cy + 24 + self.avatar + 14 + self.namesz * 1.3 + cy + ch - 12) / 2) for (cx, cy, cw, ch) in self.crects]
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
        gr = self.graphics[k]
        if gr is not None: pim = pim.copy(); ov = gr.draw(t); pim.paste(ov, (0, 0), ov)
        if k > 0 and dt < 0.6:
            prev = self.panels[k - 1]; gp = self.graphics[k - 1]
            if gp is not None: prev = prev.copy(); ov = gp.draw(t); prev.paste(ov, (0, 0), ov)
            pim = Image.blend(prev, pim, max(0.0, dt / 0.6))
        img.paste(pim, (px, py), self.pmask)
        # etkin konuşmacı(lar)
        act = [False] * len(self.hosts); li = None
        for j, ln in enumerate(self.lines):
            if ln['t0'] - 0.05 <= t <= ln['t1'] + 0.12:
                if 0 <= ln['h'] < len(act): act[ln['h']] = True
                if li is None or self.lines[j]['t0'] > self.lines[li]['t0']: li = j
        if li is None:   # konuşma arası: son konuşmanın altyazısı kısa süre kalır
            prev = [j for j, ln in enumerate(self.lines) if ln['t1'] < t]
            if prev and t - self.lines[prev[-1]]['t1'] < 0.8: li = prev[-1]
        for i, (cx, cy, cw, ch) in enumerate(self.crects):
            img.paste(self.cards[i][1 if act[i] else 0], (cx, cy), self.cards[i][1 if act[i] else 0])
        d = ImageDraw.Draw(img)
        # ses dalgası çubukları (yalnızca konuşan kartta)
        for i, (cx, cy, cw, ch) in enumerate(self.crects):
            bw = 10; gap = 8; n = max(5, min(17, (cw - 40) // (bw + gap))); tot = n * bw + (n - 1) * gap; x0 = cx + (cw - tot) // 2; yb = self.bars_y[i]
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


# ---------------- Tam ekran tarzlar (izometrik · çizgi · arayüz) ----------------
THEMES = {
    'izometrik': dict(bg=((10, 22, 40), (24, 40, 66)), accent=(255, 200, 61), cols=[(255, 140, 66), (46, 196, 182)], ink=(255, 255, 255), mute=(170, 186, 208),
                      card=(14, 28, 52), cardline=(255, 140, 66), cap_ink=(255, 255, 255), cap_hi=(255, 200, 61), stroke=(10, 14, 24), serif=False, shade=True),
    'cizgi': dict(bg=((246, 230, 198), (233, 205, 160)), accent=(192, 57, 43), cols=[(192, 57, 43), (52, 101, 164)], ink=(43, 33, 24), mute=(115, 95, 72),
                  card=(251, 244, 230), cardline=(70, 52, 38), cap_ink=(255, 255, 255), cap_hi=(255, 214, 92), stroke=(40, 30, 22), serif=True, shade=False),
    'arayuz': dict(bg=((4, 14, 17), (7, 28, 32)), accent=(45, 226, 194), cols=[(45, 226, 194), (122, 162, 255)], ink=(240, 250, 250), mute=(140, 172, 172),
                   card=(10, 32, 36), cardline=(45, 226, 194), cap_ink=(255, 255, 255), cap_hi=(45, 226, 194), stroke=(2, 10, 12), serif=False, shade=True),
}
FULL = {
    'dikey': dict(W=1080, H=1920, hook=(60, 92), hook_size=78, card=(60, 360, 960, 720), cap_y=1395, cap_size=80, pill_y=1290, badge=(60, 1110, 960, 120), prog=(60, 1858, 960, 8)),
    'yatay': dict(W=1920, H=1080, hook=(70, 54), hook_size=62, card=(1000, 200, 850, 560), cap_y=890, cap_size=68, pill_y=800, badge=(70, 640, 800, 110), prog=(70, 1046, 1780, 6)),
}

class FullScene:
    def __init__(self, m, fmt, assets):
        self.m = m; self.fmt = fmt; L = self.L = FULL[fmt]; T = self.T = THEMES.get(m.get('theme'), THEMES['izometrik'])
        W, H = L['W'], L['H']; self.W, self.H = W, H
        self.F = (lambda n: serif(n)) if T['serif'] else (lambda n: font(n))
        self.hosts = m['hosts']; self.lines = m['timeline']; self.sec = float(m['sec'])
        self.segs = sorted(m.get('segments') or [{'t0': 0, 'title': m.get('title', '')}], key=lambda x: x['t0'])
        g = np.linspace(0, 1, H)[:, None, None]
        bg = Image.fromarray((np.array(T['bg'][0]) * (1 - g) + np.array(T['bg'][1]) * g).astype(np.uint8).repeat(W, axis=1), 'RGB')
        if m.get('theme') == 'arayuz':   # yumuşak turkuaz parıltılar + ağ çizgileri
            gl = Image.new('L', (W, H), 0); gd = ImageDraw.Draw(gl)
            gd.ellipse((-W * .3, H * .15, W * .6, H * .6), fill=60); gd.ellipse((W * .5, H * .5, W * 1.3, H * 1.1), fill=50)
            bg.paste(Image.new('RGB', (W, H), (20, 120, 110)), (0, 0), gl.filter(ImageFilter.GaussianBlur(180)))
            bd = ImageDraw.Draw(bg)
            for (x1, y1, x2, y2) in [(0.1, 0.12, 0.1, 0.95), (0.9, 0.05, 0.9, 0.7), (0.1, 0.6, 0.9, 0.6)]:
                X1, Y1, X2, Y2 = x1 * W, y1 * H, x2 * W, y2 * H; n = int(max(abs(X2 - X1), abs(Y2 - Y1)) / 18)
                for i in range(0, n, 2): bd.line((X1 + (X2 - X1) * i / n, Y1 + (Y2 - Y1) * i / n, X1 + (X2 - X1) * (i + 1) / n, Y1 + (Y2 - Y1) * (i + 1) / n), fill=(30, 110, 100), width=3)
        self.bg = bg
        # sahne görselleri (biraz büyük: yavaş yakınlaşma/kaydırma için)
        self.imgs = []
        for k, sg in enumerate(self.segs):
            im = assets.get('seg%d' % k)
            self.imgs.append(cover_fit(im, int(W * 1.1), int(H * 1.1)) if im is not None else None)
        # görseli çizilemeyen sahne: en yakın önceki (yoksa sonraki) sahnenin görseli kullanılır — boş zemin kalmasın
        if any(x is not None for x in self.imgs):
            for j in range(len(self.imgs)):
                if self.imgs[j] is None:
                    pj = next((self.imgs[q] for q in range(j - 1, -1, -1) if self.imgs[q] is not None), None) or next((self.imgs[q] for q in range(j + 1, len(self.imgs)) if self.imgs[q] is not None), None)
                    self.imgs[j] = pj
        # üst/alt karartma
        sh = np.zeros((H, 1), np.float32)
        top = int(H * (0.26 if fmt == 'dikey' else 0.3)); sh[:top, 0] = np.linspace(0.78, 0, top)
        bot = int(H * 0.42); sh[H - bot:, 0] = np.linspace(0, 0.82, bot)
        self.shade = Image.fromarray((sh.repeat(W, axis=1) * 255).astype(np.uint8), 'L') if T['shade'] else None
        self.black = Image.new('RGB', (W, H), (0, 0, 0))
        # sabit başlık katmanı
        top_l = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(top_l)
        hx, hy = L['hook']; hook = [x for x in (m.get('hook') or []) if x] or [tr_upper(m.get('title', ''))]
        if len(hook) == 1 and len(hook[0]) > 22:   # tek uzun satır → iki satıra böl
            ws_ = hook[0].split(); half = len(' '.join(ws_)) / 2; a_ = []; 
            while ws_ and len(' '.join(a_ + [ws_[0]])) <= half + 4: a_.append(ws_.pop(0))
            hook = [' '.join(a_), ' '.join(ws_)] if a_ and ws_ else hook
        hsz = L['hook_size']; maxw = W - 120 if fmt == 'dikey' else int(W * 0.5)
        while hsz > 30 and max(d.textlength(x, font=self.F(hsz)) for x in hook[:2]) > maxw: hsz -= 2
        hf = self.F(hsz); show = m.get('show') or ''
        if show: sf = self.F(int(L['hook_size'] * 0.36)); tw = d.textlength(show, font=sf); d.text(((W - tw) / 2 if fmt == 'dikey' else hx, hy - int(L['hook_size'] * 0.62)), show, font=sf, fill=T['mute'] if not T['serif'] else T['ink'])
        if T['serif']:   # kâğıt başlık kartı
            ws = [d.textlength(x, font=hf) for x in hook[:2]]; cw = max(ws) + 80; chh = len(hook[:2]) * int(hf.size * 1.15) + 50
            cx = (W - cw) / 2 if fmt == 'dikey' else hx
            sd = Image.new('RGBA', (W, H), (0, 0, 0, 0)); ImageDraw.Draw(sd).rectangle((cx + 10, hy + 10, cx + cw + 10, hy + chh + 10), fill=(0, 0, 0, 70))
            top_l.alpha_composite(sd.filter(ImageFilter.GaussianBlur(8))); d = ImageDraw.Draw(top_l)
            d.rectangle((cx, hy, cx + cw, hy + chh), fill=T['card'] + (255,))
            for i, ln in enumerate(hook[:2]):
                tw = d.textlength(ln, font=hf); d.text((cx + (cw - tw) / 2, hy + 22 + i * int(hf.size * 1.15)), ln, font=hf, fill=T['ink'] if i == 0 else T['accent'])
        else:
            for i, ln in enumerate(hook[:2]):
                tw = d.textlength(ln, font=hf); x = (W - tw) / 2 if fmt == 'dikey' else hx
                d.text((x, hy + i * int(hf.size * 1.12)), ln, font=hf, fill=T['ink'] if i == 0 else T['accent'], stroke_width=5, stroke_fill=T['stroke'])
        self.top = top_l
        cx, cy, cw, ch0 = L['card']; self.cardsz = {}
        self.graphics = []
        for k, sg in enumerate(self.segs):
            if sg.get('graphic'):
                g = sg['graphic']; n = len(g.get('items') or []) or max(len(g['left']['items']), len(g['right']['items'])) if g['type'] != 'stat' and g['type'] != 'quote' else 0
                k_ = cw / (860 if fmt == 'dikey' else 1000)
                ch = int(min(ch0, (430 if g['type'] in ('stat', 'quote') else 330 if g['type'] == 'steps' else 240 + n * 160 if g['type'] == 'compare' else 170 + n * 112) * k_))
                self.cardsz[k] = (cw, ch)
                gr = Graphic(sg['graphic'], cw, ch, T['cols'], ink=T['ink'], mute=T['mute'], fontfn=self.F, accent=T['accent'], y0=120, base=(860 if fmt == 'dikey' else 1000)); gr.box = tuple(max(0, c - 8) for c in T['card']) if not T['serif'] else (240, 228, 205)
                self.graphics.append(gr)
            else: self.graphics.append(None)
        self.cards = {}
        self.chunks = [self.chunk(ln) for ln in self.lines]
        self.cap_cache = {}

    def chunk(self, ln):   # altyazı grupları: en fazla 3 kelime / ~18 karakter
        out = []; cur = []; n = 0
        for k, w in enumerate(ln['w']):
            if cur and (len(cur) >= 3 or n + len(w[0]) > 18 or (k and ln['w'][k - 1][0][-1:] in '.!?,:;')): out.append(cur); cur = []; n = 0
            cur.append(k); n += len(w[0]) + 1
        if cur: out.append(cur)
        return out

    def card_bg(self, k):
        if k in self.cards: return self.cards[k]
        T = self.T; cw, ch = self.cardsz[k]; im = Image.new('RGBA', (cw + 40, ch + 40), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        if T['serif']:
            d.rectangle((26, 30, cw + 26, ch + 30), fill=(0, 0, 0, 80)); im = im.filter(ImageFilter.GaussianBlur(8)); d = ImageDraw.Draw(im)
            d.rectangle((20, 20, cw + 20, ch + 20), fill=T['card'] + (255,), outline=T['cardline'] + (255,), width=3)
        else:
            gl = Image.new('RGBA', im.size, (0, 0, 0, 0)); ImageDraw.Draw(gl).rounded_rectangle((16, 16, cw + 24, ch + 24), 30, outline=T['cardline'] + (170,), width=10)
            im.alpha_composite(gl.filter(ImageFilter.GaussianBlur(9))); d = ImageDraw.Draw(im)
            d.rounded_rectangle((20, 20, cw + 20, ch + 20), 26, fill=T['card'] + (238,), outline=T['cardline'] + (255,), width=3)
        sg = self.segs[k]; title = tr_upper(sg.get('title') or '')
        if title:
            f = self.F(int(36 * cw / 1000)); ln = wrap(d, title, f, cw - 80, 1)[0]; tw = d.textlength(ln, font=f)
            d.text((20 + (cw - tw) / 2, 20 + int(40 * cw / 1000)), ln, font=f, fill=T['accent'])
        self.cards[k] = im; return im

    def caption(self, li, ci, wi):
        key = (li, ci, wi)
        if key in self.cap_cache: return self.cap_cache[key]
        if len(self.cap_cache) > 60: self.cap_cache.clear()
        T = self.T; ln = self.lines[li]; ws = self.chunks[li][ci]; f = self.F(self.L['cap_size'])
        d0 = ImageDraw.Draw(Image.new('RGB', (4, 4))); sp = d0.textlength(' ', font=f)
        parts = [(k, d0.textlength(ln['w'][k][0], font=f)) for k in ws]; tw = sum(w for _, w in parts) + sp * (len(parts) - 1)
        if tw > self.W - 80:   # çok uzunsa küçült
            f = self.F(int(self.L['cap_size'] * (self.W - 80) / tw)); sp = d0.textlength(' ', font=f); parts = [(k, d0.textlength(ln['w'][k][0], font=f)) for k in ws]; tw = sum(w for _, w in parts) + sp * (len(parts) - 1)
        img = Image.new('RGBA', (int(tw) + 40, int(f.size * 1.5)), (0, 0, 0, 0)); d = ImageDraw.Draw(img); x = 20
        for k, w in parts:
            d.text((x, 6), ln['w'][k][0], font=f, fill=T['cap_hi'] if k == wi else T['cap_ink'], stroke_width=max(4, f.size // 12), stroke_fill=T['stroke'])
            x += w + sp
        self.cap_cache[key] = img; return img

    def frame(self, t, env):
        L = self.L; T = self.T; W, H = self.W, self.H
        k = 0
        for i, s in enumerate(self.segs):
            if t >= s['t0']: k = i
        s0 = self.segs[k]['t0']; s1 = self.segs[k + 1]['t0'] if k + 1 < len(self.segs) else self.sec
        def scene_img(j, tt):
            im = self.imgs[j]
            if im is None: return None
            a0 = self.segs[j]['t0']; a1 = self.segs[j + 1]['t0'] if j + 1 < len(self.segs) else self.sec
            p = max(0.0, min(1.0, (tt - a0) / max(1.0, a1 - a0)))
            z = 1.0 + 0.07 * p if j % 2 == 0 else 1.07 - 0.07 * p   # yakınlaş / uzaklaş
            iw, ih = im.size; bw, bh = iw / 1.1 / z * 1.0, ih / 1.1 / z
            ox = (iw - bw) * (0.5 + (0.18 * (p - 0.5) if j % 3 == 1 else 0)); oy = (ih - bh) * 0.5
            return im.resize((W, H), Image.BILINEAR, box=(ox, oy, ox + bw, oy + bh))
        img = scene_img(k, t)
        if img is None: img = self.bg.copy()
        if k > 0 and t - s0 < 0.45:   # sahne geçişi
            prev = scene_img(k - 1, t) or self.bg
            img = Image.blend(prev, img, max(0.0, (t - s0) / 0.45))
        if self.shade is not None: img = Image.composite(self.black, img, self.shade)
        img = img.convert('RGBA')
        # görselsiz sahnede büyük başlık kartı
        sg = self.segs[k]
        if self.imgs[k] is None and not self.graphics[k] and sg.get('title'):
            cw = W - 160; f = self.F(64 if self.fmt == 'dikey' else 58); d = ImageDraw.Draw(img)
            lines = wrap(d, sg['title'], f, cw - 100, 3); chh = len(lines) * int(f.size * 1.25) + 80; cy = (H - chh) // 2 - (120 if self.fmt == 'dikey' else 60)
            pa = min(1.0, (t - s0) / 0.4)
            box = Image.new('RGBA', (W, H), (0, 0, 0, 0)); bd = ImageDraw.Draw(box)
            if T['serif']: bd.rectangle((80, cy, 80 + cw, cy + chh), fill=T['card'] + (int(250 * pa),), outline=T['cardline'] + (int(255 * pa),), width=3)
            else: bd.rounded_rectangle((80, cy, 80 + cw, cy + chh), 28, fill=T['card'] + (int(235 * pa),), outline=T['cardline'] + (int(255 * pa),), width=3)
            for i, ln in enumerate(lines):
                tw = bd.textlength(ln, font=f); bd.text(((W - tw) / 2, cy + 40 + i * int(f.size * 1.25)), ln, font=f, fill=T['ink'] + (int(255 * pa),))
            img.alpha_composite(box)
        # bilgi kartı (grafik)
        gr = self.graphics[k]
        if gr is not None:
            g = gr.g; ts = [x.get('t', s0) for x in (g['left']['items'] + g['right']['items'] if g['type'] == 'compare' else g.get('items') or [g])]
            ta = max(s0 + 0.1, min(ts) - 0.45) if ts else s0 + 0.2
            pa = ease((t - ta) / 0.35) * (1 - ease((t - (s1 - 0.35)) / 0.3))
            if pa > 0.01:
                cx, cy, cw, ch0 = L['card']; ch = self.cardsz[k][1]; cy = cy + (ch0 - ch) // 3; bgc = self.card_bg(k)
                layer = bgc.copy(); ov = gr.draw(t); layer.alpha_composite(ov, (20, 20))
                if pa < 1:
                    a = layer.getchannel('A').point(lambda v: int(v * pa)); layer.putalpha(a)
                img.alpha_composite(layer, (cx - 20, cy - 20 + int((1 - pa) * 40)))
        # rozet (aşama etiketi)
        b = sg.get('badge')
        if b:
            pa = ease((t - s0 - 0.3) / 0.35) * (1 - ease((t - (s1 - 0.3)) / 0.3))
            if pa > 0.01:
                bx, by, bw, bh = L['badge']; lay = Image.new('RGBA', (bw, bh), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
                if T['serif']: d.rectangle((0, 0, bw - 1, bh - 1), fill=T['card'] + (250,), outline=T['cardline'] + (255,), width=3)
                else: d.rounded_rectangle((0, 0, bw - 1, bh - 1), 22, fill=T['card'] + (238,), outline=T['cardline'] + (255,), width=3)
                f1 = self.F(int(bh * 0.2)); f2 = self.F(int(bh * 0.32))
                if b.get('top'): d.text((28, bh * 0.14), tr_upper(b['top']), font=f1, fill=T['mute'])
                d.text((28, bh * (0.42 if b.get('top') else 0.3)), tr_upper(b.get('text', '')), font=f2, fill=T['ink'])
                if b.get('value'): vw = d.textlength(b['value'], font=f2); d.text((bw - 28 - vw, bh * (0.42 if b.get('top') else 0.3)), b['value'], font=f2, fill=T['accent'])
                if pa < 1: lay.putalpha(lay.getchannel('A').point(lambda v: int(v * pa)))
                img.alpha_composite(lay, (bx if self.fmt == 'yatay' else (W - bw) // 2, by))
        img.alpha_composite(self.top)
        # konuşan + altyazı
        li = None
        for j, ln in enumerate(self.lines):
            if ln['t0'] - 0.05 <= t <= ln['t1'] + 0.15 and (li is None or ln['t0'] > self.lines[li]['t0']): li = j
        if li is not None:
            ln = self.lines[li]; wi = 0
            for k2, w in enumerate(ln['w']):
                if t >= w[1] - 0.03: wi = k2
            ci = next((c for c, ws in enumerate(self.chunks[li]) if wi in ws), 0)
            cap = self.caption(li, ci, wi); img.alpha_composite(cap, ((W - cap.size[0]) // 2, L['cap_y'] - cap.size[1] // 2))
            # konuşan etiketi
            h = ln['h'] if ln['h'] < len(self.hosts) else 0; col = T['cols'][h] if h < 2 else hexrgb(self.hosts[h].get('color') or '#8fc28a'); nm = tr_upper(self.hosts[h].get('name') or '')
            pf = self.F(30 if self.fmt == 'dikey' else 26); d = ImageDraw.Draw(img); tw = d.textlength(nm, font=pf); pw_ = int(tw + 76); ph_ = 50
            px = (W - pw_) // 2; py = L['pill_y']
            d.rounded_rectangle((px, py, px + pw_, py + ph_), 25, fill=(0, 0, 0, 150) if not T['serif'] else T['card'] + (235,), outline=col + (255,), width=3)
            lv = env[max(0, min(len(env) - 1, int(t * FPS)))]
            r = 9 + int(5 * lv); d.ellipse((px + 30 - r, py + 25 - r, px + 30 + r, py + 25 + r), fill=col + (255,))
            d.text((px + 52, py + 25 - pf.size * 0.62), nm, font=pf, fill=T['cap_ink'] if not T['serif'] else T['ink'])
        gx, gy, gw, gh = L['prog']; d = ImageDraw.Draw(img)
        d.rounded_rectangle((gx, gy, gx + gw, gy + gh), gh // 2, fill=(255, 255, 255, 50))
        d.rounded_rectangle((gx, gy, gx + max(gh, int(gw * min(1, t / max(1e-3, self.sec)))), gy + gh), gh // 2, fill=T['accent'] + (255,))
        return img.convert('RGB')

# ---------------- işçi ----------------
SC = None; ENV = None
def _init(m, fmt, assets_dir, env):
    global SC, ENV
    assets = {}
    for f in os.listdir(assets_dir):
        try: assets[f.rsplit('.', 1)[0]] = Image.open(os.path.join(assets_dir, f)).convert('RGB')
        except Exception: pass
    SC = (FullScene if m.get('theme') in THEMES else Scene)(m, fmt, assets); ENV = env

def _chunk(args):
    a, b, out = args
    W, H = SC.L['W'], SC.L['H']
    p = subprocess.Popen([FFMPEG, '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', 'pipe:0',
                          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', out], stdin=subprocess.PIPE)
    for fi in range(a, b): p.stdin.write(SC.frame(fi / FPS, ENV).convert('RGB').tobytes())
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
        for _, _, o in jobs: f.write(f"file '{os.path.abspath(o)}'\n")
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

def svg_to_png(svg, out, size=1600):
    """Ücretsiz mod: Claude'un çizdiği SVG sahneyi PNG'ye çevirir (cairosvg, yoksa rsvg-convert)."""
    try:
        import cairosvg
        cairosvg.svg2png(bytestring=svg.encode('utf-8'), write_to=out, output_width=size, output_height=size); return True
    except Exception as e:
        rs = shutil.which('rsvg-convert')
        if rs:
            r = subprocess.run([rs, '-w', str(size), '-h', str(size), '-o', out], input=svg.encode('utf-8'), capture_output=True)
            if r.returncode == 0: return True
        print('SVG çevrilemedi:', e); return False

def fetch_assets(m, work):
    ad = os.path.join(work, 'assets'); os.makedirs(ad, exist_ok=True)
    for k, s in enumerate(m.get('segments') or []):
        if s.get('svg') and not s.get('img_url'): svg_to_png(s['svg'], os.path.join(ad, f'seg{k}.png'))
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
        else:
            ad = os.path.join(work, 'assets'); os.makedirs(ad, exist_ok=True)
            for k, sg in enumerate(m.get('segments') or []):
                if sg.get('svg'): svg_to_png(sg['svg'], os.path.join(ad, f'seg{k}.png'))
        for fmt in (m.get('formats') or ['yatay']):
            t0 = time.time(); print(render(m, work, fmt, None), round(time.time() - t0, 1), 'sn')
    else:
        task_main()
