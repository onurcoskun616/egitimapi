# Kukla "gerçek kafa" (Koca Kafalar tarzı) hazırlığı — GitHub Actions'ta, ücretsiz.
# Fotoğraftan saç + yüz bölgesini ayırır (MediaPipe çok sınıflı selfie segmentasyonu), yüz noktalarını bulur
# (MediaPipe Face Landmarker), şeffaf PNG kafa + ağız/çene/göz konumlarını (0–1 arası) döndürür.
# Görev modu: TASK_ID / API_BASE / TASK_TOKEN. Yerel deneme: python3 kafa.py foto.jpg cikti.png
import json, os, sys, time, urllib.request
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.cache'); os.makedirs(CACHE, exist_ok=True)
MODELS = {
    'seg': ('https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite', 'selfie_multiclass.tflite'),
    'face': ('https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task', 'face_landmarker.task'),
}

def model(k):
    url, name = MODELS[k]; p = os.path.join(CACHE, name)
    if not os.path.exists(p): urllib.request.urlretrieve(url, p + '.part'); os.replace(p + '.part', p)
    return p

def make_head(img):
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    img = img.convert('RGB')
    if max(img.size) > 1600: img.thumbnail((1600, 1600), Image.LANCZOS)
    W, H = img.size; arr = np.ascontiguousarray(np.asarray(img)); mimg = mp.Image(image_format=mp.ImageFormat.SRGB, data=arr)
    # yüz noktaları
    fl = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=model('face'), delegate=BaseOptions.Delegate.CPU), num_faces=1, min_face_detection_confidence=0.3, min_face_presence_confidence=0.3))
    res = fl.detect(mimg)
    if not res.face_landmarks: raise RuntimeError('Fotoğrafta yüz bulunamadı; yüzü net, önden çekilmiş bir fotoğraf yükleyin')
    L = res.face_landmarks[0]; P = lambda i: (L[i].x * W, L[i].y * H)
    xs = np.array([p.x * W for p in L]); ys = np.array([p.y * H for p in L])
    fx0, fx1, fy0, fy1 = xs.min(), xs.max(), ys.min(), ys.max(); fw, fh = fx1 - fx0, fy1 - fy0
    # saç + yüz maskesi
    sg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=model('seg'), delegate=BaseOptions.Delegate.CPU), output_category_mask=True))
    cat = np.squeeze(np.asarray(sg.segment(mimg).category_mask.numpy_view())).astype(np.int32)
    if cat.shape != (H, W): cat = np.asarray(Image.fromarray(cat.astype(np.uint8)).resize((W, H), Image.NEAREST)).astype(np.int32)
    yy, xx = np.mgrid[0:H, 0:W]
    near = (xx > fx0 - fw * 0.9) & (xx < fx1 + fw * 0.9) & (yy > fy0 - fh * 0.9) & (yy < fy1 + fh * 0.18)
    chin = P(152)
    mask = ((cat == 1) | (cat == 3) | ((cat == 5) & near) | ((cat == 2) & near & (yy < chin[1] + fh * 0.1))) & near
    # yüz oval'i her durumda dahil (sakal/gözlük maskeden kaçmasın)
    from PIL import ImageDraw
    oval = Image.new('L', (W, H), 0); ImageDraw.Draw(oval).polygon([P(i) for i in [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]], fill=255)
    mask = mask | (np.asarray(oval) > 0)
    if mask.sum() < 500: raise RuntimeError('Kafa bölgesi ayrılamadı')
    ys_, xs_ = np.where(mask); pad = int(max(fw, fh) * 0.05)
    x0, x1 = max(0, xs_.min() - pad), min(W, xs_.max() + pad); y0, y1 = max(0, ys_.min() - pad), min(H, ys_.max() + pad)
    alpha = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(max(1.5, fw / 220)))
    out = img.convert('RGBA'); out.putalpha(alpha); out = out.crop((x0, y0, x1, y1))
    cw, ch = out.size; s = 1.0
    if ch > 900: s = 900 / ch; out = out.resize((max(1, int(cw * s)), 900), Image.LANCZOS)
    n = lambda p: [round((p[0] - x0) / cw, 4), round((p[1] - y0) / ch, 4)]
    l, r = P(61), P(291); up, lo = P(13), P(14)
    m = n(((l[0] + r[0]) / 2, (up[1] + lo[1]) / 2))
    def eye(a, b, u, d):
        (ax, ay), (bx, by), (_, uy), (_, dy) = P(a), P(b), P(u), P(d)
        c = n(((ax + bx) / 2, (uy + dy) / 2)); return [c[0], c[1], round(abs(bx - ax) / cw, 4), round(max(abs(dy - uy), fh * 0.035) / ch, 4)]
    # ten rengi: yanak bölgesinin ortancası
    cx_, cy_ = P(50); skin = np.median(arr[max(0, int(cy_) - 6):int(cy_) + 6, max(0, int(cx_) - 6):int(cx_) + 6].reshape(-1, 3), axis=0).astype(int)
    meta = {'w': out.size[0], 'h': out.size[1], 'mx': m[0], 'my': m[1], 'mw': round(abs(r[0] - l[0]) / cw, 4), 'chin': n(chin)[1],
            'eyes': [eye(33, 133, 159, 145), eye(362, 263, 386, 374)], 'face_w': round(fw / cw, 4), 'skin': '#%02x%02x%02x' % tuple(skin)}
    return out, meta

def http(url, data=None, method=None, headers=None):
    for k in range(4):
        try:
            req = urllib.request.Request(url, data=data, method=method or ('POST' if data else 'GET'), headers=headers or {})
            with urllib.request.urlopen(req, timeout=180) as r: return r.read()
        except Exception as e:
            if k == 3: raise
            time.sleep(3 * (k + 1))

def task_main():
    base = os.environ['API_BASE'].rstrip('/'); tid = os.environ['TASK_ID']; tok = os.environ['TASK_TOKEN']
    api = lambda p: f'{base}/api/task/{tid}{p}?token={tok}'
    post = lambda p, o: http(api(p), json.dumps(o).encode(), headers={'Content-Type': 'application/json'})
    try:
        m = json.loads(http(api('')))['items'][0]
        src = os.path.join(CACHE, 'foto'); open(src, 'wb').write(http(m['photo_url']))
        head, meta = make_head(Image.open(src))
        p = os.path.join(CACHE, 'kafa.png'); head.save(p, optimize=True)
        http(m['upload']['url'], open(p, 'rb').read(), method='PUT', headers={'Content-Type': 'image/png'})
        post('/result', {'results': [{**meta, 'path': m['upload']['path']}]})
        print('Kafa hazır', meta)
    except Exception as e:
        print('HATA', e, flush=True)
        try: post('/result', {'error': str(e)[:600]})
        except Exception: pass
        sys.exit(1)

if __name__ == '__main__':
    if len(sys.argv) > 2:
        h, meta = make_head(Image.open(sys.argv[1])); h.save(sys.argv[2]); print(json.dumps(meta))
    else: task_main()
