# Kolaj için figür kesme: rembg maskesinin en büyük parçası tutulur, kenar yumuşatılır, figürün kutusuna kırpılır.
# Çıktı: JSON {"ok":bool,"ar":genişlik/yükseklik,"cov":kaplama}  — manzara/çok küçük figürde ok=false (yırtık baskı kullanılır)
import sys, json
import numpy as np, cv2
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGBA'); a = np.array(im)[:, :, 3]
m = (a > 110).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
if n < 2: print(json.dumps({'ok': False})); sys.exit()
k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])); keep = (lab == k).astype(np.uint8)
keep = cv2.morphologyEx(keep, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
keep = cv2.morphologyEx(keep, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))   # ince artıkları at
alpha = cv2.GaussianBlur(keep * 255, (5, 5), 0)   # figür tam opak, yalnız kenar yumuşak (yarı saydam giysi olmasın)
x, y, w, h = st[k, 0], st[k, 1], st[k, 2], st[k, 3]
H, W = a.shape; cov = float(keep.sum()) / (H * W)
ok = 0.05 < cov < 0.72 and h > 0.38 * H and not (w > 0.97 * W and h > 0.97 * H)
arr = np.array(im); arr[:, :, 3] = alpha
pad = 6; x0, y0, x1, y1 = max(0, x - pad), max(0, y - pad), min(W, x + w + pad), min(H, y + h + pad)
Image.fromarray(arr[y0:y1, x0:x1]).save(out)
print(json.dumps({'ok': bool(ok), 'ar': round((x1 - x0) / max(1, (y1 - y0)), 4), 'cov': round(cov, 3)}))
