// glb.js: write and read binary glTF (GLB) with no dependencies.

const ALIGN = (n) => (n + 3) & ~3;

// sRGB 0..1 -> linear, for glTF colour factors.
export const linear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const hexToLinear = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => linear(v / 255));

// A small builder: add typed arrays as accessors, then build a GLB buffer.
export class GlbBuilder {
  constructor() { this.json = { asset: { version: '2.0', generator: 'claygen' }, buffers: [], bufferViews: [], accessors: [] }; this.chunks = []; this.length = 0; }
  accessor(array, type, { target, min, max, normalized } = {}) {
    const componentType = array instanceof Float32Array ? 5126 : array instanceof Uint32Array ? 5125 : array instanceof Uint16Array ? 5123 : 5121;
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const offset = this.length;
    this.chunks.push(bytes);
    const padBytes = ALIGN(bytes.length) - bytes.length;
    if (padBytes) this.chunks.push(Buffer.alloc(padBytes));
    this.length += bytes.length + padBytes;
    this.json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target ? { target } : {}) });
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const acc = { bufferView: this.json.bufferViews.length - 1, componentType, count: array.length / n, type };
    if (min) acc.min = min; if (max) acc.max = max; if (normalized) acc.normalized = true;
    this.json.accessors.push(acc);
    return this.json.accessors.length - 1;
  }
  build() {
    this.json.buffers = [{ byteLength: this.length }];
    const json = Buffer.from(JSON.stringify(this.json));
    const jsonPad = ALIGN(json.length) - json.length;
    const jsonChunk = Buffer.concat([json, Buffer.alloc(jsonPad, 0x20)]);
    const bin = Buffer.concat(this.chunks);
    const header = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
    header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + bin.length, 8);
    jh.writeUInt32LE(jsonChunk.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
    bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
    return Buffer.concat([header, jh, jsonChunk, bh, bin]);
  }
}

export function minMax(positions) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], positions[i + k]); mx[k] = Math.max(mx[k], positions[i + k]); }
  return { min: mn, max: mx };
}

// Read a GLB: { json, bin, accessor(i) -> typed array }.
export function readGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB file');
  const jl = buf.readUInt32LE(12), json = JSON.parse(buf.slice(20, 20 + jl).toString());
  const bin = buf.length > 20 + jl + 8 ? buf.slice(20 + jl + 8, 20 + jl + 8 + buf.readUInt32LE(20 + jl)) : Buffer.alloc(0);
  const accessor = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type];
    const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType];
    const off = (v.byteOffset || 0) + (a.byteOffset || 0);
    return new T(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + a.count * n * T.BYTES_PER_ELEMENT));
  };
  return { json, bin, accessor };
}

// Euler angles (radians, XYZ order, as three.js uses) -> quaternion [x, y, z, w].
export function quat([x, y, z]) {
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2), s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}
