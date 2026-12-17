// Hand-made unit models and textures for the synthetic page (no BAR content):
// S3O files of boxes and DDS textures, built byte by byte as the formats lay
// them out (Recoil's s3o.h; the DDS header), so the page's whole model path
// runs on them: asset channel, readers, upload, shading.
//
// The textures follow BAR's convention (see MODEL_SHADER): tex1's alpha is the
// team colour mask (its left half here), tex2 is r self-illumination,
// g reflectivity, a alpha test.

const encoder = new TextEncoder();

class Writer {
  constructor() {
    this.bytes = [];
  }

  get length() {
    return this.bytes.length;
  }

  u32(...values) {
    for (const v of values)
      this.bytes.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24);
    return this;
  }

  f32(...values) {
    const view = new DataView(new ArrayBuffer(4));
    for (const v of values) {
      view.setFloat32(0, v, true);
      this.bytes.push(...new Uint8Array(view.buffer));
    }
    return this;
  }

  text(value) {
    this.bytes.push(...encoder.encode(value), 0);
    return this;
  }

  zeros(n) {
    for (let i = 0; i < n; i++) this.bytes.push(0);
    return this;
  }

  patch(at, other) {
    this.bytes.splice(at, other.bytes.length, ...other.bytes);
  }

  result() {
    return Uint8Array.from(this.bytes);
  }
}

// BAR keeps each vertex's ambient occlusion in the fraction of u * 16384 (see
// MODEL_SHADER): u moved by less than a texel so that fraction is ~1, unoccluded.
export function unoccluded(u) {
  return (Math.floor(u * 16384) + 0.999) / 16384;
}

// The 24 vertices (x y z nx ny nz u v) and 6 quads of a box from `min` to `max`,
// counter-clockwise seen from outside, its texture coordinates in [u0, u1].
export function boxGeometry(min, max, u0, u1) {
  // Per face: its normal, and the axes its corners walk along first (a) and
  // second (b), with e_a x e_b = normal, so the corners turn counter-clockwise.
  const faces = [
    [
      [1, 0, 0],
      [1, 2],
    ],
    [
      [-1, 0, 0],
      [2, 1],
    ],
    [
      [0, 1, 0],
      [2, 0],
    ],
    [
      [0, -1, 0],
      [0, 2],
    ],
    [
      [0, 0, 1],
      [0, 1],
    ],
    [
      [0, 0, -1],
      [1, 0],
    ],
  ];
  const vertices = [];
  const indices = [];
  for (const [normal, [a, b]] of faces) {
    const axis = normal.findIndex((n) => n !== 0);
    const side = normal[axis] > 0 ? max : min;
    const corners = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    const first = vertices.length;
    for (const [s, t] of corners) {
      const p = [0, 0, 0];
      p[axis] = side[axis];
      p[a] = s ? max[a] : min[a];
      p[b] = t ? max[b] : min[b];
      vertices.push([...p, ...normal, unoccluded(u0 + (u1 - u0) * s), t]);
    }
    indices.push(first, first + 1, first + 2, first + 3);
  }
  return { vertices, indices };
}

// pieces: [{name, offset, geometry, children: [...]}], quads.
function writePiece(out, piece) {
  const at = out.length;
  out.zeros(52);
  const name = out.length;
  out.text(piece.name);
  const vertexAt = out.length;
  for (const v of piece.geometry.vertices) out.f32(...v);
  const indexAt = out.length;
  out.u32(...piece.geometry.indices);
  const children = (piece.children ?? []).map((child) => writePiece(out, child));
  const tableAt = out.length;
  out.u32(...children);
  const header = new Writer()
    .u32(name, children.length, tableAt, piece.geometry.vertices.length, vertexAt, 0, 2)
    .u32(piece.geometry.indices.length, indexAt, 0)
    .f32(...piece.offset);
  out.patch(at, header);
  return at;
}

export function buildS3o({ root, textures, radius, height }) {
  const out = new Writer().zeros(52);
  const rootAt = writePiece(out, root);
  const tex1 = out.length;
  out.text(textures[0]);
  const tex2 = out.length;
  out.text(textures[1]);
  const header = new Writer()
    .text("Spring unit")
    .u32(0)
    .f32(radius, height, 0, height / 2, 0);
  header.u32(rootAt, 0, tex1, tex2);
  out.patch(0, header);
  return out.result();
}

// A tank: a hull and a turret on top of it, towards its front (+z); the hull
// is team-coloured (left half of tex1), the turret is not.
function tankModel(textures) {
  const hull = boxGeometry([-12, 0, -16], [12, 10, 16], 0.05, 0.45);
  const turret = boxGeometry([-6, 0, -6], [6, 6, 6], 0.55, 0.95);
  const root = {
    name: "base",
    offset: [0, 0, 0],
    geometry: hull,
    children: [{ name: "turret", offset: [0, 10, 4], geometry: turret }],
  };
  return buildS3o({ root, textures, radius: 20, height: 16 });
}

// A factory: one large block, all team-coloured.
function factoryModel(textures) {
  const block = boxGeometry([-40, 0, -40], [40, 50, 40], 0.05, 0.45);
  return buildS3o({
    root: { name: "base", offset: [0, 0, 0], geometry: block },
    textures,
    radius: 60,
    height: 50,
  });
}

// "DDS ", the 124-byte header with a mip count, and the pixel format's 7 words.
function ddsHeader(width, height, mips, pixelFormat) {
  return new Writer()
    .u32(0x20534444, 124, 0x1007 | 0x20000, height, width, 0, 0, mips)
    .zeros(44)
    .u32(32, ...pixelFormat)
    .u32(0x401008, 0, 0, 0, 0);
}

const fourCC = (s) => [...s].reduce((v, c, i) => v | (c.charCodeAt(0) << (8 * i)), 0);

function rgb565(r, g, b) {
  return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
}

// One BC3 block of a single colour and alpha.
function solidBc3([r, g, b, a]) {
  const c = rgb565(r, g, b);
  return [a, a, 0, 0, 0, 0, 0, 0, c & 0xff, c >> 8, c & 0xff, c >> 8, 0, 0, 0, 0];
}

// A BC3 DDS with all mips; texel(u) gives the RGBA of a column (0..1).
export function bc3Dds(size, texel) {
  let mips = 0;
  for (let s = size; s >= 1; s >>= 1) mips++;
  const out = ddsHeader(size, size, mips, [4, fourCC("DXT5"), 0, 0, 0, 0, 0]);
  for (let s = size; s >= 1; s >>= 1) {
    const blocks = Math.max(1, s / 4);
    for (let by = 0; by < blocks; by++) {
      for (let bx = 0; bx < blocks; bx++) out.bytes.push(...solidBc3(texel((bx + 0.5) / blocks)));
    }
  }
  return out.result();
}

// An uncompressed BGRA DDS of one colour, one level.
export function bgraDds(size, [r, g, b, a]) {
  const masks = [0xff0000, 0xff00, 0xff, 0xff000000];
  const out = ddsHeader(size, size, 1, [0x41, 0, 32, ...masks]);
  for (let i = 0; i < size * size; i++) out.bytes.push(b, g, r, a);
  return out.result();
}

// tex1: light grey and team-coloured on the left half, darker grey on the right.
export const TEX1 = (u) => (u < 0.5 ? [220, 220, 220, 255] : [90, 90, 100, 0]);
// tex2: no self-illumination, a little reflectivity, opaque.
const TEX2 = [0, 40, 0, 255];

// An icon as BAR draws them: a white shape (a diamond) on transparent
// pixels, as a 32-bit TGA with its top row first.
export function iconTga(size = 16) {
  const header = new Uint8Array(18);
  header[2] = 2; // uncompressed true colour
  new DataView(header.buffer).setUint16(12, size, true); // width
  new DataView(header.buffer).setUint16(14, size, true); // height
  header[16] = 32; // bits per pixel
  header[17] = 0x28; // 8 alpha bits, top row first
  const bytes = [...header];
  const middle = (size - 1) / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const inside = Math.abs(x - middle) + Math.abs(y - middle) <= middle;
      bytes.push(255, 255, 255, inside ? 255 : 0); // BGRA
    }
  return Uint8Array.from(bytes);
}

// The files the synthetic engine side serves, by lower-case path.
export function syntheticFiles() {
  const textures = ["synthetic_color.dds", "synthetic_other.dds"];
  return new Map([
    ["objects3d/tank.s3o", tankModel(textures)],
    ["objects3d/factory.s3o", factoryModel(textures)],
    ["unittextures/synthetic_color.dds", bc3Dds(64, TEX1)],
    ["unittextures/synthetic_other.dds", bgraDds(4, TEX2)],
    ["icons/tank.tga", iconTga()],
  ]);
}
