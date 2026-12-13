import { pngSize, type Frame } from './pack.ts';
import { crc32 } from './zip.ts';

// Keep unassociated colour bytes out of the preview canvas during import,
// packing and export. PNG filter definitions: https://www.w3.org/TR/png-3/
type Bytes = Uint8Array<ArrayBuffer>;
const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
function paeth(left: number, above: number, diagonal: number) {
  const horizontal = Math.abs(above - diagonal);
  const vertical = Math.abs(left - diagonal);
  const corner = Math.abs(left + above - 2 * diagonal);
  if (horizontal <= vertical && horizontal <= corner) return left;
  return vertical <= corner ? above : diagonal;
}
function concat(parts: Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((size, p) => size + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    all.set(p, offset);
    offset += p.length;
  }
  return all;
}

async function inflate(chunks: Uint8Array[], length: number) {
  const stream = new Blob([concat(chunks)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  const reader = stream.getReader();
  const result = new Uint8Array(length);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > length) {
        await reader.cancel();
        throw Error('png');
      }
      result.set(value, offset);
      offset += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== length) throw Error('png');
  return result;
}

// The browser has already decoded and checked this PNG. Other PNG formats
// (including interlaced and indexed images) use the platform decoder.
export async function rgba8(bytes: Uint8Array): Promise<Bytes | null> {
  const { w, h } = pngSize(bytes);
  if (bytes.length > 18 * 1024 * 1024) throw Error('png');
  if (
    bytes[24] !== 8 ||
    bytes[25] !== 6 ||
    bytes[26] !== 0 ||
    bytes[27] !== 0 ||
    bytes[28] !== 0 ||
    typeof DecompressionStream === 'undefined'
  )
    return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Uint8Array[] = [];
  let end = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const len = view.getUint32(offset);
    const stop = offset + 8 + len;
    if (stop + 4 > bytes.length) throw Error('png');
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (offset === 8 && len !== 13) throw Error('png');
    if (type === 'acTL' || type === 'iCCP') return null;
    if (type === 'IDAT' || type === 'IHDR' || type === 'IEND') {
      if (crc32(bytes.subarray(offset + 4, stop)) !== view.getUint32(stop)) throw Error('png');
    }
    if (type === 'IDAT' && len > 0) chunks.push(bytes.subarray(offset + 8, stop));
    if (type === 'IEND') {
      end = len === 0;
      break;
    }
    offset = stop + 4;
  }
  if (!end || !chunks.length) throw Error('png');
  const stride = w * 4;
  const encoded = await inflate(chunks, (stride + 1) * h);
  const pixels = new Uint8Array(stride * h);
  let source = 0,
    dest = 0;
  for (let y = 0; y < h; y++) {
    const mode = encoded[source++];
    if (mode > 4) throw Error('png');
    for (let i = 0; i < stride; i++) {
      const left = i < 4 ? 0 : pixels[dest - 4];
      const above = y === 0 ? 0 : pixels[dest - stride];
      const diagonal = i < 4 || y === 0 ? 0 : pixels[dest - stride - 4];
      let prediction = 0;
      if (mode === 1) prediction = left;
      if (mode === 2) prediction = above;
      if (mode === 3) prediction = (left + above) >>> 1;
      if (mode === 4) prediction = paeth(left, above, diagonal);
      pixels[dest++] = encoded[source++] + prediction;
    }
  }
  return pixels;
}

function chunk(tag: string, bytes: Uint8Array) {
  const result = new Uint8Array(bytes.length + 12);
  const view = new DataView(result.buffer);
  view.setUint32(0, bytes.length);
  result.set(new TextEncoder().encode(tag), 4);
  result.set(bytes, 8);
  view.setUint32(bytes.length + 8, crc32(result.subarray(4, bytes.length + 8)));
  return result;
}

export async function encodeRgba(w: number, h: number, pixels: Uint8Array) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 1 ||
    h < 1 ||
    w > 2048 ||
    h > 2048 ||
    pixels.length !== w * h * 4
  )
    throw Error('dimensions');
  const header = new Uint8Array(13);
  const size = new DataView(header.buffer);
  size.setUint32(0, w);
  size.setUint32(4, h);
  header[8] = 8;
  header[9] = 6;
  const stride = w * 4;
  const filtered = new Uint8Array((stride + 1) * h);
  let target = 0;
  for (let y = 0; y < h; y++) {
    filtered[target++] = 1;
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      filtered[target++] = pixels[i] - (x < 4 ? 0 : pixels[i - 4]);
    }
  }
  const stream = new Blob([filtered]).stream().pipeThrough(new CompressionStream('deflate'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  return concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', compressed),
    chunk('IEND', new Uint8Array()),
  ]);
}

// Both views use the same byte order. A whole pixel is copied in one operation.
export function paint(target: Bytes, width: number, frame: Frame, source: Bytes, gap: number) {
  const dst = new Uint32Array(target.buffer, target.byteOffset, target.byteLength / 4);
  const src = new Uint32Array(source.buffer, source.byteOffset, source.byteLength / 4);
  const { x, y, w, h } = frame;
  for (let j = -gap; j < h + gap; j++) {
    const row = (y + j) * width + x;
    const i = Math.max(0, Math.min(h - 1, j)) * w;
    dst.set(src.subarray(i, i + w), row);
    if (gap) {
      dst.fill(src[i], row - gap, row);
      dst.fill(src[i + w - 1], row + w, row + w + gap);
    }
  }
}
export function crop(sheet: Bytes, width: number, frame: Frame) {
  const { x, y, w, h } = frame,
    pixels = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    const row = ((y + j) * width + x) * 4;
    pixels.set(sheet.subarray(row, row + w * 4), j * w * 4);
  }
  return pixels;
}
