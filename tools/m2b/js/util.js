// Low-level codecs shared by the BloxdTools Schematic Converter.
// Everything here is dependency-free and runs in browsers and Node alike.

// ---------- unsigned LEB128 varints (Sponge .schem BlockData + Bloxd chunk RLE) ----------

export function encodeVarint(value, out = []) {
  do {
    let b = value & 0x7f;
    value >>>= 7;
    if (value) b |= 0x80;
    out.push(b);
  } while (value);
  return out;
}

export function makeVarintReader(bytes, start = 0) {
  let i = start;
  return {
    get pos() { return i; },
    read() {
      let shift = 0, value = 0;
      for (;;) {
        if (i >= bytes.length) throw new Error('Unexpected end of varint data');
        const b = bytes[i++];
        value |= (b & 0x7f) << shift;
        shift += 7;
        if ((b & 0x80) !== 0x80) break;
      }
      return value >>> 0;
    },
  };
}

export function decodeVarintArray(bytes) {
  const reader = makeVarintReader(bytes);
  const out = [];
  while (reader.pos < bytes.length) out.push(reader.read());
  return out;
}

// ---------- Bloxd chunk RLE: repeating [amount, id] varint pairs ----------

export function rleDecode(bytes) {
  const reader = makeVarintReader(bytes);
  const out = [];
  while (reader.pos < bytes.length) {
    const amount = reader.read();
    const id = reader.read();
    for (let i = 0; i < amount; i++) out.push(id);
  }
  return out;
}

// Canonical run encoding: [amount, id] pairs, amount ascending by id group.
export function rleEncode(blocks) {
  const out = [];
  if (blocks.length === 0) return new Uint8Array(out);
  let currId = blocks[0];
  let currAmt = 1;
  for (let i = 1; i <= blocks.length; i++) {
    const id = blocks[i];
    if (id === currId) {
      currAmt++;
    } else {
      encodeVarint(currAmt, out);
      encodeVarint(currId, out);
      currAmt = 1;
      currId = id;
    }
  }
  return new Uint8Array(out);
}

// ---------- Avro zigzag ints ----------

export function zigzagEncode(n) {
  return (n << 1) ^ (n >> 31);
}

export function writeZigzag(n, out) {
  let v = zigzagEncode(n) >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
}

export function readZigzag(reader) {
  let shift = 0, value = 0;
  for (;;) {
    const b = reader.u8();
    value |= (b & 0x7f) << shift;
    shift += 7;
    if ((b & 0x80) !== 0x80) break;
  }
  return (value >>> 1) ^ -(value & 1);
}

// ---------- gzip / zlib sniffing ----------

export function sniffCompression(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return 'gzip';
  if (bytes.length >= 2 && bytes[0] === 0x78) return 'deflate';
  return 'store';
}

export async function decompress(bytes) {
  const kind = sniffCompression(bytes);
  if (kind === 'store') return bytes;
  const ds = new DecompressionStream(kind);
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// ---------- CRC32 + minimal ZIP writer (stored entries) ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Build a ZIP archive from [{ name, data: Uint8Array }] using stored (uncompressed)
 * entries — schematic files are already run-length/avro compressed.
 */
export function makeZip(entries) {
  const encoder = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBytes = encoder.encode(name);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);      // version needed
    dv.setUint16(6, 0x0800, true);  // UTF-8 names
    dv.setUint16(8, 0, true);       // stored
    dv.setUint16(10, 0, true);      // time
    dv.setUint16(12, 0x2821, true); // date (fixed: 2000-01-01)
    dv.setUint32(14, crc, true);
    dv.setUint32(18, data.length, true);
    dv.setUint32(22, data.length, true);
    dv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    chunks.push(local, data);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cd.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint16(12, 0, true);
    cdv.setUint16(14, 0x2821, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, data.length, true);
    cdv.setUint32(24, data.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);

    offset += local.length + data.length;
  }

  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...chunks, ...central, eocd], { type: 'application/zip' });
}

// ---------- download helper ----------

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
