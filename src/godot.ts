import { readSheet, pngSize, type Frame, type Sheet } from './pack.ts';
import { zipFiles } from './zip.ts';
import { spriteLibrary, type Cut } from './cuts.ts';
import { spriteFrames, type Clip } from './motion.ts';

const encoder = new TextEncoder();

// Asset names need to survive a repack and case folding on Windows. The readable
// part never contains path separators. The suffix uses the unmodified UTF-8 name.
export async function resourceName(name: string) {
  const stem =
    name
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase()
      .slice(0, 28)
      .replace(/-$/, '') || 'sprite';
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(name)));
  const suffix = Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
  return 'af-' + stem + '-' + suffix + '.tres';
}

function resource(f: Frame) {
  // Only validated integer coordinates may enter the Godot text resource.
  return (
    '[gd_resource type="AtlasTexture" load_steps=2 format=3]\n\n' +
    '[ext_resource type="Texture2D" path="atlas.png" id="1_sheet"]\n\n' +
    '[resource]\natlas = ExtResource("1_sheet")\n' +
    'region = Rect2(' +
    [f.x, f.y, f.w, f.h].join(', ') +
    ')\nfilter_clip = true\n'
  );
}

export async function godotZip(sheet: Sheet, pixels: Uint8Array, clip?: Clip | Cut[]) {
  const size = pngSize(pixels);
  const { format, w, h, gap, extrude, frames } = readSheet(sheet, size.w, size.h);
  const layout = {
    format,
    w,
    h,
    gap,
    extrude,
    frames: frames.map(({ name, x, y, w, h }) => ({ name, x, y, w, h })),
  };
  const items = await Promise.all(
    layout.frames.map(async (f) => ({
      name: await resourceName(f.name),
      bytes: encoder.encode(resource(f)),
    })),
  );
  if (clip) {
    const paths = items.map((item) => item.name);
    const text = Array.isArray(clip) ? spriteLibrary(paths, clip) : spriteFrames(paths, clip);
    items.push({ name: 'motion.tres', bytes: encoder.encode(text) });
  }
  return zipFiles([
    { name: 'atlas.png', bytes: pixels },
    { name: 'atlas.json', bytes: encoder.encode(JSON.stringify(layout, null, 2)) },
    ...items,
  ]);
}
