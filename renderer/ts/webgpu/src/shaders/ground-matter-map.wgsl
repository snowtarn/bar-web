// Where each matter of the ground lies (include/ground-matter.wgsl reads it), drawn once for a map in place of
// for every pixel of every frame: from the map's picture, its slopes and a soft noise. Two targets:
// sand, gravel, grass and rock; snow, how far the place is moved along x and z, and how much of it all shows.
// The rest up to 1 is earth.
#include "include/frame.wgsl"
#include "include/ground-block.wgsl"
#include "include/soft-noise.wgsl"
#include "include/matters.wgsl"

@group(0) @binding(1) var mapTexture: texture_2d<f32>;
@group(0) @binding(2) var mapSampler: sampler;
@group(0) @binding(3) var<uniform> ground: Ground;
@group(0) @binding(4) var distribution: texture_2d<f32>;
@group(0) @binding(5) var splatNormals: texture_2d_array<f32>;
@group(0) @binding(6) var groundNormals: texture_2d<f32>; // ground-normals.ts: x and z

struct Out {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
}

struct Lies {
  @location(0) first: vec4f,
  @location(1) second: vec4f,
}

// One triangle over the whole target.
@vertex fn vs(@builtin(vertex_index) index: u32) -> Out {
  let corner = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  return Out(vec4f(corner * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), corner);
}

@fragment fn fs(in: Out) -> Lies {
  let world = in.uv * mapSize();
  let shares = matterShares(in.uv, world, steepness(in.uv));
  let far = world / 520.0;
  let moved = vec2f(softNoise(far), softNoise(far.yx + 71.3)) * 0.5 + 0.5;
  let first = vec4f(shares[SAND], shares[GRAVEL], shares[GRASS], shares[ROCK]);
  return Lies(first, vec4f(shares[SNOW], moved, besideOwn(in.uv)));
}

fn steepness(uv: vec2f) -> f32 {
  let xz = textureSampleLevel(groundNormals, mapSampler, uv, 0.0).xy;
  return length(xz) / max(sqrt(max(1.0 - dot(xz, xz), 0.0)), 0.05);
}

// How much is left for the matter beside the map's own detail normals, weighted as on the ground
// (cofac): the rougher a layer of them, the shorter the mean of its normals, its smallest mip level.
const OWN = vec2f(0.03, 0.11); // the roughness from which it gives way, and where it is down to LEFT
const LEFT = 0.5;
fn besideOwn(uv: vec2f) -> f32 {
  if (ground.flags.y == 0u) { return 1.0; }
  let place = select(uv, vec2f(uv.x, 1.0 - uv.y), ground.flips.x == 1u);
  let cofac = textureSampleLevel(distribution, mapSampler, place, 0.0) * ground.splatMults;
  let last = i32(textureNumLevels(splatNormals)) - 1;
  var rough = 0.0;
  for (var i = 0; i < 4; i++) {
    let mean = textureLoad(splatNormals, vec2i(0), i, last).xyz * 2.0 - 1.0;
    rough += cofac[i] * max(1.0 - length(mean), 0.0);
  }
  return mix(1.0, LEFT, smoothstep(OWN.x, OWN.y, rough));
}

fn mapColour(uv: vec2f) -> vec3f {
  return textureSampleLevel(mapTexture, mapSampler, uv, 1.0).rgb;
}

// How much of each matter lies at a place, 1 together.
fn matterShares(uv: vec2f, world: vec2f, slope: f32) -> array<f32, 6> {
  let c = mapColour(uv);
  let top = max(max(c.r, max(c.g, c.b)), 0.02);
  let saturation = (top - min(c.r, min(c.g, c.b))) / top;
  let bright = dot(c, LUMA);
  let steep = smoothstep(0.3, 0.65, slope);
  let green = smoothstep(-0.1, 0.03, (c.g - c.r) / top) * smoothstep(0.02, 0.15, (c.g - c.b) / top) * smoothstep(0.25, 0.42, saturation);
  let pale = smoothstep(0.45, 0.62, bright) * (1.0 - smoothstep(0.12, 0.25, saturation)) * smoothstep(-0.1, -0.03, (c.b - c.r) / top);
  let shaded = smoothstep(0.36, 0.5, bright) * (1.0 - smoothstep(0.05, 0.1, saturation)); // snow in shade is an even grey
  let white = max(pale, shaded);
  let warm = smoothstep(0.2, 0.32, (c.r - c.b) / top) * smoothstep(0.26, 0.38, bright) * (1.0 - green);
  let turned = vec2f(world.x * 0.6 + world.y * 0.8, world.y * 0.6 - world.x * 0.8);
  let patches = 0.6 * softNoise(turned / 340.0) + 0.4 * softNoise(world / 130.0);
  let stony = 0.85 * smoothstep(0.12, 0.4, patches);
  let soft = min(green + white + warm, 1.0) * (1.0 - steep);
  let bare = max(1.0 - soft, 0.0);
  let rough = max(steep, smoothstep(0.0, -0.3, patches)); // rock that comes through
  var shares: array<f32, 6>;
  shares[SAND] = warm * (1.0 - steep) * (1.0 - stony);
  shares[GRASS] = green * (1.0 - steep) * (1.0 - 0.6 * stony);
  shares[SNOW] = white * (1.0 - steep) * (1.0 - 0.15 * stony);
  shares[ROCK] = bare * rough;
  shares[EARTH] = bare * (1.0 - rough) * (1.0 - stony);
  shares[GRAVEL] = max(1.0 - shares[SAND] - shares[GRASS] - shares[SNOW] - shares[ROCK] - shares[EARTH], 0.0);
  return shares;
}
