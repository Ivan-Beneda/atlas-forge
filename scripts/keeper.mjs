// Rivet, a repair automaton. Integer pixel art in four sets of six cels.
// Coordinates are authored in cell space. No source images or remote assets.
import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const side = 64;
const palette = {
  k: '11182c',
  q: '232b49',
  n: '39465f',
  b: '526986',
  g: '7894a7',
  p: 'a8bccc',
  d: '886d6a',
  z: 'b5a28a',
  v: 'e6c6a2',
  c: 'fff0c8',
  w: 'fffeef',
  r: '7c3246',
  f: 'bf4d37',
  o: 'f78430',
  a: 'ffbb42',
  y: 'ffe983',
  u: '16364f',
  t: '116274',
  m: '159aa0',
  l: '48dbcd',
  i: 'aefff1',
};

function cel(action, n) {
  const out = Array.from({ length: side }, () => Array(side).fill('.'));
  const walking = action === 1,
    torch = action === 2,
    booster = action === 3;
  const phase = (idle, stride, weld, launch) => [idle, stride, weld, launch][action][n];
  const lift = phase(
    [0, 0, -1, -1, 0, 1],
    [0, -2, -1, 0, -2, -1],
    [0, 2, 2, 1, 1, 0],
    [1, 3, 1, -4, -8, -10],
  );
  const x = phase(
    [0, 0, 1, 1, 0, 0],
    [0, 0, 1, 0, 0, -1],
    [0, -2, -1, 0, 1, 0],
    [0, -1, -1, 0, 1, 1],
  );
  const walk = walking ? [6, 3, -4, -6, -3, 4][n] : 0;
  const blink = action === 0 && n === 4;
  const jet = booster && n >= 2;
  function dot(px, py, col) {
    px = Math.round(px);
    py = Math.round(py);
    if (px < 0 || py < 0 || px >= side || py >= side)
      throw Error('Pixel out of bounds · ' + [action, n, px, py]);
    out[py][px] = col;
  }
  function row(x1, x2, y, col) {
    for (let j = x1; j <= x2; j++) dot(j, y, col);
  }
  function rect(x, y, w, h, col) {
    for (let i = 0; i < h; i++) row(x, x + w - 1, y + i, col);
  }
  function line(x1, y1, x2, y2, col, r = 0) {
    const count = Math.max(1, Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let i = 0; i <= count; i++) {
      const px = Math.round(x1 + ((x2 - x1) * i) / count),
        py = Math.round(y1 + ((y2 - y1) * i) / count);
      for (let j = -r; j <= r; j++) row(px - r, px + r, py + j, col);
    }
  }
  function ellipse(x, y, rx, ry, col) {
    for (let i = -ry; i <= ry; i++) {
      const extent = Math.round(rx * Math.sqrt(1 - (i * i) / (ry * ry)));
      row(x - extent, x + extent, y + i, col);
    }
  }
  function plate(x, y, w, h, col, notch = 1) {
    for (let i = 0; i < h; i++) {
      const inset = Math.max(notch - i, notch - h + i + 1, 0);
      row(x + inset, x + w - 1 - inset, y + i, col);
    }
  }
  function rivet(x, y, silver = false) {
    ellipse(x, y, 2, 2, 'k');
    rect(x - 1, y - 1, 3, 3, silver ? 'n' : 'r');
    rect(x - 1, y - 1, 2, 2, silver ? 'p' : 'a');
    dot(x, y, silver ? 'w' : 'y');
  }
  function spark(x, y, long = 1, col = 'y') {
    line(x - long, y, x + long, y, col);
    line(x, y - long, x, y + long, col);
    dot(x, y, 'w');
  }
  const cx = 29 + x,
    cy = 35 + lift;
  // Rear scarf and antenna are animated independently of the body.
  const tailY = cy - 5 + [0, -2, 0, 1, -1, 0][n] + (jet ? 4 : 0);
  const left = walking ? 5 : 9;
  line(cx - 4, cy - 5, 15, tailY, 'k', 3);
  line(15, tailY, left, tailY - 3, 'k', 2);
  line(cx - 5, cy - 6, 14, tailY, 'f', 2);
  line(15, tailY, left, tailY - 4, 'f', 1);
  line(17, tailY - 2, left, tailY - 5, 'o');
  row(cx - 14, cx - 7, cy - 6, 'o');
  if (walking) line(left + 1, tailY + 1, left + 6, tailY + 3, 'r');
  // Twin boots articulate around separate hip, knee and toe centres.
  function leg(back) {
    const idx = back ? -1 : 1;
    const hx = cx + idx * 4;
    const footX = 29 + idx * 6 + idx * walk;
    const flex = walking ? (back ? [0, 3, 4, 0, 0, 0] : [0, 0, 0, 0, 3, 4])[n] : 0;
    const fy = (jet ? 55 + lift + (back ? -1 : 1) : 55) - flex;
    const kneeX = Math.round((footX + hx) / 2) + 3;
    const kneeY = Math.round((cy + 8 + fy) / 2);
    line(hx, cy + 6, kneeX, kneeY, 'k', 3);
    line(kneeX, kneeY, footX, fy - 1, 'k', 3);
    line(hx, cy + 6, kneeX, kneeY, back ? 'q' : 'n', 2);
    line(kneeX, kneeY, footX, fy - 1, back ? 'n' : 'b', 2);
    line(kneeX + 1, kneeY, footX + 1, fy - 1, back ? 'b' : 'p');
    rivet(kneeX - 1, kneeY, true);
    if (jet) {
      const size = [0, 0, 3, 7, 10, 12][n] - (back ? 1 : 0);
      ellipse(footX, fy + 2, 3, 2, 'r');
      for (let i = 1; i <= size; i++) {
        const w = Math.min(3, Math.floor((size - i) / 3));
        const trail = footX + (i > 5 ? ((i + n) % 3) - 1 : 0);
        row(trail - w, trail + w, fy + 3 + i, i < size * 0.5 ? 'a' : 'o');
        if (i < size * 0.7) dot(trail, fy + 3 + i, 'w');
      }
    }
    plate(footX - 5, fy - 3, 13, 8, 'k', 2);
    plate(footX - 4, fy - 2, 11, 5, back ? 'n' : 'd');
    plate(footX - 3, fy - 2, 8, 3, back ? 'b' : 'z');
    row(footX - 3, footX + 3, fy - 2, back ? 'g' : 'c');
    rect(footX - 3, fy, 3, 2, back ? 'r' : 'f');
    dot(footX - 2, fy, back ? 'o' : 'a');
    rect(footX + 3, fy, 3, 2, back ? 'g' : 'v');
    row(footX - 4, footX + 5, fy + 3, 'q');
  }
  leg(true);
  leg(false);
  // Far arm and the retractable welding torch.
  const reach = torch ? [0, 2, 6, 9, 10, 3][n] : 0;
  const farX = 39 + reach - (walking ? Math.round(walk * 0.6) : 0);
  const farY = cy + (torch ? [7, 3, 0, -1, 0, 4][n] : jet ? -4 : 5);
  line(cx + 5, cy - 2, farX, farY, 'k', 3);
  line(cx + 5, cy - 2, farX, farY, 'n', 2);
  line(cx + 6, cy - 3, farX, farY - 1, 'g');
  plate(farX - 3, farY - 3, 8, 8, 'k', 2);
  plate(farX - 2, farY - 2, 6, 5, 'r');
  rect(farX - 1, farY - 2, 4, 3, 'f');
  row(farX, farX + 2, farY - 2, 'o');
  if (torch) {
    plate(farX, farY - 3, 6, 6, 'k');
    rect(farX + 1, farY - 2, 4, 4, 'b');
    rect(farX + 3, farY - 2, 2, 4, 'z');
    row(farX + 1, farX + 4, farY - 2, 'v');
    rect(farX + 5, farY - 1, 4, 2, 'k');
    row(farX + 5, farX + 7, farY - 1, 'm');
    if (n >= 2 && n <= 4) {
      const u = farX + 8;
      spark(u, farY - 1, n === 3 ? 4 : 2, 'l');
      spark(u - 2, farY - 4, 1, 'i');
      line(u + 1, farY - 4, u + 3, farY - 7, 'y');
      line(u + 1, farY + 3, u + 2, farY + 5, 'o');
      dot(u + 4, farY + 8, 'a');
      dot(u - 3, farY + 6, 'y');
      dot(u - 5, farY - 8, 'i');
    }
  }
  // Copper boiler, undercarriage, slatted vents and charge gauge.
  plate(cx - 11, cy - 6, 23, 17, 'k', 4);
  plate(cx - 10, cy - 5, 21, 14, 'q', 3);
  plate(cx - 7, cy - 5, 17, 12, 'n', 2);
  plate(cx - 5, cy - 5, 13, 11, 't', 2);
  plate(cx - 4, cy - 6, 11, 9, 'm', 2);
  row(cx - 3, cx + 5, cy - 4, 'l');
  rect(cx - 2, cy - 2, 9, 4, 'k');
  for (let i = 0; i < 3; i++)
    rect(cx - 1 + 3 * i, cy - 1, 2, 2, i === 2 && n % 3 === 0 ? 't' : 'l');
  rect(cx - 4, cy + 4, 9, 2, 'u');
  rect(cx - 3, cy + 4, 7, 1, 'p');
  rect(cx - 5, cy + 8, 12, 2, 'k');
  dot(cx + 5, cy + 8, 'a');
  plate(cx - 16, cy - 9, 8, 16, 'k', 2);
  plate(cx - 15, cy - 8, 6, 14, 'u');
  rect(cx - 14, cy - 7, 3, 11, 'm');
  rect(cx - 14, cy - 6, 1, 8, 'l');
  row(cx - 15, cx - 10, cy - 4, 'n');
  row(cx - 15, cx - 10, cy + 1, 'n');
  // Rounded enamel helmet, shaded down to the ribbed neck flange.
  const hx = cx + (torch && n < 3 ? -1 : 0),
    hy = 21 + lift + (jet ? 2 : 0);
  const aerial = hx - 6 + [0, -2, -1, 0, 1, 0][n];
  const tip = Math.max(3, hy - 13);
  line(hx - 4, hy - 6, aerial, tip, 'k', 1);
  line(hx - 4, hy - 6, aerial, tip, 'g');
  ellipse(aerial, tip, 2, 2, 'r');
  rect(aerial - 1, tip - 1, 3, 3, n % 3 ? 'a' : 'o');
  dot(aerial - 1, tip - 1, 'y');
  ellipse(hx, hy, 14, 11, 'k');
  ellipse(hx, hy, 13, 10, 'd');
  ellipse(hx, hy - 1, 13, 9, 'z');
  ellipse(hx + 1, hy - 2, 12, 8, 'v');
  ellipse(hx + 1, hy - 4, 10, 6, 'c');
  row(hx - 5, hx + 3, hy - 9, 'w');
  row(hx - 7, hx - 2, hy - 8, 'w');
  line(hx - 2, hy - 10, hx - 6, hy - 6, 'f', 1);
  line(hx - 1, hy - 10, hx - 5, hy - 6, 'a');
  rect(hx - 7, hy - 5, 2, 2, 'f');
  row(hx - 7, hx + 8, hy + 9, 'r');
  row(hx - 6, hx + 7, hy + 10, 'f');
  row(hx - 3, hx + 5, hy + 10, 'o');
  // Bevelled glass, glare and separately lit optics.
  plate(hx - 5, hy - 6, 21, 14, 'k', 4);
  plate(hx - 4, hy - 5, 19, 12, 't', 3);
  plate(hx - 3, hy - 4, 17, 10, 'u', 2);
  plate(hx - 2, hy - 3, 15, 8, 'k', 2);
  row(hx, hx + 8, hy - 5, 'm');
  row(hx, hx + 3, hy - 5, 'i');
  row(hx + 4, hx + 10, hy + 5, 'm');
  dot(hx + 11, hy + 4, 'l');
  for (const eye of [hx + 2, hx + 9]) {
    if (blink) {
      row(eye - 1, eye + 1, hy + 2, 'l');
      continue;
    }
    const glow = torch && n >= 2 && n <= 4;
    plate(eye - 2, hy - 2, 5, 7, 'u');
    rect(eye - 1, hy - 1, 3, 5, glow ? 'a' : 'l');
    rect(eye - 1, hy - 1, 2, 4, glow ? 'y' : 'i');
    dot(eye - 1, hy - 1, 'w');
  }
  ellipse(hx - 10, hy + 2, 5, 5, 'k');
  ellipse(hx - 10, hy + 2, 4, 4, 'r');
  ellipse(hx - 10, hy + 1, 4, 3, 'o');
  row(hx - 12, hx - 9, hy - 1, 'a');
  rivet(hx - 10, hy + 2, true);
  rect(hx - 13, hy + 5, 3, 2, 'q');
  dot(hx - 12, hy + 5, 'g');
  // Foreground arm. Shoulder, pin and knuckles have independent contours.
  const handX = cx - 9 + (walking ? -walk : torch ? -3 : jet ? -5 : 0);
  const handY = cy + 7 - (jet ? 8 : walking ? Math.abs(walk) >> 1 : n % 3 === 1 ? 1 : 0);
  const shoulder = cx - 8;
  line(shoulder, cy - 1, handX, handY, 'k', 3);
  line(shoulder, cy, handX, handY, 'n', 2);
  line(shoulder - 1, cy, handX - 1, handY, 'p');
  ellipse(shoulder, cy - 1, 5, 5, 'k');
  ellipse(shoulder, cy - 1, 4, 4, 'r');
  ellipse(shoulder, cy - 2, 4, 3, 'f');
  row(shoulder - 2, shoulder + 2, cy - 4, 'a');
  row(shoulder - 3, shoulder, cy - 3, 'o');
  rivet(shoulder, cy - 1);
  plate(handX - 4, handY - 2, 10, 9, 'k', 2);
  plate(handX - 3, handY - 1, 8, 7, 'r');
  plate(handX - 3, handY - 1, 7, 5, 'f');
  rect(handX - 2, handY, 5, 3, 'o');
  row(handX - 2, handX + 1, handY, 'a');
  for (const i of [-2, 0, 2]) {
    dot(handX + i, handY + 3, 'r');
    dot(handX + i, handY + 4, 'o');
  }
  rect(handX + 3, handY, 3, 3, 'r');
  rect(handX + 4, handY, 2, 2, 'a');
  if (walking && n % 3 !== 0) {
    dot(12, 56, 'b');
    row(8, 10, 57, 'g');
    dot(6, 54, 'p');
  }
  if (!booster && n === 2) spark(hx + 13, hy - 8, 1, 'y');
  return out.map((row) => row.join(''));
}
export function keeper() {
  const rows = [];
  for (let a = 0; a < 4; a++) {
    const sheet = Array.from({ length: 6 }, (_, n) => cel(a, n));
    for (let y = 0; y < side; y++) rows.push(sheet.map((frame) => frame[y]).join(''));
  }
  return { palette, sprites: [{ name: 'rivet', rows }] };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const destination = process.argv[2];
  if (!destination) throw Error('Pass a fresh JSON asset name');
  const text = JSON.stringify(keeper(), null, 2) + '\n';
  await writeFile(destination, text, { flag: 'wx' });
  if ((await readFile(destination, 'utf8')) !== text) throw Error('Artwork did not round-trip');
}
