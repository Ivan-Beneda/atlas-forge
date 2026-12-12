import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, readSheet, validate, pngSize, intersects } from '../src/pack.ts';
const item = (name, w = 12, h = 8) => ({ name, w, h });
test('input order never breaks layout ties', () => {
  const set = [item('A'), item('Ľ'), item('Z'), item('0')];
  assert.deepEqual(pack(set), pack([...set].reverse()));
  assert.equal(set[0].name, 'A');
});
test('compact mode and borderless mode', () => {
  assert.deepEqual(pack([item('x', 7, 11)], 0, true, false), {
    format: 'atlas-forge/1',
    w: 7,
    h: 11,
    gap: 0,
    extrude: false,
    frames: [{ name: 'x', x: 0, y: 0, w: 7, h: 11 }],
  });
});
test('padding is present on every edge', () => {
  const a = pack([item('one', 28, 60)], 2);
  assert.equal(a.w, 32);
  assert.equal(a.h, 64);
  assert.equal(a.frames[0].x, 2);
});
test('a range of seeded packs round-trip with no intersections', () => {
  let seed = 127;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % 71) + 1;
  for (let run = 0; run < 32; run++) {
    const input = Array.from({ length: run * 2 + 1 }, (_, i) => item(String(i), rnd(), rnd()));
    const s = pack(input, run % 5, true, run % 2 === 0);
    assert.deepEqual(readSheet(JSON.parse(JSON.stringify(s)), s.w, s.h), s);
    assert.ok(s.frames.every((a, i) => s.frames.every((b, j) => i === j || !intersects(a, b))));
    if (run % 2 === 0) assert.equal((s.w & (s.w - 1)) | (s.h & (s.h - 1)), 0);
  }
});
test('bounds prevent overallocating images', () => {
  for (const a of [
    [],
    [item('a', -3)],
    [item('a', 0.4)],
    [item('s', 2048, 2048), item('t')],
    [item('s', 2049, 8)],
    Array.from({ length: 129 }, (_, i) => item(String(i))),
  ])
    assert.throws(() => validate(a));
  assert.throws(() => pack([item('s', 2048, 8)], 1), /fit/);
  assert.throws(() => pack([item('s')], 99), /gap/);
});
test('duplicate and path-like names rejected', () => {
  for (const s of [[item('a'), item('a')], [item('../a')], [item(' ')], [item('a\\b')]])
    assert.throws(() => pack(s));
});
test('metadata cannot read past the sheet or overlap', () => {
  const s = pack([item('a'), item('b')]);
  assert.throws(() => readSheet(s, s.w + 1, s.h));
  s.frames[1] = { ...s.frames[0], name: 'b' };
  assert.throws(() => readSheet(s, s.w, s.h));
  s.frames.pop();
  s.frames[0].x = -1;
  assert.throws(() => readSheet(s, s.w, s.h));
});
test('reads image dimensions before decoding', () => {
  const x = Uint8Array.of(
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    0,
    0,
    0,
    13,
    73,
    72,
    68,
    82,
    0,
    0,
    0,
    12,
    0,
    0,
    1,
    7
  );
  assert.deepEqual(pngSize(x), { w: 12, h: 263 });
  x[18] = 255;
  assert.throws(() => pngSize(x));
  assert.throws(() => pngSize(new Uint8Array(24)));
});
