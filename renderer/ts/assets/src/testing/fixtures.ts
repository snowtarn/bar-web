/** Builders for tiny hand-made files in each format, for the tests. */

export class Bytes {
  readonly parts: number[] = [];

  get length(): number {
    return this.parts.length;
  }

  u8(...values: number[]): this {
    this.parts.push(...values);
    return this;
  }

  i32(value: number): this {
    return this.pack(4, (view) => view.setInt32(0, value, true));
  }

  u32(value: number): this {
    return this.pack(4, (view) => view.setUint32(0, value, true));
  }

  u16(value: number): this {
    return this.pack(2, (view) => view.setUint16(0, value, true));
  }

  f32(value: number): this {
    return this.pack(4, (view) => view.setFloat32(0, value, true));
  }

  /** The text as latin-1 bytes, with a terminating zero when `terminated`. */
  text(value: string, terminated = true): this {
    this.parts.push(...[...value].map((c) => c.charCodeAt(0)));
    return terminated ? this.u8(0) : this;
  }

  /** Zero bytes up to `length`. */
  padTo(length: number): this {
    while (this.parts.length < length) {
      this.parts.push(0);
    }
    return this;
  }

  zeros(count: number): this {
    return this.padTo(this.length + count);
  }

  /** Overwrite four bytes at `offset` with an int32. */
  patchI32(offset: number, value: number): this {
    const patch = new Bytes().i32(value);
    this.parts.splice(offset, 4, ...patch.parts);
    return this;
  }

  bytes(): Uint8Array {
    return Uint8Array.from(this.parts);
  }

  private pack(size: number, write: (view: DataView) => void): this {
    const view = new DataView(new ArrayBuffer(size));
    write(view);
    this.parts.push(...new Uint8Array(view.buffer));
    return this;
  }
}

// ---------------------------------------------------------------- S3O

export interface PieceSpec {
  name: string;
  offset?: [number, number, number];
  /** 0 triangles, 1 triangle strip, 2 quads. */
  primitive?: number;
  /** Each vertex: x y z nx ny nz u v. */
  vertices?: number[][];
  indices?: number[];
  children?: PieceSpec[];
}

interface S3oSpec {
  root: PieceSpec;
  textures?: [string, string];
  radius?: number;
  height?: number;
  mid?: [number, number, number];
}

const S3O_HEADER = 52;
const S3O_PIECE = 52;

/** An S3O file; the last bytes written are referenced, so every prefix is invalid. */
export function buildS3o(spec: S3oSpec): Uint8Array {
  const out = new Bytes().zeros(S3O_HEADER);
  const root = writePiece(out, spec.root);
  const [tex1, tex2] = (spec.textures ?? ["", ""]).map((name) => {
    if (name === "") {
      return 0;
    }
    const at = out.length;
    out.text(name);
    return at;
  }) as [number, number];
  const [mx, my, mz] = spec.mid ?? [0, 0, 0];
  const header = new Bytes()
    .text("Spring unit")
    .i32(0)
    .f32(spec.radius ?? 1)
    .f32(spec.height ?? 1)
    .f32(mx)
    .f32(my)
    .f32(mz)
    .i32(root)
    .i32(0)
    .i32(tex1)
    .i32(tex2);
  return Uint8Array.from([...header.parts, ...out.parts.slice(S3O_HEADER)]);
}

function writePiece(out: Bytes, spec: PieceSpec): number {
  const at = out.length;
  out.zeros(S3O_PIECE);
  const name = out.length;
  out.text(spec.name);
  const vertices = spec.vertices ?? [];
  const vertexAt = out.length;
  for (const vertex of vertices) {
    for (const value of vertex) {
      out.f32(value);
    }
  }
  const indices = spec.indices ?? [];
  const indexAt = out.length;
  for (const index of indices) {
    out.u32(index);
  }
  const children = (spec.children ?? []).map((child) => writePiece(out, child));
  const tableAt = out.length;
  for (const child of children) {
    out.i32(child);
  }
  const [x, y, z] = spec.offset ?? [0, 0, 0];
  const piece = new Bytes()
    .i32(name)
    .i32(children.length)
    .i32(tableAt)
    .i32(vertices.length)
    .i32(vertexAt)
    .i32(0)
    .i32(spec.primitive ?? 0)
    .i32(indices.length)
    .i32(indexAt)
    .i32(0)
    .f32(x)
    .f32(y)
    .f32(z);
  out.parts.splice(at, S3O_PIECE, ...piece.parts);
  return at;
}

// ---------------------------------------------------------------- DDS

export interface DdsSpec {
  width: number;
  height: number;
  mips?: number;
  /** "DXT1", "DXT3", "DXT5", "DX10", or an uncompressed layout. */
  format: string;
  /** For "DX10": the DXGI format. */
  dxgi?: number;
  /** For uncompressed: bits per pixel and masks. */
  rgb?: { bits: number; r: number; g: number; b: number; a: number };
  cube?: boolean;
  /** Number of data bytes after the header; the tests fill them with a counting pattern. */
  dataBytes: number;
}

const DDSD_MIPMAPCOUNT = 0x20000;
const DDPF_FOURCC = 0x4;
const DDPF_RGB = 0x40;

export function buildDds(spec: DdsSpec): Uint8Array {
  const fourCC = spec.rgb ? null : spec.format;
  const out = new Bytes().text("DDS ", false).u32(124);
  out.u32(0x1007 | (spec.mips === undefined ? 0 : DDSD_MIPMAPCOUNT));
  out
    .u32(spec.height)
    .u32(spec.width)
    .u32(0)
    .u32(0)
    .u32(spec.mips ?? 0);
  out.zeros(44);
  out.u32(32).u32(fourCC ? DDPF_FOURCC : DDPF_RGB);
  if (fourCC) {
    out.text(fourCC, false).zeros(20);
  } else if (spec.rgb) {
    const { bits, r, g, b, a } = spec.rgb;
    out.u32(0).u32(bits).u32(r).u32(g).u32(b).u32(a);
  }
  out
    .u32(0x1000)
    .u32(spec.cube ? 0xfe00 | 0x200 : 0)
    .u32(0)
    .u32(0)
    .u32(0);
  if (spec.format === "DX10") {
    out
      .u32(spec.dxgi ?? 0)
      .u32(3)
      .u32(0)
      .u32(1)
      .u32(0);
  }
  for (let i = 0; i < spec.dataBytes; i++) {
    out.u8(i % 251);
  }
  return out.bytes();
}

// ---------------------------------------------------------------- SMT

export function buildSmt(
  numTiles: number,
  overrides: { version?: number; tileSize?: number } = {},
) {
  const out = new Bytes().text("spring tilefile");
  out
    .i32(overrides.version ?? 1)
    .i32(numTiles)
    .i32(overrides.tileSize ?? 32)
    .i32(1);
  for (let tile = 0; tile < numTiles; tile++) {
    for (let i = 0; i < 680; i++) {
      out.u8((tile + i) % 256);
    }
  }
  return out.bytes();
}

// ---------------------------------------------------------------- SMF

export interface SmfSpec {
  /** Map size in squares; a multiple of 128. */
  size?: number;
  minHeight?: number;
  maxHeight?: number;
  tileFiles?: { name: string; numTiles: number }[];
  featureTypes?: string[];
  features?: { type: number; x: number; y: number; z: number }[];
  vegetation?: boolean;
}

interface SmfLayout {
  heightmapPtr: number;
  typeMapPtr: number;
  tilesPtr: number;
  minimapPtr: number;
  metalMapPtr: number;
  featuresPtr: number;
  vegetationPtr: number;
  end: number;
}

/**
 * An SMF file with a simple recognisable content: height at `i` is `i`, metal at `i` is
 * `i % 256`, tile index `i` is `i % numTiles`. Also returns where each section starts.
 */
export function buildSmf(spec: SmfSpec = {}): { bytes: Uint8Array; layout: SmfLayout } {
  const size = spec.size ?? 128;
  const tileFiles = spec.tileFiles ?? [{ name: "a.smt", numTiles: 3 }];
  const numTiles = tileFiles.reduce((sum, file) => sum + file.numTiles, 0);
  const out = new Bytes().zeros(80);
  const extraAt = out.length;
  out.zeros(spec.vegetation ? 12 : 0);
  const layout = { ...writeSections(out, size, tileFiles, numTiles, spec), end: 0 };
  layout.end = out.length;
  if (spec.vegetation) {
    out.parts.splice(extraAt, 12, ...new Bytes().i32(12).i32(1).i32(layout.vegetationPtr).parts);
  }
  const header = new Bytes().text("spring map file").i32(1).i32(0x1234).i32(size).i32(size);
  header
    .i32(8)
    .i32(8)
    .i32(32)
    .f32(spec.minHeight ?? 0)
    .f32(spec.maxHeight ?? 100);
  header.i32(layout.heightmapPtr).i32(layout.typeMapPtr).i32(layout.tilesPtr);
  header.i32(layout.minimapPtr).i32(layout.metalMapPtr).i32(layout.featuresPtr);
  header.i32(spec.vegetation ? 1 : 0);
  out.parts.splice(0, 80, ...header.parts);
  return { bytes: out.bytes(), layout };
}

function writeSections(
  out: Bytes,
  size: number,
  tileFiles: { name: string; numTiles: number }[],
  numTiles: number,
  spec: SmfSpec,
): Omit<SmfLayout, "end"> {
  const heightmapPtr = out.length;
  for (let i = 0; i < (size + 1) * (size + 1); i++) {
    out.u16(i % 65536);
  }
  const typeMapPtr = out.length;
  out.zeros((size / 2) * (size / 2));
  const metalMapPtr = out.length;
  for (let i = 0; i < (size / 2) * (size / 2); i++) {
    out.u8(i % 256);
  }
  const minimapPtr = out.length;
  out.zeros(699048);
  const vegetationPtr = out.length;
  if (spec.vegetation) {
    out.zeros((size / 4) * (size / 4));
  }
  const tilesPtr = out.length;
  out.i32(tileFiles.length).i32(numTiles);
  for (const file of tileFiles) {
    out.i32(file.numTiles).text(file.name);
  }
  for (let i = 0; i < (size / 4) * (size / 4); i++) {
    out.u32(i % numTiles);
  }
  const featuresPtr = out.length;
  const types = spec.featureTypes ?? [];
  const features = spec.features ?? [];
  out.i32(types.length).i32(features.length);
  for (const type of types) {
    out.text(type);
  }
  for (const f of features) {
    out.i32(f.type).f32(f.x).f32(f.y).f32(f.z).f32(0).f32(1);
  }
  return {
    heightmapPtr,
    typeMapPtr,
    tilesPtr,
    minimapPtr,
    metalMapPtr,
    featuresPtr,
    vegetationPtr,
  };
}

// ---------------------------------------------------------------- TGA

export interface TgaSpec {
  width: number;
  height: number;
  /** 2 true colour, 3 grey, 10 and 11 their run-length encoded forms. */
  type: number;
  bits: number;
  /** Bits 4 (right to left) and 5 (top to bottom); 0 is bottom-left, the default. */
  descriptor?: number;
  /** The pixel data as stored (BGR(A), grey or run-length packets). */
  data: number[];
  idLength?: number;
}

export function buildTga(spec: TgaSpec): Uint8Array {
  const id = spec.idLength ?? 0;
  const out = new Bytes().u8(id, 0, spec.type).zeros(5).u16(0).u16(0);
  out
    .u16(spec.width)
    .u16(spec.height)
    .u8(spec.bits, spec.descriptor ?? 0);
  return out
    .zeros(id)
    .u8(...spec.data)
    .bytes();
}
