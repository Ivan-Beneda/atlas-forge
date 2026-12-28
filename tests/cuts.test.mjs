import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { keeper } from '../scripts/keeper.mjs';
import { gridSheet, spriteFrames } from '../src/motion.ts';
import {
  cutsOK,
  track,
  locate,
  span,
  freshCut,
  demoCuts,
  spriteLibrary,
  readLibrary,
  RESOURCE_LIMIT,
} from '../src/cuts.ts';
import { godotZip, resourceName } from '../src/godot.ts';
import { pack } from '../src/pack.ts';
import { fixture } from './check-fixture.mjs';

const paths = (count) =>
  Promise.all(
    Array.from({ length: count }, (_, i) =>
      resourceName('frame-' + String(i + 1).padStart(3, '0')),
    ),
  );
const demo = demoCuts();

test('original Rivet artwork reproduces the checked-in sheet exactly', async () => {
  const art = keeper();
  assert.deepEqual(art, JSON.parse(await readFile(new URL('../src/keeper.json', import.meta.url))));
  const rows = art.sprites[0].rows;
  assert.equal(rows.length, 256);
  for (const row of rows) {
    assert.equal(row.length, 384);
    for (const key of new Set(row))
      if (key !== '.') assert.match(art.palette[key], /^[0-9a-f]{6}$/);
  }
  const { sheet, zip } = await fixture();
  assert.equal(sheet.frames.length, 24);
  assert.equal(Buffer.from(zip).readUInt16LE(zip.length - 12), 27);
  const links = await paths(24);
  const text = spriteLibrary(links, demo);
  assert.ok(Buffer.from(zip).includes(Buffer.from(text)));
  assert.deepEqual(readLibrary(links, text.replaceAll('\n', '\r\n')), demo);
});

test('one-based ranges preserve holds by source, not timeline position', () => {
  let cut = span(demo[2], 12, 16);
  assert.deepEqual(cut.holds, [1, 3, 1, 1, 2]);
  assert.deepEqual(span(cut, 15, 20).holds, [1, 2, 1, 1, 1, 1]);
  assert.deepEqual(span(cut, 1, 1).holds, [1]);
  const a = freshCut([], 5, 6);
  assert.equal(a.name, 'clip_1');
  assert.equal(freshCut([a, { ...a, name: 'clip_3' }], 1, 1).name, 'clip_2');
  for (const pair of [
    [0, 3],
    [4, 1],
    [1, 129],
    [2, 2.5],
  ])
    assert.throws(() => span(cut, ...pair));
});

test('weighted playback crosses dropped paints, reverse leg, loop seam and last hold', () => {
  const expected = [
    [1, 1, 1, 1, 2, 2, 3, 4, 4, 5, 6, 6, 6],
    [7, 8, 9, 10, 11, 12],
    [13, 13, 13, 14, 15, 16, 16, 17, 18, 18, 17, 16, 16, 15, 14],
    [19, 19, 20, 20, 21, 22, 23, 24, 24, 24, 24],
  ];
  demo.forEach((cut, j) => {
    const line = track(cut),
      frames = expected[j];
    assert.equal(line.ticks, frames.length);
    for (let i = 0; i < 2500; i++) {
      const current = locate(cut, line, i + 0.62);
      const done = cut.mode === 'once' && i >= frames.length;
      assert.equal(current.done, done);
      assert.equal(
        line.beats[current.index].frame,
        done ? frames.at(-1) : frames[i % frames.length],
      );
    }
  });
});

test('every 1.2 default clip reopens as one canonical clip with identical SpriteFrames', async () => {
  for (const count of [2, 3, 4, 8, 24, 127, 128]) {
    const names = await paths(count);
    for (const pingPong of [true, false])
      for (const fps of [1, 10, 30]) {
        const text = spriteFrames(names, { fps, pingPong });
        const cuts = readLibrary(names, text);
        assert.equal(cuts[0].mode, pingPong && count > 2 ? 'pingpong' : 'loop');
        assert.equal(cuts[0].name, 'default');
        assert.equal(spriteLibrary(names, cuts), text);
      }
  }
});

test('arbitrary existing atlas frames retain names, layout, and archive order', async () => {
  const sheet = pack(
    [
      { name: 'Snímek #2', w: 12, h: 13 },
      { name: '乱', w: 10, h: 9 },
    ],
    1,
    true,
    false,
  );
  const names = await Promise.all(sheet.frames.map((f) => resourceName(f.name)));
  const cuts = [freshCut([], 1, 2)];
  const text = spriteLibrary(names, cuts);
  assert.deepEqual(readLibrary(names, text), cuts);
  assert.throws(() => readLibrary(names.toReversed(), text));
  assert.deepEqual(Object.keys(gridSheet(12, 12, 2, 2)), [
    'format',
    'w',
    'h',
    'gap',
    'extrude',
    'frames',
  ]);
});

test('full-size bank stays within bounded resource and round trips', async () => {
  const links = await paths(128);
  const cuts = Array.from({ length: 8 }, (_, i) => ({
    name: 'full_' + i,
    first: 1,
    last: 128,
    mode: 'pingpong',
    fps: 30,
    holds: Array(128).fill(16),
  }));
  const resource = spriteLibrary(links, cuts);
  assert.ok(resource.length < RESOURCE_LIMIT);
  assert.deepEqual(readLibrary(links, resource), cuts);
  assert.throws(() => spriteLibrary(links, [...cuts, cuts[0]]));
});

test('randomized mixed banks round trip without accumulating timing error', async () => {
  let seed = 21;
  const rand = (max) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % max;
  const links = await paths(128);
  for (let j = 0; j < 220; j++) {
    const count = 1 + rand(128);
    const cuts = Array.from({ length: 1 + rand(8) }, (_, i) => {
      const first = 1 + rand(count),
        last = first + rand(count - first + 1);
      const mode = ['loop', 'once', 'pingpong'][rand(last - first >= 2 ? 3 : 2)];
      return {
        name: 'anim_' + i,
        first,
        last,
        mode,
        fps: 1 + rand(30),
        holds: Array.from({ length: last - first + 1 }, () => 1 + rand(16)),
      };
    });
    const names = links.slice(0, count);
    assert.deepEqual(readLibrary(names, spriteLibrary(names, cuts)), cuts);
  }
});

test('reject malformed durations, clip names, duplicates and unsafe links before ZIP output', async () => {
  const { sheet, png } = await fixture();
  for (const change of [
    { fps: 0 },
    { fps: 31 },
    { fps: NaN },
    { first: 0 },
    { last: 25 },
    { first: 1.5 },
    { name: '../Idle' },
    { name: 'WELD' },
    { name: 'stride' },
    { name: 'i'.repeat(25) },
    { name: 'idle\n' },
    { name: 'r"es' },
    { mode: 'script' },
    { mode: 'pingpong', last: 2, holds: [1, 1] },
    { holds: [1] },
    { holds: Array(6) },
    { holds: [0, 1, 1, 1, 1, 1] },
    { holds: [1, 1, 1, 1, 1, 17] },
  ]) {
    const bad = [{ ...demo[0], ...change }, ...demo.slice(1)];
    assert.throws(() => cutsOK(24, bad));
    await assert.rejects(() => godotZip(sheet, png, bad));
  }
  assert.throws(() => spriteLibrary(['../asset.tres'], [freshCut([], 1, 1)]));
  const names = await paths(24),
    text = spriteLibrary(names, demo);
  for (const source of [
    '',
    text + '\n',
    text.replace('af-', 'res://'),
    text.replace('AtlasTexture', 'Script'),
    text.replace('1.0,', '0.0,'),
    text.replace('1.0,', '99.0,'),
    text.replace('ExtResource("15_', 'ExtResource("16_'),
    text.replace('13_frame")', '13_frame") + preload("foreign.tres")'),
    text.replace('10.0\n}', '3.5\n}'),
    text.replace('"idle"', '"weld"'),
    text.replace('"loop": true,\n"name": &"weld"', '"loop": false,\n"name": &"weld"'),
    'x'.repeat(RESOURCE_LIMIT + 1),
  ])
    assert.throws(() => readLibrary(names, source), /motion/);
});
