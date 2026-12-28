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


def motion_spec(raw, frames):
    """Match the entire file against a known sequence, never parse arbitrary TRES."""
    source = raw.decode('ascii')
    rate = re.search(r'"speed": ([1-9][0-9]?)\.0\n', source)
    require(rate and 1 <= int(rate[1]) <= 30, 'Invalid FPS')
    count = len(frames)
    require(2 <= count <= 128, 'Invalid cell count')
    declarations = ''.join(
        f'[ext_resource type="AtlasTexture" path="{filename(frame["name"])}" id="{i}_frame"]\n'
        for i, frame in enumerate(frames, 1))
    prefix = (f'[gd_resource type="SpriteFrames" load_steps={count + 1} format=3]\n\n'
              + declarations + '\n[resource]\nanimations = [{\n"frames": [')
    suffix = '],\n"loop": true,\n"name": &"default",\n"speed": ' + rate[1] + '.0\n}]\n'
    # Exact, independent expectation for the multi-clip fixture. No general
    # Godot resource loader or executable payload is accepted by the harness.
    if count == 24:
        examples = [
            ('idle', 8, True, [1, 2, 3, 4, 5, 6], [4, 2, 1, 2, 1, 3]),
            ('stride', 12, True, [7, 8, 9, 10, 11, 12], [1] * 6),
            ('weld', 10, True, [13, 14, 15, 16, 17, 18, 17, 16, 15, 14],
             [3, 1, 1, 2, 1, 2, 1, 2, 1, 1]),
            ('liftoff', 9, False, [19, 20, 21, 22, 23, 24], [2, 2, 1, 1, 1, 4]),
        ]
        if '"name": &"repair"' in source:
            # The browser workflow first lengthens frame 16 on both passes.
            examples[2][-1][3] = examples[2][-1][7] = 3
            examples.append(('repair', 15, True, [15, 16, 17, 16], [5, 1, 1, 1]))
        elif '"name": &"clip_1"' in source:
            examples = [('clip_1', 10, True, list(range(1, count + 1)), [1] * count)]
        blocks = []
        expected = {}
        for name, fps, loop, cells, holds in examples:
            body = ',\n'.join('{"duration": ' + str(h) + '.0, "texture": ExtResource("' +
                               str(i) + '_frame")}' for i, h in zip(cells, holds))
            blocks.append(body + '],\n"loop": ' + str(loop).lower() + ',\n"name": &"' + name +
                          '",\n"speed": ' + str(fps) + '.0')
            expected[name] = dict(fps=fps, loop=loop, order=[v - 1 for v in cells], holds=holds)
        if source == prefix + '\n}, {\n"frames": ['.join(blocks) + '\n}]\n':
            return expected
    forward = list(range(count))
    for sequence in [forward, forward + forward[-2:0:-1]]:
        body = ',\n'.join('{"duration": 1.0, "texture": ExtResource("' + str(i + 1)
                           + '_frame")}' for i in sequence)
        if source == prefix + body + suffix:
            return dict(default=dict(fps=int(rate[1]), order=sequence,
                                     loop=True, holds=[1] * len(sequence)))
    raise ValueError('Wrong motion declaration')


def unpack(archive, folder):
    """Only materialise the known, inert texture resources from our test archives."""
    with ZipFile(archive) as z:
        entries = z.infolist()
        require(3 <= len(entries) <= 131, 'Unexpected file count')
        require(sum(i.file_size for i in entries) <= 20 * 1024**2, 'Archive too large')
        require(z.testzip() is None, 'CRC failed')
        meta = z.read('atlas.json')
        spec = json.loads(meta)
        frames = spec['frames']
        animated = 'motion.tres' in z.namelist()
        require(1 <= len(frames) <= 128 and spec['format'] == 'atlas-forge/1'
                and len(frames) + 2 + animated == len(entries), 'Metadata')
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
        if animated:
            files['motion.tres'] = z.read('motion.tres')
            expected = motion_spec(files['motion.tres'], frames)
        require(set(files) == set(z.namelist()), 'Unexpected entries')
        folder.mkdir()
        if animated:
            write_new(folder / 'expected.json', json.dumps(expected).encode())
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
