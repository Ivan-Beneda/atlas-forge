import { COUNT, LIMIT, readSheet, type Sheet } from './pack.ts';
export type Clip = { fps: number; pingPong: boolean };

export function gridSheet(w: number, h: number, columns: number, rows: number): Sheet {
  if (![w, h].every((n) => Number.isInteger(n) && n >= 1 && n <= LIMIT)) throw Error('dimensions');
  if (
    ![columns, rows].every((n) => Number.isInteger(n) && n >= 1 && n <= COUNT) ||
    columns * rows < 2 ||
    columns * rows > COUNT
  )
    throw Error('cells');
  if (w % columns || h % rows) throw Error('division');
  const width = w / columns,
    height = h / rows;
  const frames = Array.from({ length: columns * rows }, (_, i) => ({
    name: 'frame-' + String(i + 1).padStart(3, '0'),
    x: (i % columns) * width,
    y: Math.floor(i / columns) * height,
    w: width,
    h: height,
  }));
  return readSheet({ format: 'atlas-forge/1', w, h, gap: 0, extrude: false, frames }, w, h);
}

// A complete cycle passes the two endpoints once, including at the loop boundary.
export function cycle(count: number, clip: Clip) {
  if (!Number.isInteger(count) || count < 2 || count > COUNT) throw Error('cells');
  if (
    !clip ||
    typeof clip.pingPong !== 'boolean' ||
    !Number.isInteger(clip.fps) ||
    clip.fps < 1 ||
    clip.fps > 30
  )
    throw Error('fps');
  const seq = Array.from({ length: count }, (_, i) => i);
  return clip.pingPong ? [...seq, ...seq.slice(1, -1).reverse()] : seq;
}

export function spriteFrames(paths: string[], clip: Clip) {
  const order = cycle(paths.length, clip);
  const resources = paths.map((path, i) => {
    if (!/^af-[a-z0-9-]{1,28}-[0-9a-f]{16}\.tres$/.test(path)) throw Error('name');
    return '[ext_resource type="AtlasTexture" path="' + path + '" id="' + (i + 1) + '_frame"]';
  });
  const sequence = order.map(
    (i) => '{"duration": 1.0, "texture": ExtResource("' + (i + 1) + '_frame")}',
  );
  return (
    '[gd_resource type="SpriteFrames" load_steps=' +
    (paths.length + 1) +
    ' format=3]\n\n' +
    resources.join('\n') +
    '\n\n[resource]\nanimations = [{\n"frames": [' +
    sequence.join(',\n') +
    '],\n"loop": true,\n"name": &"default",\n"speed": ' +
    clip.fps +
    '.0\n}]\n'
  );
}
