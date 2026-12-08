# 阻斷級重修（promotionReprocessChecklist）重算工具：從已審核的原始 PNG 重算上線 WebP。
# 紀錄：art/workflows/reprocess-blocking-20261208.json（每件的 matte、ops、方框座標與雜湊）。
# 流程：art-qc.py 重建原 matte（須與審核過的 QC WebP 逐位元組相同）→ 依序套用 ops → art-qc 裁切 → 無損 WebP。
# 嚴格邊界：只讀原始 PNG；不寫 assets/creatures、art/approved.json 或 manifest；輸出只能到 assets/candidates 或 art/raw。
# 用法：python scripts/art-reprocess.py [key ...] [--art-root <含 art/raw 的目錄>] [--out-dir <dir>]
#       不給 key＝全部 11 件。預設只驗證（不寫檔）：比對重算結果與上線檔的像素與位元組。
import argparse
import hashlib
import importlib.util
import io
import json
import math
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
RECORD = ROOT / 'art' / 'workflows' / 'reprocess-blocking-20261208.json'
PRODUCTION = ROOT / 'assets' / 'creatures'
_spec = importlib.util.spec_from_file_location('art_qc', ROOT / 'scripts' / 'art-qc.py')
QC = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(QC)


def data(im):
    """Flat pixel sequence (Pillow >= 12.1 renamed getdata)."""
    return im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata()


def flood_background(eligible, w, h):
    """eligible: flat list of bools. Returns flat list: True where border-connected through eligible pixels."""
    mask = Image.new('L', (w + 2, h + 2), 255)
    mask.paste(Image.frombytes('L', (w, h), bytes(255 if e else 0 for e in eligible)), (1, 1))
    ImageDraw.floodfill(mask, (0, 0), 128)
    return [v == 128 for v in data(mask.crop((1, 1, w + 1, h + 1)))]


def erode(flags, w, h):
    im = Image.frombytes('L', (w, h), bytes(255 if f else 0 for f in flags)).filter(ImageFilter.MinFilter(3))
    return [v > 0 for v in data(im)]


def in_box(i, w, box):
    x, y = i % w, i // w
    return box[0] <= x < box[2] and box[1] <= y < box[3]


def dist(p, key):
    return math.sqrt((p[0] - key[0]) ** 2 + (p[1] - key[1]) ** 2 + (p[2] - key[2]) ** 2)


def green_connected(img, D=40, lo=20, hi=60):
    """Green plate: background = border-connected pixels with green dominance >= D; interior fully opaque.
    Pixels within 2px of the background get a dominance ramp (lo..hi) and green despill."""
    w, h = img.size
    raw = list(data(img))
    dom = [g - max(r, b) for r, g, b in raw]
    bg = flood_background([d >= D for d in dom], w, h)
    near = Image.frombytes('L', (w, h), bytes(255 if f else 0 for f in bg)).filter(ImageFilter.MaxFilter(5))
    near = data(near)
    out = []
    for i, (r, g, b) in enumerate(raw):
        edge = near[i] > 0 and not bg[i]
        alpha = 0 if bg[i] else 255
        if edge:
            alpha = min(255, int(min(255.0, max(0.0, 255 * (hi - dom[i]) / (hi - lo)))))
        if alpha > 0 and dom[i] > 0 and (edge or dom[i] > 8):
            g = max(r, b)
        out.append((r, g, b, alpha))
    rgba = Image.new('RGBA', (w, h))
    rgba.putdata(out)
    rgba.putalpha(rgba.getchannel('A').filter(ImageFilter.MinFilter(3)))
    return rgba


def base_matte(method, img, key):
    if method in ('white-connected', 'white-connected-coral'):
        cut = QC.remove_bg_white_connected(img, key)
        return QC.clean_coral_cyan_rim(cut) if method == 'white-connected-coral' else cut
    if method == 'green-connected':
        return green_connected(img)
    if method == 'chroma':
        return QC.remove_bg_chroma(img, key)
    return QC.remove_bg(img, key)


def median(values):
    s = sorted(values)
    n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def grade(px, w, h, box, p):
    """Shift the young body hue window toward the adult figure's body medians (PIL HSV, feathered)."""
    hsv = list(data(Image.frombytes('RGB', (w, h), bytes(c for q in px for c in q[:3])).convert('HSV')))
    adult = Image.open(ROOT / p['adultFigure']).convert('RGBA')
    a_alpha = data(adult.getchannel('A'))
    a_hsv = list(data(adult.convert('RGB').convert('HSV')))
    (ylo, yhi), (alo, ahi), min_sat, f = p['youngHueWindow'], p['adultHueWindow'], p['minSat'], 4

    def body(q, lo, hi):
        return lo <= q[0] <= hi and q[1] >= min_sat
    young = [q for i, q in enumerate(hsv) if px[i][3] == 255 and in_box(i, w, box) and body(q, ylo, yhi)]
    ref = [q for i, q in enumerate(a_hsv) if a_alpha[i] == 255 and body(q, alo, ahi)]
    ym = [median([float(q[c]) for q in young]) for c in range(3)]
    am = [median([float(q[c]) for q in ref]) for c in range(3)]
    changed = []
    for i, (H, S, V) in enumerate(hsv):
        if px[i][3] == 0 or not in_box(i, w, box):
            continue
        H, S, V = float(H), float(S), float(V)
        wt = min(1.0, max(0.0, min(H - (ylo - f), (yhi + f) - H) / f)) * min(1.0, max(0.0, (S - (min_sat - 20)) / 20))
        if wt <= 0:
            continue
        nh = H + (am[0] - ym[0]) * wt
        ns = S * (1 + (am[1] / ym[1] - 1) * wt)
        nv = V * (1 + (am[2] / ym[2] - 1) * wt)
        changed.append((i, tuple(int(min(255.0, max(0.0, v))) for v in (nh, ns, nv))))
    if changed:
        tmp = Image.new('HSV', (len(changed), 1))
        tmp.putdata([q for _, q in changed])
        for (i, _), rgb in zip(changed, data(tmp.convert('RGB'))):
            px[i] = (*rgb, px[i][3])
    return len(changed)


def apply_ops(cut, raw_img, key, ops):
    w, h = cut.size
    px = list(data(cut))
    raw = list(data(raw_img))
    log = []
    for op in ops:
        kind, box = op[0], op[1]
        if kind == 'restore':
            fg = erode([not b for b in flood_background([dist(p, key) <= op[2] for p in raw], w, h)], w, h)
            warm = op[4] if len(op) > 3 and op[3] == 'warm' else None
            hits = [i for i in range(w * h) if fg[i] and px[i][3] < 255 and in_box(i, w, box) and (warm is None or raw[i][0] - raw[i][2] >= warm)]
            for i in hits:
                px[i] = (*raw[i], 255)
        elif kind == 'fill':
            holes = [not b for b in flood_background([p[3] == 0 for p in px], w, h)]
            hits = [i for i in range(w * h) if holes[i] and px[i][3] == 0 and in_box(i, w, box)]
            for i in hits:
                px[i] = (*raw[i], 255)
        elif kind == 'punch':
            hits = [i for i in range(w * h) if px[i][3] > 0 and in_box(i, w, box) and dist(raw[i], key) <= op[2] and max(raw[i]) - min(raw[i]) <= 20]
            for i in hits:
                px[i] = (*px[i][:3], 0)
        elif kind == 'clear':
            hits = [i for i in range(w * h) if px[i][3] > 0 and in_box(i, w, box) and min(raw[i]) >= op[2]]
            for i in hits:
                px[i] = (*px[i][:3], 0)
        elif kind == 'grade':
            hits = range(grade(px, w, h, box, op[2]))
        else:
            raise ValueError(f'unknown_op:{kind}')
        log.append((kind, len(hits)))
    out = Image.new('RGBA', (w, h))
    out.putdata(px)
    return out, log


def encode_lossless(img):
    buf = io.BytesIO()
    img.save(buf, 'WEBP', lossless=True, exact=True, method=6)
    return buf.getvalue()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def reprocess(key, item, art_root):
    raw_path = (art_root / item['rawPath']).resolve()
    if not QC.is_within(raw_path, art_root / 'art' / 'raw') or raw_path.suffix.lower() != '.png':
        raise ValueError(f'{key}: raw_path_outside_art_raw')
    if not raw_path.exists():
        raise ValueError(f'{key}: missing_raw_file {item["rawPath"]} (pass --art-root)')
    if sha(raw_path.read_bytes()) != item['rawSha256']:
        raise ValueError(f'{key}: raw PNG SHA-256 mismatch')
    with Image.open(raw_path) as opened:
        img = opened.convert('RGB')
    key_rgb, _ = QC.key_color_stats(img)
    kind = QC.kind_of(key)
    fit = (lambda im: QC.fit_square_alpha(im)[0]) if kind == 'character' else (lambda im: QC.fit_prop(im)[0])
    if item['matte'] != 'green-connected':
        # The reviewed starting point must be reproduced exactly before any fix is applied.
        reviewed = encode_lossless(fit(base_matte(item['matte'], img, key_rgb)))
        if sha(reviewed) != item['reviewedWebpSha256']:
            raise ValueError(f'{key}: rebuilt matte differs from the reviewed QC WebP (check Pillow/libwebp version)')
    cut, log = apply_ops(base_matte(item['matte'], img, key_rgb), img, key_rgb, item['ops'])
    return fit(cut), log


def main():
    parser = argparse.ArgumentParser(description='Recompute the 11 blocking-checklist WebPs from their reviewed raw PNGs.')
    parser.add_argument('keys', nargs='*')
    parser.add_argument('--art-root', default=str(ROOT), help='Directory containing art/raw/<round>/... (default: repo root)')
    parser.add_argument('--out-dir', help='Write recomputed WebPs here (assets/candidates or art/raw only)')
    args = parser.parse_args()
    items = json.loads(RECORD.read_text(encoding='utf-8'))['items']
    keys = args.keys or list(items)
    for key in keys:
        if key not in items:
            raise SystemExit(f'{key}: not in {RECORD.relative_to(ROOT)}')
    try:
        out_dir = QC.resolve_writable_out_dir(args.out_dir) if args.out_dir else None
    except ValueError as exc:
        raise SystemExit(f'{exc}: --out-dir must be under assets/candidates or art/raw') from None
    art_root = Path(args.art_root).resolve()
    failures = 0
    for key in keys:
        item = items[key]
        try:
            out, log = reprocess(key, item, art_root)
        except ValueError as exc:
            print(f'FAIL {exc}')
            failures += 1
            continue
        data = encode_lossless(out)
        with Image.open(PRODUCTION / f'{key}.webp') as prod:
            pixels = prod.convert('RGBA').tobytes() == out.convert('RGBA').tobytes()
        bytes_ok = sha(data) == item['webpSha256'] == sha((PRODUCTION / f'{key}.webp').read_bytes())
        ok = pixels and bytes_ok
        failures += not ok
        print(f"{'PASS' if ok else 'FAIL'} {key}: pixels {'identical' if pixels else 'DIFFER'}, bytes {'identical' if bytes_ok else 'differ'} {log}")
        if out_dir:
            out_dir.mkdir(parents=True, exist_ok=True)
            (out_dir / f'{key}.webp').write_bytes(data)
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
