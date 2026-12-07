// Minimal big-endian NBT reader/writer covering exactly what the schematic
// formats need (Sponge .schem, MCEdit .schematic, Litematica .litematic).

export const TAG = {
  End: 0, Byte: 1, Short: 2, Int: 3, Long: 4, Float: 5, Double: 6,
  ByteArray: 7, String: 8, List: 9, Compound: 10, IntArray: 11, LongArray: 12,
};

const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();

// ---------------- reader ----------------

class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.i = 0;
  }
  u8() { return this.bytes[this.i++]; }
  i8() { return this.view.getInt8(this.i++); }
  i16() { const v = this.view.getInt16(this.i); this.i += 2; return v; }
  u16() { const v = this.view.getUint16(this.i); this.i += 2; return v; }
  i32() { const v = this.view.getInt32(this.i); this.i += 4; return v; }
  i64() { const v = this.view.getBigInt64(this.i); this.i += 8; return v; }
  f32() { const v = this.view.getFloat32(this.i); this.i += 4; return v; }
  f64() { const v = this.view.getFloat64(this.i); this.i += 8; return v; }
  str() {
    const len = this.u16();
    const s = textDecoder.decode(this.bytes.subarray(this.i, this.i + len));
    this.i += len;
    return s;
  }
  raw(n) {
    const b = this.bytes.subarray(this.i, this.i + n);
    this.i += n;
    return b;
  }
}

function readPayload(r, type) {
  switch (type) {
    case TAG.End: return null;
    case TAG.Byte: return r.i8();
    case TAG.Short: return r.i16();
    case TAG.Int: return r.i32();
    case TAG.Long: return r.i64();
    case TAG.Float: return r.f32();
    case TAG.Double: return r.f64();
    case TAG.ByteArray: { const n = r.i32(); return r.raw(n).slice(); }
    case TAG.String: return r.str();
    case TAG.List: {
      const et = r.u8();
      const n = r.i32();
      const out = [];
      for (let i = 0; i < n; i++) out.push(readPayload(r, et));
      return out;
    }
    case TAG.Compound: {
      const out = {};
      for (;;) {
        const t = r.u8();
        if (t === TAG.End) break;
        const name = r.str();
        out[name] = readPayload(r, t);
      }
      return out;
    }
    case TAG.IntArray: { const n = r.i32(); const out = []; for (let i = 0; i < n; i++) out.push(r.i32()); return out; }
    case TAG.LongArray: { const n = r.i32(); const out = []; for (let i = 0; i < n; i++) out.push(r.i64()); return out; }
    default: throw new Error(`Unknown NBT tag type ${type}`);
  }
}

/**
 * Parse an uncompressed big-endian NBT buffer.
 * Returns { name, value } for the root compound. Compound values are plain
 * objects (insertion order preserved); LongArray values are BigInt[].
 */
export function parseNBT(bytes) {
  const r = new Reader(bytes);
  const type = r.u8();
  if (type !== TAG.Compound) throw new Error('NBT root must be a compound');
  const name = r.str();
  const value = readPayload(r, TAG.Compound);
  return { name, value, consumed: r.i };
}

// ---------------- writer ----------------

function pushStr(out, s) {
  const b = textEncoder.encode(s);
  out.push((b.length >> 8) & 0xff, b.length & 0xff, ...b);
}
function pushI32(out, v) {
  out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}
function pushI64(out, v) {
  let b = BigInt.asUintN(64, BigInt(v));
  for (let i = 7; i >= 0; i--) out.push(Number((b >> BigInt(i * 8)) & 0xffn));
}

/**
 * Tag descriptors for the writer:
 *   T.int(v) T.short(v) T.long(v) T.string(v) T.byteArray(arr)
 *   T.compound(name, obj) — obj maps name -> descriptor (for nested use as value)
 *   T.compoundVal(obj)    — compound used as a value inside another compound
 *   T.list(type, values)  — type is a tag id, values are raw payloads
 *   T.listCompound(values) — list of compounds; values are plain objects
 *   T.emptyList(type)      — zero-length typed list
 *   T.longArray(values)
 * Each descriptor is { type, write(out) }.
 */
export const T = {
  byte: (v) => ({ type: TAG.Byte, write: (o) => o.push(v & 0xff) }),
  short: (v) => ({ type: TAG.Short, write: (o) => { o.push((v >> 8) & 0xff, v & 0xff); } }),
  int: (v) => ({ type: TAG.Int, write: (o) => pushI32(o, v) }),
  long: (v) => ({ type: TAG.Long, write: (o) => pushI64(o, v) }),
  string: (v) => ({ type: TAG.String, write: (o) => pushStr(o, v) }),
  byteArray: (arr) => ({
    type: TAG.ByteArray,
    write: (o) => { pushI32(o, arr.length); for (const b of arr) o.push(b & 0xff); },
  }),
  compoundVal: (obj) => ({ type: TAG.Compound, write: (o) => writeCompoundBody(o, obj) }),
  compound: (name, obj) => ({ _name: name, ...T.compoundVal(obj) }),
  list: (type, values) => ({
    type: TAG.List,
    write: (o) => {
      o.push(type & 0xff);
      pushI32(o, values.length);
      for (const v of values) v.write(o);
    },
  }),
  listCompound: (values) => ({
    type: TAG.List,
    write: (o) => {
      o.push(TAG.Compound);
      pushI32(o, values.length);
      for (const v of values) writeCompoundBody(o, v);
    },
  }),
  emptyList: (type) => ({ type: TAG.List, write: (o) => { o.push(type & 0xff); pushI32(o, 0); } }),
  longArray: (values) => ({
    type: TAG.LongArray,
    write: (o) => { pushI32(o, values.length); for (const v of values) pushI64(o, v); },
  }),
};

function writeCompoundBody(out, obj) {
  for (const [name, desc] of Object.entries(obj)) {
    out.push(desc.type & 0xff);
    pushStr(out, name);
    desc.write(out);
  }
  out.push(TAG.End);
}

/** Serialize a named root compound: { name, value: { field: descriptor } } → Uint8Array */
export function writeNBT(root) {
  const out = [];
  out.push(TAG.Compound);
  pushStr(out, root.name ?? '');
  writeCompoundBody(out, root.value);
  return new Uint8Array(out);
}
