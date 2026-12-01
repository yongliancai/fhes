"""Prepare traceable reference copies and inspect candidates without touching approved art."""
import argparse
import importlib.util
import hashlib
import json
import os
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
STYLE_REFS = ['land-01_adult', 'ocean-07_adult', 'tech-10_adult']


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def relative(path):
    return path.resolve().relative_to(ROOT).as_posix()


def references():
    approved = json.loads((ROOT / 'art/approved.json').read_text(encoding='utf-8'))['approved']
    result = []
    for key in STYLE_REFS:
        if key not in approved:
            raise ValueError(f'Style reference is not approved: {key}')
        raw = ROOT / f'art/raw/{key}.png'
        source = raw if raw.exists() else ROOT / f'assets/creatures/{key}.webp'
        target = ROOT / f'art/raw/style-references/{key}.png'
        with Image.open(source) as opened:
            figure = opened.convert('RGBA')
            canvas = Image.new('RGBA', figure.size, (0, 255, 0, 255))
            canvas.alpha_composite(figure)
            target.parent.mkdir(parents=True, exist_ok=True)
            temp = target.with_suffix(f'.{os.getpid()}.tmp')
            canvas.convert('RGB').save(temp, format='PNG')
            os.replace(temp, target)
        result.append({'key': key, 'source': relative(source), 'sourceSha256': digest(source), 'file': relative(target), 'sha256': digest(target), 'derivedFromApprovedWebP': source.suffix == '.webp'})
    print(json.dumps(result, indent=2))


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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['references', 'inspect', 'gallery', 'compare-cutouts'])
    parser.add_argument('path', nargs='?', type=Path)
    args = parser.parse_args()
    if args.action == 'references':
        references()
    elif args.action == 'inspect':
        inspect(args.path)
    elif args.action == 'compare-cutouts':
        compare_cutouts(str(args.path))
    else:
        gallery(args.path or ROOT / 'art/raw/pilot-contact-sheet.png')


if __name__ == '__main__':
    main()
