// Scorch marks (scene effects/craters.ts): BAR's decal widget's ground scars
// (luaui/Shaders/decals_gl4.*), each a square of GRID × GRID cells laid on
// the ground, its texture's rectangle of the decal atlas turned by its
// rotation. It fades in, holds at most its max alpha, fades out at its decay;
// its heat cools after its sustain, glowing as a black body would. 
//
// Marks on one spot multiply, so each is drawn the thinner the larger its crowd is, the
// alphas of the others on it (craters.ts): n of alpha a sum up to n a / (1 + CROWDING (n - 1) a),
// which stays below about 1 / CROWDING however many they are. As they fade their
// sum stays at that limit for long, so a crowded one fades later, but ends when it would alone.
// The glow is each one's own.
//
// The widget colours the texture by the minimap and lights it by its normals;
// here the texture's brightness scales the ground drawn under it, so that it
// takes the ground's own colour and light (one draw, no texture of the map):
// the blend keeps glow + ground × (1 - a + a × 1.6 × brightness), where 1.6 is
// the widget's colour modulation (minimap × 2, then × 0.8).
//
// Its normals light it as the widget does: brighter where they lean towards the
// sun, darker where away, against the ground as it is under the mark, whose light
// the picture has already (sunward).
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/ground-at.wgsl"

@group(0) @binding(2) var<storage, read> craters: array<vec4f>; // CRATER_FLOATS / 4 each
@group(0) @binding(3) var atlas: texture_2d<f32>;
@group(0) @binding(4) var normals: texture_2d<f32>; // rgb: the scar's normal, up in b; alpha: where it glows
@group(0) @binding(5) var atlasSampler: sampler;

const GRID = 8u;
const LIFT = 1.5; // elmos above the ground
const MODULATION = 1.6;
const CROWDING = 0.3;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) alphaHeat: vec3f, // alpha, temperature, the glow's alpha
  @location(2) @interpolate(flat) glowAdd: f32,
  @location(3) sunward: vec3f,
}

// The corner of the grid's cell that vertex `index` is on, in [-1, 1].
fn gridCorner(index: u32) -> vec2f {
  let cell = index / 6u;
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
  let c = vec2u(cell % GRID, cell / GRID) + corners[index % 6u];
  return vec2f(c) / f32(GRID) * 2.0 - 1.0;
}

// The sun's direction in the texture's own frame, times its light: dotted with a normal
// of the texture it is the light on that normal laid over the ground's normal `n`
// (the widget's ReOrientNormalUnpacked, worked out for the dot product), and its z
// that of the bare ground. The texture's x points along `turn`, its y up the image.
fn sunward(n: vec3f, turn: vec2f) -> vec3f {
  let sun = frame.sun.xyz;
  let t = vec3f(n.x, n.y + 1.0, n.z);
  let lean = t.xz * (dot(sun, t) / t.y) - sun.xz;
  return vec3f(-dot(turn, lean), dot(vec2f(-turn.y, turn.x), lean), dot(sun, n)) * 2.0 * frame.terrainScale.w;
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let shape = craters[instance * 5u];      // x, z, radius, rotation
  let rect = craters[instance * 5u + 1u];  // u0, u1, v0, v1
  let fade = craters[instance * 5u + 2u];  // born, alpha start, alpha decay, max alpha
  let heat = craters[instance * 5u + 3u];  // heat start, heat decay, glow sustain, glow add
  let more = craters[instance * 5u + 4u];  // fade-in frames; crowd: from, to, since
  let c = gridCorner(index);
  let turn = vec2f(cos(shape.w), sin(shape.w));
  let p = shape.xy + vec2f(c.x * turn.x - c.y * turn.y, c.x * turn.y + c.y * turn.x) * shape.z * 0.5;
  let life = frame.shots.x - fade.x;
  let strength = min(1.0, life / more.x) * fade.y - life * fade.z;
  let alpha = clamp(strength, 0.0, fade.w);
  let crowd = mix(more.y, more.z, saturate((frame.shots.x - more.w) / more.x));
  let thinned = clamp(strength * (1.0 + crowd), 0.0, fade.w) / (1.0 + CROWDING * crowd);
  let hot = heat.x * exp(-0.033 * max(life - heat.z, 0.0) * heat.y);
  var out: Out;
  out.position = frame.viewProjection * vec4f(p.x, groundAt(p.x, p.y) + LIFT, p.y, 1.0);
  out.uv = mix(rect.xz, rect.yw, c * 0.5 + 0.5);
  out.alphaHeat = select(vec3f(thinned, hot, alpha), vec3f(0.0), life < 0.0);
  out.glowAdd = heat.w;
  let vertex = vec2i(round(p / frame.terrainScale.x));
  out.sunward = sunward(normalize(gridNormal(vertex.x, vertex.y, 1)), turn);
  return out;
}

// The widget's black body colour of a temperature (K), dark below 300 K.
fn temperature(kelvin: f32) -> vec3f {
  let t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
  var c: vec3f;
  if (t <= 66.0) {
    c = vec3f(1.0, 0.39008157 * log(t) - 0.63184144, 0.0);
  } else {
    c = vec3f(1.29293619 * pow(t - 60.0, -0.13320476), 1.12989086 * pow(t - 60.0, -0.07551485), 1.0);
  }
  if (t > 19.0 && t < 66.0) { c.z = 0.54320679 * log(t - 10.0) - 1.19625409; }
  return clamp(c, vec3f(0.0), vec3f(1.0)) * clamp((kelvin - 300.0) * 0.0005, 0.0, 1.0);
}

// How much brighter the scar's normal is lit than the ground under it.
fn relief(packed: vec3f, sunward: vec3f) -> f32 {
  let normal = select(packed * 2.0 - 1.0, vec3f(0.0, 0.0, 1.0), dot(packed, vec3f(1.0)) < 0.001); // no normal there
  return max(1.0 + dot(normal, sunward), 0.0) / (1.0 + max(sunward.z, 0.0));
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { discard; }
  let tex = textureSample(atlas, atlasSampler, in.uv);
  let a = tex.a * tex.a * in.alphaHeat.x;
  if (a < 0.003 && in.alphaHeat.y < 300.0) { discard; }
  let scar = textureSample(normals, atlasSampler, in.uv);
  let brightness = dot(tex.rgb, vec3f(0.299, 0.587, 0.114)) * relief(scar.rgb, in.sunward);
  let glowChannel = scar.a * tex.a;
  let hot = temperature(in.alphaHeat.y * glowChannel);
  let glow = hot * glowChannel * 12.0 * in.alphaHeat.z + in.glowAdd * dot(hot, vec3f(1.0)) * hot * in.alphaHeat.z;
  return vec4f(glow, 1.0 - a + a * MODULATION * brightness);
}
