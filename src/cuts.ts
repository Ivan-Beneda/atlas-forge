import { COUNT } from './pack.ts';

// A cut lives only in the editor. Its portable representation is a native Godot
// SpriteFrames animation. Indices in the controls and resource IDs start at one.
export type Cut = {
  name: string;
  first: number;
  last: number;
  fps: number;
  mode: 'loop' | 'once' | 'pingpong';
  holds: number[];
};
export const CUT_LIMIT = 8;
export const RESOURCE_LIMIT = 256 * 1024;
const between = (n: number, min: number, max: number) =>
  Number.isInteger(n) && n >= min && n <= max;

export function cutsOK(count: number, cuts: Cut[]) {
  if (!between(count, 1, COUNT) || !Array.isArray(cuts) || !between(cuts.length, 1, CUT_LIMIT))
    throw Error('clips');
  const names = new Set<string>();
  for (const cut of cuts) {
    if (!cut || typeof cut.name !== 'string' || !/^[a-z][a-z0-9_-]{0,23}$/.test(cut.name))
      throw Error('clipname');
    if (names.has(cut.name)) throw Error('duplicate');
    names.add(cut.name);
    if (!between(cut.first, 1, count) || !between(cut.last, cut.first, count)) throw Error('range');
    if (!between(cut.fps, 1, 30)) throw Error('fps');
    if (!['loop', 'once', 'pingpong'].includes(cut.mode)) throw Error('order');
    if (cut.mode === 'pingpong' && cut.last - cut.first < 2) throw Error('turn');
    if (!Array.isArray(cut.holds) || cut.holds.length !== cut.last - cut.first + 1)
      throw Error('hold');
    for (const h of cut.holds) if (!between(h, 1, 16)) throw Error('hold');
  }
  return cuts;
}

export function demoCuts(): Cut[] {
  return [
    { name: 'idle', first: 1, last: 6, fps: 8, mode: 'loop', holds: [4, 2, 1, 2, 1, 3] },
    { name: 'stride', first: 7, last: 12, fps: 12, mode: 'loop', holds: [1, 1, 1, 1, 1, 1] },
    { name: 'weld', first: 13, last: 18, fps: 10, mode: 'pingpong', holds: [3, 1, 1, 2, 1, 2] },
    { name: 'liftoff', first: 19, last: 24, fps: 9, mode: 'once', holds: [2, 2, 1, 1, 1, 4] },
  ];
}

export function span(cut: Cut, first: number, last: number): Cut {
  if (!between(first, 1, COUNT) || !between(last, first, COUNT)) throw Error('range');
  return {
    ...cut,
    first,
    last,
    holds: Array.from(
      { length: last - first + 1 },
      (_, i) => cut.holds[first + i - cut.first] ?? 1,
    ),
  };
}

export function freshCut(cuts: Cut[], first: number, last: number): Cut {
  let n = 1;
  while (cuts.some((cut) => cut.name === 'clip_' + n)) n++;
  return span(
    { name: 'clip_' + n, first: 1, last: 1, fps: 10, mode: 'loop', holds: [] },
    first,
    last,
  );
}

export function track(cut: Cut) {
  const sources = cut.holds.map((_, i) => cut.first + i);
  if (cut.mode === 'pingpong') sources.push(...sources.slice(1, -1).reverse());
  let ticks = 0;
  const beats = sources.map((frame) => {
    const hold = cut.holds[frame - cut.first];
    const start = ticks;
    ticks += hold;
    return { frame, hold, start };
  });
  return { ticks, beats };
}

// Evaluate from elapsed time, not redraw count. A late paint can skip an entire
// loop without losing phase. Non-looping playback holds the final exposure.
export function locate(cut: Cut, line: ReturnType<typeof track>, elapsedTicks: number) {
  const done = cut.mode === 'once' && elapsedTicks >= line.ticks;
  const tick = done ? line.ticks - 1 : Math.max(0, Math.floor(elapsedTicks)) % line.ticks;
  const index = line.beats.findIndex((beat) => tick < beat.start + beat.hold);
  return { index, tick, done };
}

const intro = '\n\n[resource]\nanimations = [{\n';
const separator = '\n}, {\n';
const ending = '\n}]\n';

export function spriteLibrary(paths: string[], cuts: Cut[]) {
  cutsOK(paths.length, cuts);
  const links = paths.map((path, i) => {
    if (!/^af-[a-z0-9-]{1,28}-[0-9a-f]{16}\.tres$/.test(path)) throw Error('name');
    return `[ext_resource type="AtlasTexture" path="${path}" id="${i + 1}_frame"]`;
  });
  const entries = cuts.map((cut) => {
    const sequence = track(cut).beats.map(
      ({ frame, hold }) => `{"duration": ${hold}.0, "texture": ExtResource("${frame}_frame")}`,
    );
    return (
      `"frames": [${sequence.join(',\n')}],\n"loop": ${cut.mode !== 'once'},\n` +
      `"name": &"${cut.name}",\n"speed": ${cut.fps}.0`
    );
  });
  return (
    `[gd_resource type="SpriteFrames" load_steps=${paths.length + 1} format=3]\n\n` +
    links.join('\n') +
    intro +
    entries.join(separator) +
    ending
  );
}

// This is deliberately not a Godot resource loader. Only parse our canonical
// numeric records, then regenerate every byte including the expected paths.
// No path in the input is ever opened, interpreted, or forwarded.
export function readLibrary(paths: string[], source: string): Cut[] {
  try {
    if (source.length > RESOURCE_LIMIT) throw Error();
    const text = source.replaceAll('\r\n', '\n');
    const parts = text.split(intro);
    if (parts.length !== 2 || !text.endsWith(ending)) throw Error();
    const blocks = parts[1].slice(0, -ending.length).split(separator);
    if (blocks.length > CUT_LIMIT) throw Error();
    const cuts = blocks.map((block): Cut => {
      const pair = block.split('],\n"loop": ');
      if (pair.length !== 2 || !pair[0].startsWith('"frames": [')) throw Error();
      const meta =
        /^(true|false),\n"name": &"([a-z][a-z0-9_-]{0,23})",\n"speed": (\d{1,2})\.0$/.exec(pair[1]);
      if (!meta) throw Error();
      const records = pair[0].slice('"frames": ['.length).split(',\n');
      if (records.length > 2 * COUNT) throw Error();
      const sequence = records.map((value) => {
        const match =
          /^\{"duration": (\d{1,2})\.0, "texture": ExtResource\("(\d{1,3})_frame"\)\}$/.exec(value);
        if (!match) throw Error();
        return { frame: +match[2], hold: +match[1] };
      });
      const first = sequence[0].frame;
      const last = Math.max(...sequence.map((v) => v.frame));
      const length = last - first + 1;
      return {
        name: meta[2],
        first,
        last,
        fps: +meta[3],
        mode: meta[1] === 'false' ? 'once' : sequence.length > length ? 'pingpong' : 'loop',
        holds: sequence.slice(0, length).map((v) => v.hold),
      };
    });
    if (text !== spriteLibrary(paths, cuts)) throw Error();
    return cuts;
  } catch {
    throw Error('motion');
  }
}
