"""Exercise an extracted Windows release against real browser ZIP downloads."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def fresh(path, data):
    with path.open('xb') as f:
        f.write(data)
    check(path.read_bytes() == data, 'Write check failed')


def inputs(zip_path, folder):
    """Expand only the three known interchange files from a test fixture."""
    folder.mkdir()
    with ZipFile(zip_path) as z:
        check(4 <= len(z.infolist()) <= 131 and
              sum(i.file_size for i in z.infolist()) <= 20 * 1024**2, 'Unexpected archive')
        check(z.testzip() is None, 'Invalid CRC')
        for file in ('atlas.png', 'atlas.json', 'motion.tres'):
            fresh(folder / file, z.read(file))
    return [folder / f for f in ('atlas.png', 'atlas.json', 'motion.tres')]


def compare(source, target, extracted):
    # The browser and .NET use different PNG compression, date stamps and
    # whitespace in JSON. Compare logical layouts, RGBA and all native TRES.
    with ZipFile(source) as a, ZipFile(target) as b:
        check(a.testzip() is None and b.testzip() is None, 'Corrupt interchange')
        check(sorted(a.namelist()) == sorted(b.namelist()), 'Unexpected archive members')
        check(json.loads(a.read('atlas.json')) == json.loads(b.read('atlas.json')), 'Layout mismatch')
        for name in a.namelist():
            if name.endswith('.tres'):
                check(a.read(name) == b.read(name), 'Resource mismatch')
        fresh(extracted / 'reopened.png', b.read('atlas.png'))
    script = """
import {readFile} from 'node:fs/promises';
import {rgba8} from './src/rgba.ts';
const [a,b]=await Promise.all(process.argv.slice(1).map(async file =>
  rgba8(new Uint8Array(await readFile(file)))));
if(!a || !b || !Buffer.from(a).equals(b)) throw Error('RGBA mismatch');
console.log(a.length / 4);
"""
    result = subprocess.run(['node', '--input-type=module', '-e', script,
                             extracted / 'atlas.png', extracted / 'reopened.png'],
                            cwd=Path(__file__).resolve().parents[1], check=True,
                            timeout=30, text=True, capture_output=True)
    return int(result.stdout.strip())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--exe', type=Path, required=True, help='Extracted AtlasForge.exe')
    parser.add_argument('--proof', type=Path, required=True, help='Output from --verify')
    parser.add_argument('--web', type=Path, required=True, help='Output from tests/clips.cjs')
    parser.add_argument('--output', type=Path, required=True, help='New directory')
    args = parser.parse_args()
    base = args.output.resolve()
    base.mkdir(parents=True, exist_ok=False)
    exe = args.exe.resolve()
    proof = args.proof.resolve()
    web = args.web.resolve()
    check(exe.is_file(), 'Missing Windows executable')

    def run(*values, status=0):
        proc = subprocess.run([exe, *values], cwd=base, capture_output=True, timeout=60)
        check(proc.returncode == status, f'Unexpected status {proc.returncode} for {values[0]}')

    total = 0
    for folder in ('rivet', 'repair', 'packed'):
        source = web / (folder + '-web.zip')
        files = inputs(source, base / folder)
        target = base / (folder + '-desktop.zip')
        run('--reopen-clips', *files, target)
        total += compare(source, target, base / folder)
        digest = hashlib.sha256(target.read_bytes()).digest()
        run('--reopen-clips', *files, target, status=1)
        check(hashlib.sha256(target.read_bytes()).digest() == digest, 'Reopen replaced a file')
    inputs(proof / 'moth.zip', base / 'moth')
    inputs(proof / 'rivet.zip', base / 'native')
    broken = base / 'broken'
    broken.mkdir()
    for name in ('atlas.png', 'atlas.json', 'motion.tres'):
        fresh(broken / name, (base / ('moth' if name == 'motion.tres' else 'rivet') / name).read_bytes())
    denied = base / 'refused.zip'
    run('--reopen-clips', broken / 'atlas.png', broken / 'atlas.json', broken / 'motion.tres',
        denied, status=1)
    run('--clips-demo', 'demo.zip')
    run('--clips-demo', 'demo.zip', status=1)
    strip = base / 'rivet' / 'atlas.png'
    run('--clips', strip, '6', '4', 'cli.zip', 'idle:1:6:8:loop:4,2,1,2,1,3',
        'stride:7:12:12:loop', 'weld:13:18:10:pingpong:3,1,1,2,1,2', 'liftoff:19:24:9:once:2,2,1,1,1,4')
    for target in ('demo.zip', 'cli.zip'):
        with ZipFile(base / target) as z:
            check(z.testzip() is None and z.read('motion.tres') == (base / 'rivet/motion.tres').read_bytes(),
                  'Incorrect CLI output')
    for bad in ['bad:4:2:1:loop', 'bad:1:2:6:pingpong', '../bad:1:2:6:loop',
                'bad:1:3:8:once:1,2', 'bad:1:3:9:loop:0,1,2']:
        run('--clips', strip, '6', '4', denied, bad, status=1)
    run('--clips', strip, '6', '4', denied, 'same:1:2:8:loop', 'same:3:4:8:once', status=1)
    run('--unknown', status=2)
    check(not denied.exists(), 'Refused operations wrote output')
    run('--sample', 'sample')
    run('--pack', 'custom', strip)
    run('--animation', strip, '6', '4', '8', 'pingpong', 'legacy.zip')
    run('--godot', 'sample/atlas.json', 'sample/atlas.png', 'still.zip')
    print(f'EXCHANGE PASS 3 browser archives, {total} source pixels, 2 sample exports, '
          'CLI compatibility, no replacement of existing archives, rejected invalid cases.')


if __name__ == '__main__':
    main()
