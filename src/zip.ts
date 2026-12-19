// A deliberately small ZIP writer. Input is a PNG and a few KiB of text.
// Store each file without compression, never use a subdirectory or Zip64.
const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});
export function crc32(bytes: Uint8Array) {
  let n = 0xffffffff;
  for (const byte of bytes) n = table[(n ^ byte) & 255] ^ (n >>> 8);
  return ~n >>> 0;
}
type Entry = { name: string; bytes: Uint8Array };

export function zipFiles(files: Entry[]) {
  if (files.length < 1 || files.length > 131) throw Error('count');
  const names = new Set<string>();
  let total = 22;
  for (const { name, bytes } of files) {
    if (
      !/^(atlas\.png|atlas\.json|motion\.tres|af-[a-z0-9-]{1,28}-[0-9a-f]{16}\.tres)$/.test(name) ||
      names.has(name)
    )
      throw Error('name');
    names.add(name);
    total += 30 + 46 + name.length * 2 + bytes.length;
  }
  if (total > 20 * 1024 * 1024) throw Error('area');
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const output = new Uint8Array(total),
    view = new DataView(output.buffer);
  let cursor = 0;
  function u16(n: number) {
    view.setUint16(cursor, n, true);
    cursor += 2;
  }
  function u32(n: number) {
    view.setUint32(cursor, n, true);
    cursor += 4;
  }
  function write(data: Uint8Array) {
    output.set(data, cursor);
    cursor += data.length;
  }
  const encoder = new TextEncoder();
  const records = files.map(({ name, bytes }) => {
    const offset = cursor,
      filename = encoder.encode(name),
      checksum = crc32(bytes);
    const header = () => {
      u16(20);
      u16(0);
      u16(0);
      u16(time);
      u16(date);
      u32(checksum);
      u32(bytes.length);
      u32(bytes.length);
      u16(filename.length);
      u16(0);
    };
    u32(0x04034b50);
    header();
    write(filename);
    write(bytes);
    return { offset, filename, header };
  });
  const start = cursor;
  for (const { offset, filename, header } of records) {
    u32(0x02014b50);
    u16(20);
    header();
    u16(0);
    u16(0);
    u16(0);
    u32(0);
    u32(offset);
    write(filename);
  }
  const length = cursor - start;
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(files.length);
  u16(files.length);
  u32(length);
  u32(start);
  u16(0);
  if (cursor !== total) throw Error('zip');
  return output;
}
