"""Verify Atlas Forge test exports inside a new Godot 4 project."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile


def require(ok, message):
    if not ok:
        raise ValueError(message)


def write_new(path, data):
    with path.open('xb') as f:
        f.write(data)
    require(path.read_bytes() == data, 'Write check failed')


def filename(name):
    stem = re.sub('[^A-Za-z0-9]+', '-', name).strip('-').lower()[:28].rstrip('-') or 'sprite'
    digest = hashlib.sha256(name.encode()).hexdigest()[:16]
    return f'af-{stem}-{digest}.tres'


def unpack(archive, folder):
    """Only materialise the known, inert texture resources from our test archives."""
    with ZipFile(archive) as z:
        entries = z.infolist()
        require(3 <= len(entries) <= 130, 'Unexpected file count')
        require(sum(i.file_size for i in entries) <= 20 * 1024**2, 'Archive too large')
        require(z.testzip() is None, 'CRC failed')
        meta = z.read('atlas.json')
        spec = json.loads(meta)
        frames = spec['frames']
        require(spec['format'] == 'atlas-forge/1' and len(frames) + 2 == len(entries), 'Metadata')
        files = {'atlas.json': meta, 'atlas.png': z.read('atlas.png')}
        for frame in frames:
            name = filename(frame['name'])
            require(name not in files, 'Duplicate path')
            x, y, w, h = (frame[k] for k in ('x', 'y', 'w', 'h'))
            require(all(type(i) is int and 0 <= i <= 2048 for i in (x, y, w, h)), 'Pixel bounds')
            require(w > 0 and h > 0 and x + w <= spec['w'] <= 2048 and y + h <= spec['h'] <= 2048,
                    'Region outside atlas')
            resource = ('[gd_resource type="AtlasTexture" load_steps=2 format=3]\n\n'
                        '[ext_resource type="Texture2D" path="atlas.png" id="1_sheet"]\n\n'
                        '[resource]\natlas = ExtResource("1_sheet")\n'
                        f'region = Rect2({x}, {y}, {w}, {h})\nfilter_clip = true\n')
            files[name] = z.read(name)
            require(files[name] == resource.encode(), 'Wrong declaration')
        require(set(files) == set(z.namelist()), 'Unexpected entries')
        folder.mkdir()
        for name, data in files.items():
            write_new(folder / name, data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine', default='godot', help='Godot 4 console executable')
    parser.add_argument('--project', type=Path, required=True, help='New test directory')
    parser.add_argument('archives', type=Path, nargs='+')
    args = parser.parse_args()
    base = args.project.resolve()
    base.mkdir(parents=True, exist_ok=False)
    write_new(base / 'project.godot', (
        'config_version=5\n[application]\nconfig/name="Atlas Forge tests"\n'
        '[rendering]\nrenderer/rendering_method="gl_compatibility"\n').encode())
    write_new(base / 'check.gd', Path(__file__).with_name('check.gd').read_bytes())
    for i, archive in enumerate(args.archives):
        unpack(archive, base / f'assets-{i:03d}')
    cmd = [args.engine, '--headless', '--path', str(base)]
    for extra in (['--import'], ['--script', 'res://check.gd']):
        proc = subprocess.run(cmd + extra, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, encoding='utf8', errors='replace', timeout=150)
        if proc.returncode or 'ERROR:' in proc.stdout:
            raise RuntimeError(proc.stdout[-1800:])
    require('GODOT PASS' in proc.stdout, 'Godot did not finish the check')
    print(proc.stdout.strip())


if __name__ == '__main__':
    main()
