// The ground (webgpu's terrain.wgsl).
//
// The heightmap in square tiles, each drawn as the patch of its level by an
// index buffer (scene's terrain.ts terrainPatches): vertex i is the patch's
// vertex (i % (cells + 1), i / (cells + 1)), every step-th heightmap vertex,
// with its edges next to a coarser tile moved onto that tile's grid
// (terrain-patch.ts). The tile is an instance attribute (terrain-lod.ts).
#include "include/vertex.glsl"
#include "include/heights.glsl"

// first vertex x and z, step, the neighbours' steps (a byte each: -x, +x, -z, +z; 0 at the map's edge)
layout(location = 0) in uvec4 tile;

out float vHeight;
out vec2 vUv;
out vec2 vWorld;
out vec3 vNormal; // the grid's vertex normal, without FX_GROUND_NORMALS

// webgpu's terrain.wgsl sideStep.
uint sideStep(uint side, bool on) {
  uint neighbour = (tile.w >> (8u * side)) & 0xffu;
  return on ? max(tile.z, neighbour) : tile.z;
}

// webgpu's terrain.wgsl snapped.
uint snapped(uint v, uint e) {
  return (v + e / 2u) / e * e;
}

// webgpu's terrain.wgsl patchVertex: the heightmap vertex (x, y) and the step of its grid (z).
ivec3 patchVertex(uint index) {
  uint step = tile.z;
  uint n = uint(SCENE_TILE_CELLS) / step;
  uint i = index % (n + 1u);
  uint j = index / (n + 1u);
  uint alongZ = max(sideStep(0u, i == 0u), sideStep(1u, i == n));
  uint alongX = max(sideStep(2u, j == 0u), sideStep(3u, j == n));
  uint x = min(snapped(tile.x + i * step, alongX), frame.terrain.x - 1u);
  uint z = min(snapped(tile.y + j * step, alongZ), frame.terrain.y - 1u);
  return ivec3(int(x), int(z), int(max(alongX, alongZ)));
}

// webgpu's terrain.wgsl gridNormal.
vec3 gridNormal(int x, int z, int d) {
  float s = frame.terrainScale.x;
  return vec3(heightAt(x - d, z) - heightAt(x + d, z), 2.0 * float(d) * s, heightAt(x, z - d) - heightAt(x, z + d));
}

void main() {
  ivec3 v = patchVertex(uint(gl_VertexID));
  int x = v.x;
  int z = v.y;
  float s = frame.terrainScale.x;
  vNormal = effect(FX_GROUND_NORMALS) ? vec3(0.0, 1.0, 0.0) : gridNormal(x, z, v.z);
  vHeight = heightAt(x, z);
  vec3 world = vec3(float(x) * s, vHeight, float(z) * s);
  gl_Position = clipOf(world);
  vUv = world.xz / mapSize();
  vWorld = world.xz;
}
