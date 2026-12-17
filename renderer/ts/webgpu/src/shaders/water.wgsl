// The water BAR draws (the engine's bumpmapped water, BumpWaterFS.glsl, with
// waves made here: water-over.wgsl waveNormal): what is below (the sea floor, shaded by its depth
// in terrain.wgsl) shows through a tenth or so of the surface colour; with
// FX_WATER_SKY the sky is reflected by the map's Fresnel term and the sun's
// highlight added. One plane at height 0: over the map, and where the map has the
// engine's endless ocean (map-surroundings.ts) a square around the disc it covers
// (OCEAN_RADIUS shorter sides from the map's middle), over the ground beyond the
// edges (edge.wgsl) where that is below the surface. Its premultiplied colour is
// blended over what is below (passes/frame-passes.ts premultipliedPipeline).
// With FX_WATER_REFRACTION what is below is read from a copy of the picture
// drawn before the water, displaced by the waves as the engine's refraction
// does (60 pixels times the normal's slope at 1,080 pixels high, less far off
// and at the shore), and the water covers the pixel.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/terrain-at.wgsl"
#include "include/edge-at.wgsl"
#include "include/water-over.wgsl"

@group(0) @binding(2) var refraction: texture_2d<f32>;
@group(0) @binding(3) var refractionSampler: sampler;
@group(0) @binding(4) var waveTexture: texture_2d<f32>;
@group(0) @binding(5) var waveSampler: sampler;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) world: vec2f,
}

// The ocean's middle (xy) and radius (z), in elmos.
fn ocean() -> vec3f {
  let size = mapSize();
  return vec3f(size * 0.5, f32(SCENE_OCEAN_RADIUS) * min(size.x, size.y));
}

@vertex fn vs(@builtin(vertex_index) index: u32) -> Out {
  let corners = array(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1), vec2f(0, 1));
  let disc = ocean();
  var world = corners[index] * mapSize();
  if (outsideHas(OUTSIDE_ENDLESS_OCEAN)) { world = disc.xy + (corners[index] * 2.0 - 1.0) * disc.z; }
  var out: Out;
  out.position = frame.viewProjection * vec4f(world.x, 0.0, world.y, 1.0);
  out.world = world;
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let footprint = max(length(dpdx(in.world)), length(dpdy(in.world))); // elmos per pixel
  let onMap = all(outsideMap(in.world) == vec2f(0.0));
  // on the map its own ground; beyond it the bent ground of the extension, under which the ocean goes on
  let depth = select(-extendedHeight(in.world), -terrainAt(in.world.x, in.world.y), onMap);
  let cover = shoreCover(depth, fwidth(depth));
  let disc = ocean();
  if (cover <= 0.0 || distance(in.world, disc.xy) > disc.z) { discard; }
  if (frame.mode.x == 1u) {
    if (!onMap) { discard; } // the class checks count the map's water alone
    return classColour(CLASS_WATER, 0u);
  }
  let n = waveNormal(in.world, footprint);
  let water = waterWith(in.world, n, depth, cover);
  if (!effect(FX_WATER_REFRACTION)) { return water; }
  let v = normalize(frame.eye.xyz - vec3f(in.world.x, 0.0, in.world.y));
  let size = vec2f(textureDimensions(refraction));
  let pixels = 60.0 * size.y / 1080.0 * (1.0 - pow(in.position.z, 80.0)) * shallowScale(depth, v);
  let uv = (in.position.xy + n.xz * pixels) / size;
  let below = textureSampleLevel(refraction, refractionSampler, uv, 0.0).rgb;
  return vec4f(water.rgb + below * (cover - water.a), cover);
}
