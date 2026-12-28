// Reproducible Rivet exchange fixture for headless engine checks.
import { readFile, writeFile } from 'node:fs/promises';
import { keeper } from '../scripts/keeper.mjs';
import { gridSheet } from '../src/motion.ts';
import { demoCuts } from '../src/cuts.ts';
import { godotZip } from '../src/godot.ts';
import { encodeRgba } from '../src/rgba.ts';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function fixture() {
  const {
    palette,
    sprites: [{ rows }],
  } = keeper();
  const data = new Uint8Array(rows.length * rows[0].length * 4);
  let p = 0;
  for (const row of rows) {
    for (const c of row) {
      if (c !== '.') data.set(Buffer.from(palette[c] + 'ff', 'hex'), p);
      p += 4;
    }
  }
  const sheet = gridSheet(rows[0].length, rows.length, 6, 4);
  const png = await encodeRgba(sheet.w, sheet.h, data);
  return { sheet, data, png, zip: await godotZip(sheet, png, demoCuts()) };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) throw Error('Provide a fresh output ZIP path.');
  const sample = await fixture();
  await writeFile(target, sample.zip, { flag: 'wx' });
  if (!(await readFile(target)).equals(sample.zip)) throw Error('Write mismatch.');
}
