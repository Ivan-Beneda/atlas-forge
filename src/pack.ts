/** All coordinates use an upper-left origin. Source pixels are never rotated. */
export type Size = { w: number; h: number };
export type Sprite = Size & { name: string };
export type Rect = Size & { x: number; y: number };
export type Frame = Sprite & Rect;
export type Sheet = Size & {
  format: 'atlas-forge/1';
  gap: number;
  extrude: boolean;
  frames: Frame[];
};
export const LIMIT = 2048,
  COUNT = 128;
const positive = (n: number) => Number.isInteger(n) && n >= 1 && n <= LIMIT;
export function validate(sprites: Sprite[]) {
  if (!Array.isArray(sprites) || !sprites.length || sprites.length > COUNT) throw Error('count');
  const names = new Set<string>();
  let area = 0;
  for (const s of sprites) {
    if (
      !s ||
      typeof s.name !== 'string' ||
      !s.name.trim() ||
      s.name.length > 96 ||
      /[\\/\u0000-\u001f]/.test(s.name) ||
      names.has(s.name)
    )
      throw Error('name');
    if (!positive(s.w) || !positive(s.h)) throw Error('dimensions');
    area += s.w * s.h;
    names.add(s.name);
  }
  if (area > LIMIT * LIMIT) throw Error('area');
}
export const intersects = (a: Rect, b: Rect) =>
  a.x + a.w > b.x && a.x < b.x + b.w && a.y + a.h > b.y && a.y < b.y + b.h;
const contains = (a: Rect, b: Rect) =>
  a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;
function split(free: Rect[], cut: Rect) {
  const candidates: Rect[] = [];
  for (const f of free) {
    if (!intersects(f, cut)) {
      candidates.push(f);
      continue;
    }
    const x = cut.x + cut.w,
      y = cut.y + cut.h;
    if (cut.x > f.x) candidates.push({ ...f, w: cut.x - f.x });
    if (cut.y > f.y) candidates.push({ ...f, h: cut.y - f.y });
    if (x < f.x + f.w) candidates.push({ ...f, x, w: f.x + f.w - x });
    if (y < f.y + f.h) candidates.push({ ...f, y, h: f.y + f.h - y });
  }
  return candidates.filter(
    (a, i) => !candidates.some((b, j) => i !== j && contains(b, a) && (j < i || !contains(a, b)))
  );
}
/** Maximal free rectangles with a best-short-side fit. Try all candidate widths,
 * then choose the least allocated area. The sheet height is independently sized. */
export function pack(input: Sprite[], gap = 1, extrude = true, power = true): Sheet {
  validate(input);
  if (!Number.isInteger(gap) || gap < 0 || gap > 8) throw Error('gap');
  const sprites = input
    .map(({ name, w, h }) => ({ name, w, h }))
    .sort(
      (a, b) =>
        Math.max(b.w, b.h) - Math.max(a.w, a.h) ||
        b.w * b.h - a.w * a.h ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    );
  let winner: Sheet | null = null;
  const min = Math.max(...sprites.map((s) => s.w + 2 * gap));
  const round = (n: number) => (power ? 2 ** Math.ceil(Math.log2(n)) : n);
  for (const width of [
    ...new Set([
      round(min),
      32,
      64,
      128,
      256,
      512,
      1024,
      2048,
      ...(!power
        ? [1, 1.25, 1.5, 2, 2.5].map((k) =>
            Math.ceil(
              k * Math.sqrt(sprites.reduce((a, s) => a + (s.w + 2 * gap) * (s.h + 2 * gap), 0))
            )
          )
        : []),
    ]),
  ]) {
    if (width < min || width > LIMIT) continue;
    let free: Rect[] = [{ x: 0, y: 0, w: width, h: LIMIT }];
    const frames: Frame[] = [];
    let right = 0,
      bottom = 0;
    for (const s of sprites) {
      const w = s.w + 2 * gap,
        h = s.h + 2 * gap;
      let best: Rect | undefined,
        score = Infinity;
      for (const f of free) {
        if (f.w < w || f.h < h) continue;
        const a = f.w - w,
          b = f.h - h,
          rank = Math.min(a, b) * 8192 + Math.max(a, b);
        if (rank < score) {
          score = rank;
          best = f;
        }
      }
      if (!best) break;
      const x = best.x,
        y = best.y;
      frames.push({ name: s.name, x: x + gap, y: y + gap, w: s.w, h: s.h });
      free = split(free, { x, y, w, h });
      right = Math.max(right, x + w);
      bottom = Math.max(bottom, y + h);
    }
    if (frames.length !== sprites.length) continue;
    const w = round(right),
      h = round(bottom);
    if (
      !winner ||
      w * h < winner.w * winner.h ||
      (w * h === winner.w * winner.h &&
        (Math.abs(w - h) < Math.abs(winner.w - winner.h) ||
          (Math.abs(w - h) === Math.abs(winner.w - winner.h) && w > winner.w)))
    )
      winner = { format: 'atlas-forge/1', w, h, gap, extrude: !!gap && extrude, frames };
  }
  if (!winner) throw Error('fit');
  return winner;
}
export function readSheet(input: unknown, w: number, h: number): Sheet {
  if (!input || typeof input !== 'object') throw Error('metadata');
  const s = input as Sheet;
  if (
    s.format !== 'atlas-forge/1' ||
    s.w !== w ||
    s.h !== h ||
    !positive(w) ||
    !positive(h) ||
    !Number.isInteger(s.gap) ||
    s.gap < 0 ||
    s.gap > 8 ||
    typeof s.extrude !== 'boolean'
  )
    throw Error('metadata');
  validate(s.frames);
  const g = s.gap;
  const seen: Rect[] = [];
  for (const f of s.frames) {
    const area = { x: f.x - g, y: f.y - g, w: f.w + 2 * g, h: f.h + 2 * g };
    if (
      !Number.isInteger(f.x) ||
      !Number.isInteger(f.y) ||
      area.x < 0 ||
      area.y < 0 ||
      area.x + area.w > w ||
      area.y + area.h > h ||
      seen.some((r) => intersects(r, area))
    )
      throw Error('bounds');
    seen.push(area);
  }
  return s;
}
export function pngSize(bytes: Uint8Array) {
  if (
    bytes.length < 24 ||
    ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v) ||
    String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR'
  )
    throw Error('png');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const w = v.getUint32(16),
    h = v.getUint32(20);
  if (!positive(w) || !positive(h)) throw Error('dimensions');
  return { w, h };
}
