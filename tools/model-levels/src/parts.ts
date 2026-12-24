// The connected parts of a mesh: a rivet, a plate, a barrel, set into each other without sharing a corner.

/** Splits triangles into those of parts with a marked vertex and the rest. */
export function splitByMark(
  indices: Uint32Array,
  positions: Float32Array,
  marks: Uint8Array,
): { marked: Uint32Array; rest: Uint32Array } {
  const part = partsOf(indices, positions);
  const withMark = new Set<number>();
  marks.forEach((mark, vertex) => {
    if (mark) withMark.add(part(vertex));
  });
  const isMarked = (_: number, i: number) => withMark.has(part(indices[i - (i % 3)] as number));
  return {
    marked: indices.filter(isMarked),
    rest: indices.filter((index, i) => !isMarked(index, i)),
  };
}

// Which part a vertex is of: vertices in one place, and the corners of a triangle, are of one.
function partsOf(indices: Uint32Array, positions: Float32Array): (vertex: number) => number {
  const parent = samePlaces(positions);
  const root = (vertex: number): number => {
    let at = vertex;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at] as number] as number;
      at = parent[at] as number;
    }
    return at;
  };
  for (let i = 0; i < indices.length; i += 3)
    for (const k of [1, 2]) parent[root(indices[i + k] as number)] = root(indices[i] as number);
  return root;
}

// Each vertex's first one in the same place.
function samePlaces(positions: Float32Array): Uint32Array {
  const first = new Map<string, number>();
  return Uint32Array.from({ length: positions.length / 3 }, (_, i) => {
    const place = positions.subarray(i * 3, i * 3 + 3).join();
    const known = first.get(place) ?? i;
    first.set(place, known);
    return known;
  });
}
