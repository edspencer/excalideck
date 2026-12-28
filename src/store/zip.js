// Just enough of the zip format for a deck: write files, and read them back from any ordinary zip. It uses the
// platform's own deflate (every current browser, and Node), so it needs no library. No zip64, no encryption.

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export function crc32(bytes) { let c = ~0; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; }

const enc = new TextEncoder();
const deflate = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
/** Inflate, giving up as soon as there's more than the zip said: a tiny file can unpack to an enormous one. */
async function inflate(bytes, size) {
  const out = new Uint8Array(size), r = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  let n = 0;
  for (;;) {
    const { value, done } = await r.read();
    if (done) break;
    if (n + value.length > size) { await r.cancel().catch(() => {}); throw new Error("it's damaged"); }
    out.set(value, n); n += value.length;
  }
  if (n !== size) throw new Error("it's damaged");
  return out;
}

/** A zip of `files`: [{ path, bytes }], with `bytes` a Uint8Array or a string. Resolves to a Blob. */
export async function zip(files, when = new Date()) {
  const y = Math.max(1980, when.getFullYear());
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1), date = ((y - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts = [], dir = []; let at = 0;
  for (const f of files) {
    const raw = typeof f.bytes === "string" ? enc.encode(f.bytes) : f.bytes, small = await deflate(raw), packed = small.length < raw.length;
    const body = packed ? small : raw, name = enc.encode(f.path);
    const head = new DataView(new ArrayBuffer(26)); // the 26 bytes a file's own header and its line in the directory share
    [[0, 20], [2, 0x800], [4, packed ? 8 : 0], [6, time], [8, date], [22, name.length]].forEach(([o, v]) => head.setUint16(o, v, true)); // 0x800: names are UTF-8
    [[10, crc32(raw)], [14, body.length], [18, raw.length]].forEach(([o, v]) => head.setUint32(o, v, true));
    parts.push(u32(0x04034b50), head.buffer, name, body);
    dir.push(u32(0x02014b50), u16(20), head.buffer, new Uint8Array(10), u32(at), name);
    at += 30 + name.length + body.length;
  }
  const size = dir.reduce((n, p) => n + p.byteLength, 0);
  return new Blob([...parts, ...dir, u32(0x06054b50), u32(0), u16(files.length), u16(files.length), u32(size), u32(at), u16(0)], { type: "application/zip" });
}
const u16 = (v) => { const d = new DataView(new ArrayBuffer(2)); d.setUint16(0, v, true); return d.buffer; };
const u32 = (v) => { const d = new DataView(new ArrayBuffer(4)); d.setUint32(0, v, true); return d.buffer; };

/**
 * The files in a zip, as [{ path, bytes }]. `want(path)` says which to unpack. Throws if it isn't a zip, is damaged, or
 * unpacks to more than `limit` bytes in all.
 */
export async function unzip(blob, { want = () => true, limit = 500 * 1024 * 1024 } = {}) {
  const all = new Uint8Array(await blob.arrayBuffer()), v = new DataView(all.buffer), out = [];
  let end = all.length - 22;
  while (end >= 0 && end > all.length - 66000 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error("it isn't a zip file");
  try {
    let at = v.getUint32(end + 16, true), total = 0;
    for (let n = v.getUint16(end + 10, true); n > 0; n--) {
      if (v.getUint32(at, true) !== 0x02014b50) throw new Error("it's damaged");
      const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
      const nameLen = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true);
      const path = new TextDecoder().decode(all.subarray(at + 46, at + 46 + nameLen));
      at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      if (path.endsWith("/") || !want(path)) continue;
      if (flags & 1) throw new Error("it has a password");
      if (method !== 0 && method !== 8) throw new Error("it's packed in a way this can't read");
      if ((total += size) > limit) throw new Error("it's too big");
      const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), body = all.subarray(start, start + packed);
      const bytes = method === 8 ? await inflate(body, size) : body.slice();
      if (bytes.length !== size || crc32(bytes) !== crc) throw new Error("it's damaged");
      out.push({ path, bytes });
    }
  } catch (e) { throw e instanceof RangeError || e instanceof TypeError ? new Error("it's damaged") : e; } // it points outside itself, or won't inflate
  return out;
}
