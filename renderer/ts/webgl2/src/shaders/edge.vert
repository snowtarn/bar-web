// The map beyond its edges (webgpu's edge.wgsl): eight mirrored copies around the
// map, a grid of EDGE_CELLS cells a side each, and the seam between them and it.
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/edge-at.glsl"

out vec2 vWorld;
out float vHeight;

// webgpu's edge.wgsl copyOffset.
ivec2 copyOffset(int k) {
  int i = k >= 4 ? k + 1 : k;
  return ivec2(i % 3, i / 3) - 1;
}

// webgpu's edge.wgsl copyAxis.
float copyAxis(float t, int offset, float size) {
  float out_ = t * size * float(SCENE_EDGE_BAND);
  if (offset < 0) return -out_;
  if (offset > 0) return size + out_;
  return t * size;
}

// webgpu's edge.wgsl copyVertex.
vec3 copyVertex(int copy, int quad, ivec2 corner) {
  int n = SCENE_EDGE_CELLS;
  ivec2 cell = ivec2(quad % n, quad / n);
  ivec2 offset = copyOffset(copy);
  bool seam = (offset.y == 0 && cell.x == 0) || (offset.x == 0 && cell.y == 0);
  vec2 t = vec2(cell + (seam ? ivec2(0) : corner)) / float(n);
  vec2 size = mapSize();
  vec2 world = vec2(copyAxis(t.x, offset.x, size.x), copyAxis(t.y, offset.y, size.y));
  return vec3(world.x, extendedHeight(world), world.y);
}

// webgpu's edge.wgsl alongEdge.
vec2 alongEdge(float p, float across, bool alongX) {
  return alongX ? vec2(p, across) : vec2(across, p);
}

// webgpu's edge.wgsl gridHeight.
float gridHeight(float p, vec2 size, float deep, float v, bool far, bool alongX) {
  float cell = size.x / float(SCENE_EDGE_CELLS);
  float start = floor(p / cell) * cell;
  float u = (p - start) / cell;
  float near = far ? size.y + deep : -deep;
  float next = far ? size.y + 2.0 * deep : -2.0 * deep;
  float h10 = extendedHeight(alongEdge(start + cell, near, alongX));
  float h01 = extendedHeight(alongEdge(start, next, alongX));
  if (u + v < 1.0) {
    float h00 = extendedHeight(alongEdge(start, near, alongX));
    return h00 + u * (h10 - h00) + v * (h01 - h00);
  }
  float h11 = extendedHeight(alongEdge(start + cell, next, alongX));
  return h11 + (1.0 - u) * (h01 - h11) + (1.0 - v) * (h10 - h11);
}

// webgpu's edge.wgsl seamVertex.
vec3 seamVertex(int quad, ivec2 corner) {
  ivec2 squares = ivec2(frame.terrain.xy) - 1;
  bool alongX = quad / 2 < 2 * squares.x;
  int square = alongX ? quad / 2 : quad / 2 - 2 * squares.x;
  int count = alongX ? squares.x : squares.y;
  vec2 size = alongX ? mapSize() : mapSize().yx;
  bool far = square / count == 1;
  float s = frame.terrainScale.x;
  int step_ = square % count + corner.x;
  float p = float(step_) * s;
  int row = quad % 2 + corner.y;
  if (row == 2) {
    float deep = size.y * float(SCENE_EDGE_BAND) / float(SCENE_EDGE_CELLS);
    float overlap = step_ == 0 || step_ == count ? 0.0 : float(SCENE_SEAM_OVERLAP);
    vec2 world = alongEdge(p, far ? size.y + deep + overlap : -deep - overlap, alongX);
    return vec3(world.x, gridHeight(p, size, deep, overlap / deep, far, alongX) - overlap / 8.0, world.y);
  }
  float under = row == 0 ? s : 0.0;
  vec2 world = alongEdge(p, far ? size.y - under : under, alongX);
  return vec3(world.x, terrainAt(world.x, world.y) - 0.5 * under, world.y);
}

void main() {
  const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
  ivec2 corner = corners[gl_VertexID % 6];
  int quad = gl_VertexID / 6;
  int cells = SCENE_EDGE_CELLS * SCENE_EDGE_CELLS;
  int copies = SCENE_EDGE_COPIES * cells;
  vec3 p = quad < copies ? copyVertex(quad / cells, quad % cells, corner) : seamVertex(quad - copies, corner);
  vHeight = p.y;
  vWorld = p.xz;
  gl_Position = clipOf(p);
}
