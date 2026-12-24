// Ground plates (scene's ground-plates.ts): a building's plate from BAR's atlas, laid on the ground
// around its foot (on the sea floor under a building down there) and blended over it.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/plate-at.wgsl"

struct Plate {
  place: vec4f, // the building's x, y, z, how opaque the plate is
  sides: vec4f, // the direction of its x axis on the ground, its half sizes x and z
  rect: vec4f,  // its texture: u0, u1, v0, v1
}
@group(0) @binding(2) var<storage, read> plates: array<Plate>;
@group(0) @binding(3) var atlas: texture_2d<f32>;
@group(0) @binding(4) var atlasSampler: sampler;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) alpha: f32,
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let plate = plates[instance];
  let corner = plateCorner(index, u32(SCENE_BUILDING_PLATE_CELLS));
  var out: Out;
  out.position = plateAt(plate.place.xyz, plate.sides, corner);
  // The building's front (z) is the top of its texture.
  out.uv = mix(plate.rect.xw, plate.rect.yz, corner * 0.5 + 0.5);
  out.alpha = plate.place.w;
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { discard; }
  let plate = textureSample(atlas, atlasSampler, in.uv);
  // The few that glow do so as the widget has it.
  let glow = max(-0.2, sin(frame.waterFresnel.z * 2.0 / 30.0)) + 1.2;
  return vec4f(toned(groundTone(plate.rgb * glow)), plate.a * in.alpha);
}
