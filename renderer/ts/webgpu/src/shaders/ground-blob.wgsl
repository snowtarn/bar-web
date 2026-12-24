// The dark ground under wrecks (scene's wreck-plates.ts): a rounded blob with a soft edge, laid on
// the ground as the buildings' plates are.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/plate-at.wgsl"

struct Blob {
  place: vec4f, // the wreck's x, y, z, how opaque the blob is
  sides: vec4f, // the direction of its x axis on the ground, the plate's half sizes x and z
  shape: vec4f, // the blob's half sizes x and z, how far it fades out beyond them, the wreck's height
}
@group(0) @binding(2) var<storage, read> blobs: array<Blob>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) at: vec2f, // from its middle, elmos
  @location(1) @interpolate(flat) shape: vec4f, // half sizes, fade, opacity
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let blob = blobs[instance];
  let corner = plateCorner(index, u32(SCENE_PLATE_CELLS));
  var out: Out;
  out.position = plateAt(blob.place.xyz, blob.sides, corner);
  out.at = corner * blob.sides.zw;
  // None over a wreck that lies under the ground, as heaps do where the ground rose.
  let height = blob.shape.w;
  let sunk = terrainAt(blob.place.x, blob.place.z) - blob.place.y;
  out.shape = vec4f(blob.shape.xyz, blob.place.w * (1.0 - smoothstep(height * 0.4, height * 0.8, sunk)));
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { discard; }
  let round = min(in.shape.x, in.shape.y) * 0.7;
  let beyond = length(max(abs(in.at) - in.shape.xy + round, vec2f(0.0))) - round;
  let near = max(1.0 - max(beyond, 0.0) / in.shape.z, 0.0);
  return vec4f(0.0, 0.0, 0.0, in.shape.w * near * near);
}
