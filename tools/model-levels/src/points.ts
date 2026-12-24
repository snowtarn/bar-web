// The points a model's shots, beams and lights come from: pieces without a triangle.
import type { ModelMesh } from "../../../renderer/ts/scene/src/models/model-mesh.ts";
import { MESH_VERTEX_FLOATS } from "../../../renderer/ts/scene/src/models/model-mesh.ts";

export type Point = readonly [number, number, number];
type Skeleton = Pick<ModelMesh, "vertices" | "indices" | "parents" | "offsets">;

/** The vertex nearest to each such point, in the rest pose: a gun's mouth. */
export function verticesAtPoints(mesh: Skeleton): Set<number> {
  const places = placesOf(mesh);
  const pieceAt = new Uint32Array(mesh.vertices.buffer, mesh.vertices.byteOffset);
  const pieceOf = (vertex: number) => pieceAt[vertex * MESH_VERTEX_FLOATS + 8] as number;
  const used = [...new Set(mesh.indices)];
  const solid = new Set(used.map(pieceOf));
  const placeOf = (vertex: number): Point => {
    const at = vertex * MESH_VERTEX_FLOATS;
    return sum(places[pieceOf(vertex)] as Point, mesh.vertices.subarray(at, at + 3));
  };
  const points = places.filter((_, piece) => !solid.has(piece));
  return new Set(points.map((point) => nearest(used, placeOf, point)));
}

const sum = (a: ArrayLike<number>, b: ArrayLike<number>): Point => [
  (a[0] as number) + (b[0] as number),
  (a[1] as number) + (b[1] as number),
  (a[2] as number) + (b[2] as number),
];

/** Each piece's place in the rest pose; parents come first. */
export function placesOf({ parents, offsets }: Pick<Skeleton, "parents" | "offsets">): Point[] {
  const places: Point[] = [];
  parents.forEach((parent, piece) => {
    const offset = offsets.subarray(piece * 3, piece * 3 + 3);
    places.push(sum(places[parent] ?? [0, 0, 0], offset));
  });
  return places;
}

function nearest(vertices: number[], placeOf: (vertex: number) => Point, point: Point): number {
  let best = vertices[0] as number;
  let least = Number.POSITIVE_INFINITY;
  for (const vertex of vertices) {
    const [x, y, z] = placeOf(vertex);
    const distance = Math.hypot(x - point[0], y - point[1], z - point[2]);
    if (distance < least) [best, least] = [vertex, distance];
  }
  return best;
}
