import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { godotZip, resourceName } from '../src/godot.ts';
import { zipFiles } from '../src/zip.ts';
import { pack } from '../src/pack.ts';
import { gridSheet, cycle, spriteFrames } from '../src/motion.ts';
import { crop, encodeRgba, paint, rgba8 } from '../src/rgba.ts';

// The file reader below only checks the subset emitted by the writer.
// It starts at the end and verifies local offsets, CRCs and the central list.
function inspect(buffer) {
  const b = Buffer.from(buffer);
  const end = b.length - 22;
  const u32 = b.readUInt32LE.bind(b);
  const u16 = b.readUInt16LE.bind(b);
  assert.equal(u32(end), 0x06054b50);
  let p = u32(end + 16);
  assert.equal(u32(end + 12) + p, end);
  const result = new Map();
  for (let n = 0; n < u16(end + 10); n++) {
    assert.equal(u32(p), 0x02014b50);
    const length = u16(p + 28);
    const name = b.toString('ascii', p + 46, p + 46 + length);
    assert.ok(!result.has(name));
    const offset = u32(p + 42);
    assert.equal(u32(offset), 0x04034b50);
    assert.equal(u16(offset + 8), 0);
    assert.equal(u16(offset + 26), length);
    assert.equal(name, b.toString('ascii', offset + 30, offset + 30 + length));
    assert.equal(u32(offset + 18), u32(p + 24));
    const start = offset + 30 + length;
    const bytes = b.subarray(start, start + u32(p + 24));
    assert.equal(crc32(bytes), u32(p + 16));
    assert.equal(crc32(bytes), u32(offset + 14));
    result.set(name, bytes);
    p += 46 + length;
  }
  assert.equal(p, end);
  return result;
}

function be(x) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(x);
  return b;
}
function pngChunk(type, body) {
  const bytes = Buffer.concat([Buffer.from(type), body]);
  return Buffer.concat([be(body.length), bytes, be(crc32(bytes))]);
}
const pixel = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
  pngChunk('IDAT', deflateSync(Buffer.from([0, 180, 51, 121, 255]))),
  pngChunk('IEND', Buffer.alloc(0)),
]);
const names = [
  'Con',
  'CON',
  'name:with:text',
  'Čaj',
  'ČAJ',
  '🍀',
  '瞭',
  '..',
  '[resource] "X"',
  '*'.repeat(96),
];
test('portable resource paths keep case, accents and punctuation distinct', async () => {
  const results = await Promise.all(names.map(resourceName));
  assert.equal(new Set(results).size, results.length);
  for (const [i, name] of results.entries()) {
    assert.match(name, /^af-[a-z0-9-]{1,28}-[0-9a-f]{16}\.tres$/);
    const suffix = createHash('sha256').update(names[i], 'utf8').digest('hex').slice(0, 16);
    assert.ok(name.endsWith('-' + suffix + '.tres'));
    assert.equal(name, await resourceName(names[i]));
  }
});

test('one frame produces a loadable declaration and its original pair', async () => {
  for (const name of names) {
    const sheet = pack([{ name, w: 1, h: 1 }], 0, false, false);
    const zip = inspect(await godotZip(sheet, pixel));
    assert.deepEqual([...zip.keys()], ['atlas.png', 'atlas.json', await resourceName(name)]);
    assert.deepEqual(zip.get('atlas.png'), pixel);
    assert.deepEqual(JSON.parse(zip.get('atlas.json').toString()), sheet);
    const source = zip.get(await resourceName(name)).toString();
    assert.match(source, /\[ext_resource type="Texture2D" path="atlas\.png" id="1_sheet"\]/);
    assert.match(source, /region = Rect2\(0, 0, 1, 1\)\nfilter_clip = true\n$/);
    assert.equal(source.split('[resource]').length, 2);
    assert.ok(!source.includes('name:with:text'));
  }
});

test('invalid layouts and images are refused before packaging', async () => {
  const base = pack([{ name: 'sun', w: 1, h: 1 }], 0, false, false);
  await assert.rejects(godotZip({ ...base, w: 2 }, pixel));
  await assert.rejects(godotZip({ ...base, frames: [{ ...base.frames[0], x: 2 }] }, pixel));
  await assert.rejects(godotZip({ ...base, frames: [] }, pixel));
  await assert.rejects(godotZip(base, Buffer.from('small')));
});
test('restricted ZIP accepts all 128 sprites and rejects duplicate or unsafe entries', () => {
  const items = Array.from({ length: 128 }, (_, i) => ({
    name: 'af-p-' + i.toString(16).padStart(16, '0') + '.tres',
    bytes: Uint8Array.of(i),
  }));
  items.unshift(
    { name: 'atlas.png', bytes: pixel },
    { name: 'atlas.json', bytes: Buffer.from('{}') },
  );
  assert.equal(inspect(zipFiles(items)).size, 130);
  assert.throws(() => zipFiles([...items, items[0]]));
  assert.throws(() => zipFiles([items[0], items[0]]));
  assert.throws(() => zipFiles([{ name: '../atlas.png', bytes: pixel }]));
  assert.throws(() => zipFiles([{ name: 'atlas.png', bytes: new Uint8Array(20 * 1024 * 1024) }]));
});

function makePng(w, h, rows, depth = 8) {
  const data = deflateSync(rows);
  const split = Math.ceil(data.length / 2);
  return Buffer.concat([
    pixel.subarray(0, 8),
    pngChunk('IHDR', Buffer.concat([be(w), be(h), Buffer.from([depth, 6, 0, 0, 0])])),
    pngChunk('IDAT', data.subarray(0, split)),
    pngChunk('IDAT', data.subarray(split)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
test('all PNG filters, split data chunks and all 256 alpha values', async () => {
  const w = 256,
    h = 5;
  const bytes = Uint8Array.from({ length: w * h * 4 }, (_, i) =>
    i % 4 === 3 ? (i >>> 2) % 256 : (i * 37 + Math.floor(i / 11) * 51 + 73) % 256,
  );
  const rows = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    let offset = y * (1 + w * 4);
    rows[offset++] = y;
    for (let i = 0; i < w * 4; i++) {
      const p = y * w * 4 + i;
      const a = i < 4 ? 0 : bytes[p - 4],
        b = y ? bytes[p - w * 4] : 0,
        c = !y || i < 4 ? 0 : bytes[p - w * 4 - 4];
      const score = (v) => Math.abs(a + b - c - v);
      const paeth = [a, b, c].sort((x, y) => score(x) - score(y))[0];
      rows[offset++] = bytes[p] - [0, a, b, Math.floor((a + b) / 2), paeth][y];
    }
  }
  assert.deepEqual(await rgba8(makePng(w, h, rows)), bytes);
  const saved = await encodeRgba(w, h, bytes);
  assert.deepEqual(await rgba8(saved), bytes);
  assert.equal(await rgba8(makePng(w, h, rows, 16)), null);
});
test('CRC, row length and filter id failures never return pixels', async () => {
  for (const bad of [Buffer.of(5, 1, 2, 3, 4), Buffer.of(0, 1, 2, 3), Buffer.alloc(1024 * 12)]) {
    await assert.rejects(rgba8(makePng(1, 1, bad)));
  }
  const broken = Buffer.from(pixel);
  broken[45] ^= 1;
  await assert.rejects(rgba8(broken));
  await assert.rejects(rgba8(pixel.subarray(0, -12)));
  await assert.rejects(encodeRgba(0, 2, Uint8Array.of(0)));
});
test('packed pixels, corners and extraction preserve RGB at zero alpha', () => {
  const p = Uint8Array.of(19, 81, 161, 0, 113, 26, 55, 17, 100, 124, 159, 255, 90, 201, 23, 1);
  const f = { name: 'piece', x: 3, y: 3, w: 2, h: 2 };
  const dst = new Uint8Array(8 * 8 * 4);
  paint(dst, 8, f, p, 3);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const i = ((x < 4 ? 0 : 1) + (y < 4 ? 0 : 2)) * 4;
      const j = (8 * y + x) * 4;
      assert.deepEqual(dst.subarray(j, j + 4), p.subarray(i, i + 4));
    }
  assert.deepEqual(crop(dst, 8, f), p);
});
test('row-major strips and reversible cycles keep both endpoints single', () => {
  const grid = gridSheet(144, 64, 4, 2);
  assert.deepEqual(grid.frames[6], { name: 'frame-007', x: 72, y: 32, w: 36, h: 32 });
  for (let count = 2; count <= 128; count++) {
    const strip = gridSheet(16 * count, 16, count, 1);
    const order = cycle(count, { fps: 6, pingPong: true });
    assert.equal(strip.frames.length, count);
    assert.equal(order.length, count * 2 - 2);
    assert.deepEqual(order.slice(0, count), cycle(count, { fps: 6, pingPong: false }));
    assert.equal(order.filter((n) => n === 0).length, 1);
    assert.equal(order.filter((n) => n === count - 1).length, 1);
    assert.ok(order.every((n, i) => Math.abs(n - order[(i + 1) % order.length]) === 1));
  }
});

test('wrong divisors and resource path injection cannot create a clip', () => {
  for (const [w, h, c, r] of [
    [11, 10, 2, 2],
    [60, 13, 3, 3],
    [16, 8, 1, 1],
    [144, 72, 16, 9],
    [64, 64, 1.5, 2],
    [NaN, 64, 2, 2],
    [2049, 10, 3, 1],
    [0, 20, 2, 1],
    [100, 100, 2, 0],
  ])
    assert.throws(() => gridSheet(w, h, c, r));
  for (const fps of [0, 31, 9.5, NaN, '12']) assert.throws(() => cycle(3, { fps, pingPong: true }));
  for (const path of [
    'res://outside.tres',
    './file.tres',
    'frame"\\n[resource]',
    'af-1-1234567890123456.tres\n',
  ])
    assert.throws(() => spriteFrames([path, path], { fps: 10, pingPong: true }));
});

test('a 128-cell sheet creates 131 safe files with one shared atlas', async () => {
  const grid = gridSheet(128, 1, 128, 1);
  const bytes = await encodeRgba(128, 1, new Uint8Array(512));
  const result = inspect(await godotZip(grid, bytes, { fps: 30, pingPong: true }));
  assert.equal(result.size, 131);
  const text = result.get('motion.tres').toString();
  for (const frame of grid.frames)
    assert.ok(text.includes('path="' + (await resourceName(frame.name)) + '"'));
  assert.equal(text.match(/ExtResource/g).length, 254);
  assert.equal(text.match(/ext_resource/g).length, 128);
  assert.match(text, /"speed": 30.0/);
  assert.deepEqual(new Uint8Array(result.get('atlas.png')), bytes);
});
