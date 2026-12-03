"""Download only the pinned FHES model files; verify size and SHA before publishing."""
import argparse
import hashlib
import json
import os
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def download(item, models):
    target = (models / item['destination']).resolve()
    target.relative_to(models)
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        if target.stat().st_size != item['size']:
            raise ValueError(f"Existing model has unexpected size: {item['destination']}")
        with target.open('rb') as source:
            if hashlib.file_digest(source, 'sha256').hexdigest() != item['sha256']:
                raise ValueError(f"Existing model checksum mismatch: {item['destination']}")
        print(f"VERIFIED existing {item['destination']}", flush=True)
        return
    partial = target.with_suffix('.safetensors.part')
    url = f"https://huggingface.co/{item['repo']}/resolve/{item['revision']}/{item['path']}"
    for attempt in range(3):
        if partial.exists() and partial.stat().st_size == item['size']:
            break
        try:
            offset = partial.stat().st_size if partial.exists() else 0
            request = urllib.request.Request(url, headers={'Range': f'bytes={offset}-'} if offset else {})
            with urllib.request.urlopen(request, timeout=120) as response:
                if offset and response.status != 206:
                    offset = 0
                downloaded = offset
                last = time.monotonic()
                with partial.open('ab' if offset else 'wb') as output:
                    while chunk := response.read(8 * 1024 * 1024):
                        output.write(chunk)
                        downloaded += len(chunk)
                        if time.monotonic() - last > 20:
                            print(f"{target.name}: {downloaded / 1e9:.2f}/{item['size'] / 1e9:.2f} GB", flush=True)
                            last = time.monotonic()
                    output.flush()
                    os.fsync(output.fileno())
            if partial.stat().st_size != item['size']:
                raise ValueError('Incomplete download')
            break
        except (OSError, ValueError) as error:
            print(f"Download attempt {attempt + 1} failed: {type(error).__name__}", flush=True)
            if attempt == 2:
                raise
    with partial.open('rb') as source:
        digest = hashlib.file_digest(source, 'sha256').hexdigest()
    if digest != item['sha256']:
        raise ValueError(f"SHA-256 mismatch for {target.name}")
    os.replace(partial, target)
    print(f"VERIFIED {target.name}: {digest}", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--comfy-root', required=True, type=Path)
    args = parser.parse_args()
    comfy = args.comfy_root.resolve()
    if not (comfy / 'main.py').is_file():
        parser.error('--comfy-root must contain the official ComfyUI main.py')
    lock = json.loads((ROOT / 'art/workflows/models.lock.json').read_text(encoding='utf-8'))
    for item in lock['files']:
        download(item, (comfy / 'models').resolve())


if __name__ == '__main__':
    main()
