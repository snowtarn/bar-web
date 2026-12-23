// A unit model as the GPU draws it: every vertex in its piece's own space with
// the piece's index, so that the vertex shader can place it with that piece's
// transform (animation); all pieces in one vertex and one
// index buffer, so a model is one draw call. The rest pose (each piece at its
// offset from its parent, as in the engine's S3OParser: S3O pieces carry no
// rotation) gives the bounds and the transforms of a unit whose pieces are unknown.

/** Floats per vertex in a source model: position xyz, normal xyz, texture coordinates uv. */
export const SOURCE_VERTEX_FLOATS = 8;
/** 32-bit words per baked vertex: the source's eight floats, then the piece index (u32). */
export const MESH_VERTEX_FLOATS = 9;

/** The parts of a parsed model this needs (renderer/ts/assets' S3oModel fits). */
export interface ModelSource {
  pieces: readonly {
    name?: string;
    parent: number;
    offset: readonly [number, number, number];
    firstVertex: number;
    vertexCount: number;
  }[];
  /** Interleaved x y z nx ny nz u v, piece-local. */
  vertices: Float32Array;
  /** Triangle list over all pieces, already offset per piece. */
  indices: Uint32Array;
  /** The file's radius (S3O header); 0 or less than 0.01: none given. */
  radius?: number;
}

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
  /** A sphere around the box: its centre and radius, model space. */
  centre: [number, number, number];
  radius: number;
}

/** What is drawn of a model or of one of its levels of detail. */
export interface LevelMesh {
  /** MESH_VERTEX_FLOATS words per vertex (read the piece index through a Uint32Array). */
  vertices: Float32Array;
  /** 16-bit when every index fits, else 32-bit. */
  indices: Uint16Array | Uint32Array;
}

export interface ModelMesh extends LevelMesh {
  /** In the rest pose. */
  bounds: Bounds;
  /** Each piece's parent (-1 for the root); parents come first. */
  parents: Int32Array;
  /** Each piece's offset from its parent (3 floats per piece): the rest pose. */
  offsets: Float32Array;
  /** Each piece's name, by which BAR's tables call it ("": none given). */
  pieceNames: string[];
  /** The engine's draw radius: the file's, else half the box's diagonal (S3OParser). */
  drawRadius: number;
}

/** Each piece's place in model space: its offset added to its parent's place. */
export function piecePlaces(pieces: ModelSource["pieces"]): [number, number, number][] {
  const places: [number, number, number][] = [];
  pieces.forEach((piece, i) => {
    if (piece.parent >= i) throw new Error(`piece ${i} comes before its parent ${piece.parent}`);
    const base = piece.parent < 0 ? [0, 0, 0] : (places[piece.parent] as number[]);
    places.push([
      (base[0] as number) + piece.offset[0],
      (base[1] as number) + piece.offset[1],
      (base[2] as number) + piece.offset[2],
    ]);
  });
  return places;
}

/** The model's vertices with their piece's index, and indices as small as they fit. */
export function bakeMesh(model: ModelSource): ModelMesh {
  const places = piecePlaces(model.pieces);
  const vertexCount = model.vertices.length / SOURCE_VERTEX_FLOATS;
  const vertices = new Float32Array(vertexCount * MESH_VERTEX_FLOATS);
  const pieceOf = new Uint32Array(vertices.buffer);
  const rest = new Float32Array(vertexCount * 3); // positions in the rest pose, for the bounds
  for (let v = 0; v < vertexCount; v++) {
    // by index: a view per vertex is an object per vertex (tens of thousands a model)
    for (let k = 0; k < SOURCE_VERTEX_FLOATS; k++)
      vertices[v * MESH_VERTEX_FLOATS + k] = model.vertices[v * SOURCE_VERTEX_FLOATS + k] as number;
    for (let k = 0; k < 3; k++)
      rest[v * 3 + k] = model.vertices[v * SOURCE_VERTEX_FLOATS + k] as number;
  }
  model.pieces.forEach((piece, i) => {
    const place = places[i] as [number, number, number];
    for (let v = piece.firstVertex; v < piece.firstVertex + piece.vertexCount; v++) {
      pieceOf[v * MESH_VERTEX_FLOATS + SOURCE_VERTEX_FLOATS] = i;
      for (let k = 0; k < 3; k++) rest[v * 3 + k] = (rest[v * 3 + k] as number) + place[k];
    }
  });
  const indices = vertexCount <= 0x10000 ? Uint16Array.from(model.indices) : model.indices.slice();
  const bounds = boundsOf(rest, model.indices, 3);
  const given = model.radius ?? 0;
  return {
    vertices,
    indices,
    bounds,
    drawRadius: given > 0.01 ? given : bounds.radius,
    parents: Int32Array.from(model.pieces, (p) => p.parent),
    offsets: Float32Array.from(model.pieces.flatMap((p) => [...p.offset])),
    pieceNames: model.pieces.map((p) => p.name ?? ""),
  };
}

/** The box around the vertices that the triangles use (an empty model: a point). */
export function boundsOf(vertices: Float32Array, indices: Uint32Array, stride: number): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < indices.length; i++) {
    const index = indices[i] as number;
    for (let k = 0; k < 3; k++) {
      const value = vertices[index * stride + k] as number;
      if (value < (min[k] as number)) min[k] = value;
      if (value > (max[k] as number)) max[k] = value;
    }
  }
  if (indices.length === 0) {
    min.fill(0);
    max.fill(0);
  }
  const centre = min.map((m, k) => (m + (max[k] as number)) / 2) as [number, number, number];
  const radius = Math.hypot(...max.map((m, k) => m - (centre[k] as number)));
  return { min, max, centre, radius };
}

/** Bytes the mesh takes on the GPU (vertex and index buffers, before padding). */
export function meshBytes(mesh: LevelMesh): number {
  return mesh.vertices.byteLength + mesh.indices.byteLength;
}
