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
    profile = json.loads((ROOT / 'art/workflows/approved-dogs-v1.json').read_text(encoding='utf-8')) if style_profile == 'approved-dogs-v1' else None
    if style_profile in ('round3-white-none', 'round3-white-background'):
        config = json.loads((ROOT / 'art/workflows/round3-controlled.json').read_text(encoding='utf-8'))
        profile = config['profiles'][style_profile]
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


def review_land_batch():
    """Review artefacts only: six explicit slots beside the exact human-approved dog pair."""
    profile_path = ROOT / 'art/workflows/approved-dogs-v1.json'
    profile = json.loads(profile_path.read_text(encoding='utf-8'))
    approved = json.loads((ROOT / 'art/approved.json').read_text(encoding='utf-8'))['approved']
    candidates = json.loads((ROOT / 'art/candidates.json').read_text(encoding='utf-8'))['candidates']
    state = json.loads((ROOT / 'art/raw/pipeline-state.json').read_text(encoding='utf-8'))['items']
    prompts = json.loads((ROOT / 'art/prompts/prompts.json').read_text(encoding='utf-8'))['items']
    for ref in profile['references']:
        if ref['key'] not in approved or digest(ROOT / f'assets/creatures/{ref["key"]}.webp') != ref['webpSha256']:
            raise ValueError('Review baseline differs from the approved dog pair')
    entries = []
    for key in profile['allowedKeys']:
        item = next(p for p in prompts if f'{p["id"]}_{p.get("stage", "")}' == key)
        candidate = next((c for c in candidates if c['key'] == key), None)
        entry = state[key]
        meta = entry.get('comfy') or {}
        visual_drift = (meta.get('failure') or {}).get('message', '').startswith('STYLE_DRIFT:')
        if candidate and digest(ROOT / candidate['webp']) != candidate['provenance']['webpSha256']:
            raise ValueError(f'Candidate checksum mismatch: {key}')
        entries.append({
            'key': key, 'species': item['name'], 'world': item['world'], 'rarity': item['rarity'],
            'status': candidate['status'] if candidate else entry['status'] if entry.get('failureKind') else 'NOT_GENERATED',
            'visualReview': {'verdict': 'reject', 'classification': 'STYLE_DRIFT'} if visual_drift else None,
            'originalPrompt': item['prompt'], 'originalPromptSha256': hashlib.sha256(item['prompt'].encode()).hexdigest(),
            'webp': candidate['webp'] if candidate else None,
            'provenance': candidate['provenance'] if candidate else {k: meta[k] for k in ['model', 'workflowVersion', 'styleProfile', 'seed', 'generatedAt', 'seconds', 'width', 'height', 'promptSha256', 'workflowSha256', 'modelHashes', 'referenceHashes', 'rawSha256', 'webpSha256'] if k in meta},
            'qc': meta.get('qc'), 'inspection': meta.get('inspection'), 'failureKind': entry.get('failureKind'),
            # Full exception text stays in ignored local metadata; the review export needs no machine paths.
            'failure': {k: v for k, v in (meta.get('failure') or {}).items() if k in ('kind', 'at')}, 'attempt': entry.get('attempt', 0),
            'seconds': meta.get('seconds'), 'sampledPeakVramMiB': meta.get('sampledPeakVramMiB'),
            'rawPngBytes': (ROOT / item['file']).stat().st_size if (ROOT / item['file']).exists() else None,
            'manualReviewRequired': True,
        })
    try:
        font = ImageFont.truetype('msjh.ttc', 23)
        small = ImageFont.truetype('msjh.ttc', 19)
        heading = ImageFont.truetype('msjh.ttc', 32)
    except OSError:
        font, small, heading = [ImageFont.load_default(size=n) for n in (23, 19, 32)]
    for theme, background, panel, text_color in [('light', '#edf1f6', '#ffffff', '#182132'), ('dark', '#111a2a', '#243149', '#f2f4f8')]:
        sheet = Image.new('RGB', (1800, 1400), background)
        draw = ImageDraw.Draw(sheet)
        draw.text((24, 16), 'FHES 陸地成年候審｜第 1 批｜2026-12-03', font=heading, fill=text_color)
        draw.text((24, 62), '新圖均未人工核准；右側兩狗為已核准基準。OOM／模型載入失敗／風格漂移即停輪。', font=small, fill=text_color)
        for index, entry in enumerate(entries):
            x, y = 12 + (index % 2) * 900, 108 + (index // 2) * 410
            draw.rounded_rectangle((x, y, x + 876, y + 394), 14, fill=panel)
            draw.text((x + 12, y + 10), f'{entry["key"]}｜{entry["species"]}｜陸地｜{entry["rarity"]}', font=font, fill=text_color)
            tiles = [(entry['webp'], '候審新圖' if entry['webp'] else entry['status'])] + [(f'assets/creatures/{ref["key"]}.webp', '已核准成年狗' if ref['key'].endswith('_adult') else '已核准幼犬') for ref in profile['references']]
            for col, (path, label) in enumerate(tiles):
                tx, ty = x + 12 + col * 286, y + 50
                if path:
                    with Image.open(ROOT / path) as image:
                        image = image.convert('RGBA')
                        image.thumbnail((278, 278), Image.Resampling.LANCZOS)
                        tile = Image.new('RGBA', (278, 278), panel)
                        tile.alpha_composite(image, ((278 - image.width) // 2, (278 - image.height) // 2))
                        sheet.paste(tile.convert('RGB'), (tx, ty))
                else:
                    draw.text((tx + 8, ty + 90), 'STYLE DRIFT / STOP' if entry['visualReview'] else entry.get('failureKind') or 'NOT GENERATED', font=small, fill=text_color)
                draw.text((tx + 10, ty + 282), label, font=small, fill=text_color)
            if entry['webp']:
                detail = f'QC PASS｜{entry["seconds"]}s｜VRAM {entry["sampledPeakVramMiB"]}MiB｜{entry["inspection"]["bytes"]} bytes'
            else:
                detail = '物種錯誤，已停輪；失敗圖只保留本機' if entry['visualReview'] else entry.get('failureKind') or '尚未送出；未以其他圖代替'
            draw.text((x + 12, y + 362), detail, font=small, fill=text_color)
        count = sum(entry['status'] == 'review_pending' for entry in entries)
        draw.text((24, 1350), f'本批候審 {count}/6；本批新增核准 0。顯存為含其他程序的取樣值，非 CUDA 精確峰值。', font=small, fill=text_color)
        path = ROOT / f'assets/candidates/land-adults-20261203-{theme}.webp'
        sheet.save(path, 'WEBP', quality=93, method=6)
        print(relative(path))
    stopped = any(entry['visualReview'] for entry in entries)
    report = {'profile': profile['id'], 'profileSha256': digest(profile_path), 'manualReviewRequired': True,
              'result': 'STOPPED_STYLE_DRIFT' if stopped else 'review_pending',
              'newInferences': sum(entry['attempt'] for entry in entries), 'admittedCandidates': sum(entry['status'] == 'review_pending' for entry in entries),
              'gateCommit': '92eab14f1e5a71ae9f4d037e4831691aa084936e', 'gateCiRun': 47047417057,
              'entries': entries}
    (ROOT / 'assets/candidates/land-adults-20261203-review.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def round3_sheets(batch=False):
    """Review-only exports; never writes approval, production assets or manifest."""
    state = json.loads((ROOT / 'art/raw/comfy-experiments/round3-controlled-white-v1/state.json').read_text(encoding='utf-8'))
    try:
        font = ImageFont.truetype('msjh.ttc', 23)
        small = ImageFont.truetype('msjh.ttc', 19)
    except OSError:
        font, small = [ImageFont.load_default(size=n) for n in (23, 19)]
    def tile(sheet, path, xy, size, background):
        if not path or not (ROOT / path).exists():
            return
        with Image.open(ROOT / path) as image:
            image = image.convert('RGBA'); image.thumbnail(size, Image.Resampling.LANCZOS)
            plate = Image.new('RGBA', size, background)
            plate.alpha_composite(image, ((size[0] - image.width) // 2, (size[1] - image.height) // 2))
            sheet.paste(plate.convert('RGB'), xy)
    entries = []
    if not batch:
        sheet = Image.new('RGB', (1800, 1190), '#edf1f6'); draw = ImageDraw.Draw(sheet)
        draw.text((20, 12), '水豚參考圖實驗｜同原 prompt / seed 72785233836267｜全組白底校準｜未人工核准', font=font, fill='#182132')
        arms = [('no_reference', 'A 無參考圖'), ('non_animal_background', 'B 已核准陸地背景'), ('dog_lower_strength', 'C 狗低強度：SKIPPED'), ('approved_dog', '已核准成年狗（風格比對）')]
        for col, (arm, label) in enumerate(arms):
            x = col * 450; draw.text((x + 12, 58), label, font=small, fill='#182132')
            meta = state['records'].get(f'{arm}-1', {})
            raw = f'{meta["folder"]}/raw.png' if meta else None
            processed = meta.get('qc', {}).get('webp_path')
            if arm == 'approved_dog': raw = processed = 'assets/creatures/land-02_adult.webp'
            for row, (path, background) in enumerate([(raw, '#ffffff'), (processed, '#edf1f6'), (processed, '#152033')]):
                draw.rectangle((x + 8, 95 + row * 330, x + 442, 405 + row * 330), fill=background)
                if arm == 'dog_lower_strength':
                    draw.text((x + 18, 155 + row * 330), '無原生強度參數\n未送出生成', font=font, fill='#f1f5fa' if row == 2 else '#59667a')
                elif path:
                    tile(sheet, path, (x + 8, 95 + row * 330), (434, 310), background)
                else:
                    draw.text((x + 18, 155 + row * 330), 'QC FAIL\n未輸出透明 WebP\n維持 SVG fallback', font=font, fill='#f1f5fa' if row == 2 else '#8b2434')
            if meta:
                public = {k: meta.get(k) for k in ['key', 'arm', 'runId', 'promptId', 'generatedAt', 'model', 'modelHashes', 'steps', 'seed', 'seconds', 'sampledPeakVramMiB', 'rawSha256', 'promptSha256', 'conditioningTextSha256', 'workflowSha256', 'workflowVersion', 'profileId', 'referenceHashes', 'engineeringReview', 'cutoutMethod', 'validation']}
                public['technical_status'] = meta.get('qc', {}).get('technical_status'); public['issues'] = meta.get('qc', {}).get('issues'); public['inspection'] = meta.get('inspection')
                public['rawPngBytes'] = (ROOT / raw).stat().st_size
                public['width'], public['height'] = meta.get('width'), meta.get('height')
                entries.append(public)
                draw.text((x + 10, 1100), f'{public["technical_status"]} | {meta.get("seconds")}s\n{meta.get("engineeringReview",{}).get("status", "NOT_VERIFIED")}', font=small, fill='#182132')
        stem = 'round3-capybara-controls'
        sheet.save(ROOT / f'assets/candidates/{stem}.webp', 'WEBP', quality=93, method=6)
        print(f'assets/candidates/{stem}.webp')
    else:
        prompts = json.loads((ROOT / 'art/prompts/prompts.json').read_text(encoding='utf-8'))['items']
        candidates = json.loads((ROOT / 'art/candidates.json').read_text(encoding='utf-8'))['candidates']
        pipeline = json.loads((ROOT / 'art/raw/pipeline-state.json').read_text(encoding='utf-8'))['items']
        for n in range(3, 9):
            key = f'land-{n:02d}_adult'; item = next(p for p in prompts if f'{p["id"]}_{p["stage"]}' == key)
            candidate = next((c for c in candidates if c['key'] == key), {})
            entry = pipeline.get(key, {}); meta = entry.get('comfy', {})
            entries.append({'key': key, 'species': item['name'], 'world': item['world'], 'rarity': item['rarity'], 'status': candidate.get('status', entry.get('status', 'NOT_VERIFIED')), 'webp': candidate.get('webp'), 'seconds': meta.get('seconds'), 'sampledPeakVramMiB': meta.get('sampledPeakVramMiB'), 'attempt': entry.get('attempt'), 'qc': meta.get('qc', {}).get('technical_status'), 'failureKind': entry.get('failureKind'), 'manualReviewRequired': True})
            if not state.get('selection'):
                entries[-1].update(status='NOT_VERIFIED', webp=None, seconds=None, sampledPeakVramMiB=None, attempt=0, qc='NOT_VERIFIED', failureKind='STOPPED_NO_FEASIBLE_METHOD')
        count = sum(e['status'] == 'review_pending' for e in entries)
        for theme, bg, fg in [('light', '#edf1f6', '#182132'), ('dark', '#152033', '#f1f5fa')]:
            sheet = Image.new('RGB', (1800, 1420), bg); draw = ImageDraw.Draw(sheet)
            draw.text((20, 16), f'FHES 第三輪｜陸地成年 03～08｜本輪候審 {count}/6；右側為已核准狗圖', font=font, fill=fg)
            for i, entry in enumerate(entries):
                x, y = (i % 2) * 900, 75 + (i // 2) * 440
                draw.text((x + 12, y), f'{entry["key"]}｜{entry["species"]}｜陸地｜{entry["rarity"]}', font=font, fill=fg)
                for c, path in enumerate([entry['webp'], 'assets/creatures/land-02_adult.webp', 'assets/creatures/land-02_young.webp']):
                    tile(sheet, path, (x + c * 294 + 8, y + 42), (282, 310), bg)
                if not entry['webp']:
                    draw.text((x + 18, y + 110), 'NOT GENERATED\n未啟動正式量產', font=font, fill=fg)
                detail = f'{entry["status"]} | QC {entry["qc"]} | {entry["seconds"]}s | VRAM {entry["sampledPeakVramMiB"]}MiB' if entry['webp'] else 'NOT_VERIFIED｜未啟動正式量產｜無新候審圖'
                draw.text((x + 12, y + 364), detail, font=small, fill=fg)
            stem = f'round3-land-adults-{theme}'
            sheet.save(ROOT / f'assets/candidates/{stem}.webp', 'WEBP', quality=93, method=6)
            print(f'assets/candidates/{stem}.webp')
        stem = 'round3-land-adults'
    report = {'humanApprovalRequired': True, 'finalHumanApproval': False, 'result': state.get('result', 'NOT_VERIFIED'), 'gate': state.get('gate'), 'fixedSeed': state['fixedSeed'], 'configSha256': state['configSha256'], 'selection': state.get('selection'), 'skipped': {k: {x: v.get(x) for x in ['status', 'reason', 'actualInputs']} for k, v in state.get('skipped', {}).items()}, 'diagnosticInferences': len(state['records']), 'entries': entries}
    (ROOT / f'assets/candidates/{stem}.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['references', 'paired-reference', 'proportion-guide', 'review-pair', 'review-land-batch', 'review-round3-controls', 'review-round3-batch', 'inspect', 'gallery', 'compare-cutouts'])
    parser.add_argument('path', nargs='?', type=Path)
    parser.add_argument('--style-profile', choices=['approved-dogs-v1', 'round3-white-none', 'round3-white-background'])
    args = parser.parse_args()
    if args.action == 'references':
        references(args.style_profile)
    elif args.action == 'paired-reference':
        paired_reference()
    elif args.action == 'proportion-guide':
        proportion_guide(str(args.path))
    elif args.action == 'review-pair':
        review_pair()
    elif args.action == 'review-land-batch':
        review_land_batch()
    elif args.action in ('review-round3-controls', 'review-round3-batch'):
        round3_sheets(batch=args.action == 'review-round3-batch')
    elif args.action == 'inspect':
        inspect(args.path)
    elif args.action == 'compare-cutouts':
        compare_cutouts(str(args.path))
    else:
        gallery(args.path or ROOT / 'art/raw/pilot-contact-sheet.png')


if __name__ == '__main__':
    main()
