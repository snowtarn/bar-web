// What the ground is made of, close up: sand in ripples, gravel, grass, rock, snow or bare earth, as
// relief and shading over the map's own colours (a look being tried out). Which one lies where is in matterMap
// (ground-matter-map.wgsl). The layers (matterTexture, scene's ground-matter.ts) turn
// flat in their smaller mip levels, so that what is too small to see fades without flicker.
#include "matters.wgsl"
const LOOK_MATTER = 2097152u;
const LOOK_DRIFTS = 4194304u;
const MATTER_SLOPE = 1.5; // the slope of a texel's full scale (ground-matter.ts)
const MATTER_LEVELS = 9.0; // mip levels from a texel to the whole layer (ground-matter.ts MATTER_SIZE)
const MATTER_DEPTH = -12.0; // the height under water at which it ends
const MATTER_FAR = vec2f(6.0, 11.0); // elmos per pixel over which it ends
const CLOSE_FAR = vec2f(0.7, 1.1); // and over which the close layers do
// Elmos over which a layer repeats, close up and at normal height.
const CLOSE = array(170.0, 130.0, 100.0, 240.0, 260.0, 190.0);
const WIDE = array(610.0, 310.0, 330.0, 900.0, 940.0, 720.0);
const CLOSE_STRENGTH = array(0.8, 0.8, 0.7, 0.7, 0.5, 0.6);
const WIDE_STRENGTH = array(0.4, 0.55, 0.7, 0.35, 0.3, 0.35);
const WIDE_TURN = vec2f(0.83, 0.5577); // the wide layers lie turned, so that the two never fall together

struct Matter {
  bend: vec2f, // the slope along x and z
  shade: f32,  // brighter or darker than the map's colour, as a share of it
}

// How much of it shows: none on cliffs (they have their own look), under water or from far off.
fn matterShown(height: f32, cliff: f32, footprint: f32) -> f32 {
  if (!look(LOOK_MATTER | LOOK_DRIFTS)) { return 0.0; }
  return (1.0 - cliff) * smoothstep(MATTER_DEPTH, 0.0, height) * (1.0 - smoothstep(MATTER_FAR.x, MATTER_FAR.y, footprint));
}

// The two matters with the largest shares, and the third's share: what a share has over it is its
// weight, so that a matter comes in from nothing.
struct Largest {
  layers: vec2i,
  shares: vec3f,
}

fn withShare(l: Largest, layer: i32, share: f32) -> Largest {
  if (share > l.shares.x) { return Largest(vec2i(layer, l.layers.x), vec3f(share, l.shares.xy)); }
  if (share > l.shares.y) { return Largest(vec2i(l.layers.x, layer), vec3f(l.shares.x, share, l.shares.y)); }
  return Largest(l.layers, vec3f(l.shares.xy, max(l.shares.z, share)));
}

fn largestShares(first: vec4f, snow: f32) -> Largest {
  var l = Largest(vec2i(SAND, GRAVEL), vec3f(first.x, 0.0, 0.0));
  l = withShare(l, GRAVEL, first.y);
  l = withShare(l, GRASS, first.z);
  l = withShare(l, ROCK, first.w);
  l = withShare(l, SNOW, snow);
  return withShare(l, EARTH, 1.0 - dot(first, vec4f(1.0)) - snow);
}

fn turnedBy(v: vec2f, turn: vec2f) -> vec2f {
  return vec2f(v.x * turn.x - v.y * turn.y, v.x * turn.y + v.y * turn.x);
}

// One matter around a place, its layer repeating over `size` elmos: slope, height and how far it stands out.
fn matterLayer(layer: i32, world: vec2f, size: f32, level: f32) -> vec4f {
  return textureSampleLevel(matterTexture, repeatSampler, world / size, layer, level - log2(size)) * 2.0 - 1.0;
}

// Close up and wide, `level` being that of a layer over one elmo.
fn matterSample(layer: i32, world: vec2f, level: f32, close: f32) -> vec4f {
  var sum = vec4f(0.0);
  if (close > 0.0) { sum += close * CLOSE_STRENGTH[layer] * matterLayer(layer, world, CLOSE[layer], level); }
  if (look(LOOK_DRIFTS)) {
    let wide = matterLayer(layer, turnedBy(world, WIDE_TURN), WIDE[layer], level);
    sum += WIDE_STRENGTH[layer] * vec4f(turnedBy(wide.xy, vec2f(WIDE_TURN.x, -WIDE_TURN.y)), wide.zw);
  }
  return sum;
}

// The matters at a place, the higher one over the lower where two meet.
const MEETING = 0.35;
const LEAST = 0.1; // the second matter is left out below this share of the first one's weight
fn matterAt(p: Place, uv: vec2f, footprint: f32) -> Matter {
  let second = textureSampleLevel(matterMap, mapSampler, uv, 1, 0.0);
  let l = largestShares(textureSampleLevel(matterMap, mapSampler, uv, 0, 0.0), second.x);
  // Ripples turn with the slow bending, and no layer shows its repeats.
  let world = p.at.xz + BENT * (second.yz * 2.0 - 1.0);
  // Halfway between the pixel's two sides, without anisotropy.
  let level = MATTER_LEVELS + 0.25 * log2(max(dot(p.dx.xz, p.dx.xz) * dot(p.dy.xz, p.dy.xz), 1e-12));
  let close = select(0.0, 1.0 - smoothstep(CLOSE_FAR.x, CLOSE_FAR.y, footprint), look(LOOK_MATTER));
  let ahead = l.shares.xy - l.shares.z;
  let weights = ahead * ahead;
  let least = LEAST * weights.x;
  var texel = matterSample(l.layers.x, world, level, close);
  if (weights.y > least) {
    let other = matterSample(l.layers.y, world, level, close);
    let over = (weights.y - least) * exp2((other.z - texel.z) / MEETING);
    texel = mix(texel, other, over / (weights.x + over));
  }
  return Matter(texel.xy * MATTER_SLOPE * second.w, 0.4 * texel.w * second.w);
}
