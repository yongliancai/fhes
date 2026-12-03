"""Prepare traceable reference copies and inspect candidates without touching approved art."""
import argparse
import importlib.util
import hashlib
import json
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
STYLE_REFS = ['land-01_adult', 'ocean-07_adult', 'tech-10_adult']


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def relative(path):
    return path.resolve().relative_to(ROOT).as_posix()


def references(style_profile=None):
    approved = json.loads((ROOT / 'art/approved.json').read_text(encoding='utf-8'))['approved']
    profile = json.loads((ROOT / 'art/workflows/approved-dogs-v1.json').read_text(encoding='utf-8')) if style_profile else None
    result = []
    for key in ([ref['key'] for ref in profile['references']] if profile else STYLE_REFS):
        if key not in approved:
            raise ValueError(f'Style reference is not approved: {key}')
        raw = ROOT / f'art/raw/{key}.png'
        source = raw if raw.exists() and not profile else ROOT / f'assets/creatures/{key}.webp'
        if profile and digest(source) != next(ref['webpSha256'] for ref in profile['references'] if ref['key'] == key):
            raise ValueError(f'Approved style reference SHA-256 mismatch: {key}')
        target = ROOT / f'art/raw/style-references/{key}{"-approved-neutral" if profile else ""}.png'
        with Image.open(source) as opened:
            figure = opened.convert('RGBA')
            # Neutral reference plates avoid teaching green bounce to the generator.
            # The generated output still follows the immutable green-key prompt.
            canvas = Image.new('RGBA', figure.size, (217, 217, 217, 255))
            canvas.alpha_composite(figure)
            target.parent.mkdir(parents=True, exist_ok=True)
            temp = target.with_suffix(f'.{os.getpid()}.tmp')
            canvas.convert('RGB').save(temp, format='PNG')
            os.replace(temp, target)
        result.append({'key': key, 'source': relative(source), 'sourceSha256': digest(source), 'file': relative(target), 'sha256': digest(target), 'referenceMatte': '#D9D9D9', 'derivedFromApprovedWebP': source.suffix == '.webp'})
    print(json.dumps(result, indent=2))


def paired_reference():
    key = 'land-02_adult'
    candidates = json.loads((ROOT / 'art/candidates.json').read_text(encoding='utf-8'))['candidates']
    candidate = next((c for c in candidates if c['key'] == key and c['status'] == 'review_pending'), None)
    if not candidate:
        raise ValueError('Paired-test adult must pass technical validation first')
    source = ROOT / candidate['webp']
    source.resolve().relative_to((ROOT / 'assets/candidates').resolve())
    if source.name != 'land-02_adult.webp':
        raise ValueError('Unexpected paired-test adult source')
    if digest(source) != candidate['provenance']['webpSha256']:
        raise ValueError('Paired-test adult hash mismatch')
    target = ROOT / 'art/raw/style-references/land-02_adult-paired-neutral.png'
    with Image.open(source) as image:
        canvas = Image.new('RGBA', image.size, '#D9D9D9')
        canvas.alpha_composite(image.convert('RGBA'))
        atomic = target.with_suffix(f'.{os.getpid()}.tmp')
        target.parent.mkdir(parents=True, exist_ok=True)
        canvas.convert('RGB').save(atomic, format='PNG')
        os.replace(atomic, target)
    print(json.dumps({'file': relative(target), 'source': relative(source), 'sourceSha256': digest(source), 'referenceMatte': '#D9D9D9', 'experimental': True}))


def proportion_guide(key):
    if key not in ('land-02_adult', 'land-02_young'):
        raise ValueError('Guide is limited to the dog pilot')
    state = json.loads((ROOT / 'art/raw/pipeline-state.json').read_text(encoding='utf-8'))
    revision = state['items'][key]['comfy']['calibrationId']
    initial = json.loads((ROOT / f'art/raw/comfy-calibrations/{revision}/initial.json').read_text(encoding='utf-8'))
    source = ROOT / initial['state']['items'][key]['comfy']['folder'] / 'visual-rejected.webp'
    source.resolve().relative_to(ROOT / 'art/raw')
    spec = importlib.util.spec_from_file_location('art_qc', ROOT / 'scripts/art-qc.py')
    qc = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(qc)
    with Image.open(source) as im:
        figure, changed = qc.neutral_warm_despill(im.convert('RGBA'))
    adult = key.endswith('_adult')
    head = figure.crop((0, 0, 512, 282))
    if adult:
        # Exclude the old tail tip from the head layer; the model re-renders the seam.
        p = head.load()
        for y in range(220, head.height):
            for x in range(350, head.width): p[x, y] = (0, 0, 0, 0)
    scale, body_y, body_height, head_xy = (0.55, 185, 300, (104, 50)) if adult else (0.80, 230, 254, (46, 40))
    head = head.resize((round(512 * scale), round(282 * scale)), Image.Resampling.LANCZOS)
    body = figure.crop((0, 260 if adult else 270, 512, 512)).resize((512, body_height), Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', (512, 512), '#D9D9D9')
    canvas.alpha_composite(body, (0, body_y))
    canvas.alpha_composite(head, head_xy)
    target = ROOT / f'art/raw/style-references/{key}-proportion-guide.png'
    target.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert('RGB').save(target)
    print(json.dumps({'file': relative(target), 'source': relative(source), 'sourceSha256': digest(source), 'referenceMatte': '#D9D9D9', 'guideOnly': True, 'transform': {'headScale': scale, 'bodyHeight': body_height, 'headXY': head_xy, 'warmDespillPixels': changed}}))


def inspect(path):
    path = path.resolve()
    path.relative_to(ROOT)
    with Image.open(path) as image:
        rgba = image.convert('RGBA')
        alpha = rgba.getchannel('A')
        histogram = alpha.histogram()
        bbox = alpha.point(lambda x: 255 if x > 24 else 0).getbbox()
        fringe = sum(1 for r, g, b, a in rgba.get_flattened_data() if 0 < a < 255 and g > max(r, b) + 40 and g > 100)
        print(json.dumps({'size': list(image.size), 'mode': image.mode, 'bytes': path.stat().st_size, 'sha256': digest(path), 'bbox': bbox, 'transparentFraction': round(histogram[0] / (image.width * image.height), 4), 'greenFringePixels': fringe}))


def gallery(output):
    # Local-only contact sheet, including before/after crops and light/dark alpha composites.
    keys = ['land-02_adult', 'land-02_young', 'bg-land']
    sheet = Image.new('RGB', (1536, 1024), '#e8e9ee')
    draw = ImageDraw.Draw(sheet)
    for row, key in enumerate(keys):
        for col, kind in enumerate(['raw', 'light', 'dark']):
            source = ROOT / (f'art/raw/{key}.png' if kind == 'raw' else f'assets/candidates/{key}.webp')
            if not source.exists():
                continue
            with Image.open(source) as image:
                frame = Image.new('RGBA', image.size, '#f4f4f4' if kind != 'dark' else '#20283d')
                frame.alpha_composite(image.convert('RGBA'))
                frame = frame.convert('RGB')
                frame.thumbnail((496, 290), Image.Resampling.LANCZOS)
                sheet.paste(frame, (col * 512 + (512 - frame.width) // 2, row * 340 + 35))
            draw.text((col * 512 + 12, row * 340 + 10), f'{key} / {kind}', fill='#20283d')
    output = output.resolve()
    output.relative_to(ROOT / 'art/raw')
    output.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(output)
    print(relative(output))


def compare_cutouts(key):
    if key not in ['land-02_adult', 'land-02_young']:
        raise ValueError('Comparison is limited to the pilot pair')
    spec = importlib.util.spec_from_file_location('art_qc', ROOT / 'scripts/art-qc.py')
    qc = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(qc)
    result = {}
    for method in ['distance', 'chroma']:
        output = ROOT / f'art/raw/cutout-comparison/{method}'
        result[method] = qc.inspect_and_process(key, ROOT / f'art/raw/{key}.png', output, cutout_method=method)
    target = ROOT / f'art/raw/cutout-comparison/{key}.json'
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(json.dumps(result, indent=2))


def review_pair():
    initial = json.loads((ROOT / 'art/raw/comfy-calibrations/dog-proportions-20261202/initial.json').read_text(encoding='utf-8'))
    sheet = Image.new('RGB', (1344, 1120), '#edf0f4')
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default(size=22)
    draw.text((20, 12), 'FHES dog revision - REVIEW ONLY / NOT APPROVED', fill='#20283d', font=font)
    for row, (key, estimate) in enumerate([('land-02_adult', 'Adult: head ~35%'), ('land-02_young', 'Young: head ~48%')]):
        old = ROOT / initial['state']['items'][key]['comfy']['folder'] / 'visual-rejected.webp'
        old.resolve().relative_to((ROOT / 'art/raw').resolve())
        new = ROOT / f'assets/candidates/{key}.webp'
        for col, (source, bg, label) in enumerate([(old, '#f5f5f5', 'Previous candidate'), (new, '#f5f5f5', 'Revised candidate'), (new, '#20283d', 'Revised / dark')]):
            with Image.open(source) as image:
                tile = Image.new('RGBA', image.size, bg)
                tile.alpha_composite(image.convert('RGBA'))
                tile = tile.convert('RGB').resize((432, 432), Image.Resampling.LANCZOS)
                sheet.paste(tile, (col * 448 + 8, 100 + row * 500))
            draw.text((col * 448 + 14, 66 + row * 500), label, fill='#20283d', font=font)
        draw.text((464, 536 + row * 500), estimate + ' of total height', fill='#20283d', font=font)
    draw.text((20, 1080), 'Manual estimates exclude ear tips. Puppy is a paired test only. Original PNGs are preserved.', fill='#20283d', font=ImageFont.load_default(size=18))
    target = ROOT / 'assets/candidates/dog-review-20261202.webp'
    sheet.save(target, 'WEBP', quality=93, method=6)
    print(relative(target))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['references', 'paired-reference', 'proportion-guide', 'review-pair', 'inspect', 'gallery', 'compare-cutouts'])
    parser.add_argument('path', nargs='?', type=Path)
    parser.add_argument('--style-profile', choices=['approved-dogs-v1'])
    args = parser.parse_args()
    if args.action == 'references':
        references(args.style_profile)
    elif args.action == 'paired-reference':
        paired_reference()
    elif args.action == 'proportion-guide':
        proportion_guide(str(args.path))
    elif args.action == 'review-pair':
        review_pair()
    elif args.action == 'inspect':
        inspect(args.path)
    elif args.action == 'compare-cutouts':
        compare_cutouts(str(args.path))
    else:
        gallery(args.path or ROOT / 'art/raw/pilot-contact-sheet.png')


if __name__ == '__main__':
    main()
