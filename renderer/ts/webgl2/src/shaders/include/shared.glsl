// The GLSL ES 3.00 every program shares, written by hand from webgpu's WGSL.
// The uniform block `frame` is WGSL's `struct Frame` member for member (std140
// lays out a mat4 and vec4/uvec4 exactly as WGSL does), so the frame builder's
// uniforms upload as they are. What WebGPU reads from storage buffers comes
// here from instanced vertex attributes and from data textures read with texelFetch.
//
// Clip space: the CPU side builds WebGPU's matrices (depth 0..1), so culling
// and picking stay as they are; every vertex shader maps depth to GL's -1..1
// at the end (toGl). Window y is up in GL: pixel() gives WebGPU's (y down)
// where a pattern depends on it (the dither).
//
// Declarations and functions both stages may use (webgpu's include/frame.wgsl functions).
#include "precision.glsl"
#include "frame.glsl"

const uint FX_SKY_LIGHT = 2u;
const uint FX_HAZE = 4u;
const uint FX_WATER_SKY = 8u;
const uint FX_WATER_WAVES = 256u;
const uint FX_WATER_REFRACTION = 512u;
const uint FX_EXPLOSION_SHAPES = 16u;
const uint FX_GROUND_SPECULAR = 32u;
const uint FX_NORMAL_MAPS = 64u;
const uint FX_GROUND_NORMALS = 128u;
const uint FX_UNIT_STATE_NOISE = 1024u;
const uint FX_FINE_FIRE = 2048u;
// What is beyond the map (frame-uniforms.ts Outside), bits of frame.terrain.z.
const uint OUTSIDE_ENDLESS_OCEAN = 1u;
const uint OUTSIDE_VOID_WATER = 2u;
const vec3 HAZE_COLOUR = vec3(0.62, 0.68, 0.76);
const vec3 SKY = vec3(SCENE_SKY_R, SCENE_SKY_G, SCENE_SKY_B);
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec3 SKY_ABOVE = vec3(1.12, 1.16, 1.26);
const vec3 GROUND_BELOW = vec3(0.66, 0.62, 0.56);

const uint CLASS_TERRAIN = 1u;
const uint CLASS_WATER = 2u;
const uint CLASS_UNIT = 3u;
const uint CLASS_MARKER = 4u;
const uint CLASS_MODEL = 5u;
const uint CLASS_SHOT = 6u;
const uint CLASS_EFFECT = 7u;
const uint CLASS_BAR = 8u;
const uint CLASS_FEATURE = 9u;
const uint CLASS_ICON = 10u;
const uint CLASS_BUILD = 11u;
const uint CLASS_SELECTION = 12u;
const uint CLASS_ORDER = 13u;

// Looks (scene's quality.ts ULTRA_LOOKS), bits of frame.quality.y; more in looks.glsl.
const uint LOOK_BEYOND = 256u;
const uint LOOK_WATER = 1024u;
const uint LOOK_BLASTS = 4096u;
const uint LOOK_SHOTS = 8192u;
const uint LOOK_GLOW = 16384u;
const uint LOOK_SMOKE = 32768u;

const int TABLE_WIDTH = 1024; // texels a row of a data texture (backend/tables.ts)

bool effect(uint bit) {
  return (frame.quality.x & bit) != 0u;
}

// Only the programs built for the looks have them (backend/look-programs.ts, which defines LOOKS):
// in all others look() is false when they are compiled, and what it guards is gone. What is long or
// reads a sampler of its own is left out with #ifdef LOOKS besides.
#ifdef LOOKS
bool look(uint bit) {
  return (frame.quality.y & bit) != 0u;
}
#else
#define look(bit) false
#endif

#include "looks.glsl"

bool outsideHas(uint bit) {
  return (frame.terrain.z & bit) != 0u;
}

// webgpu's include/frame.wgsl skyAt.
vec3 skyAt(vec3 d) {
  float share = (1.0 - smoothstep(float(SCENE_PLANE_FULL), float(SCENE_PLANE_NONE), d.y)) * frame.outside.w;
  return mix(mix(SKY, frame.sky.rgb, frame.sky.w), frame.outside.rgb, share);
}

bool classMode() {
  return frame.mode.x == 1u;
}

vec3 skyLight(vec3 n) {
  if (!effect(FX_SKY_LIGHT)) return vec3(1.0);
  return mix(GROUND_BELOW, SKY_ABOVE, clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
}

// webgpu's include/frame.wgsl airColour: the map's sky, or a plain haze, between dusk and full day.
vec3 airColour() {
  vec3 sky = mix(HAZE_COLOUR, frame.sky.rgb, frame.sky.w);
  return sky * clamp(0.55 / max(dot(sky, LUMA), 0.05), 0.6, 1.6);
}

float hazeAt(vec3 p) {
  if (!effect(FX_HAZE)) return 0.0;
  return clamp((distance(frame.eye.xyz, p) - frame.haze.x) * frame.haze.y, 0.0, 1.0) * frame.haze.z;
}

vec3 hazed(vec3 colour, vec3 p) {
  return mix(toned(colour), HAZE_COLOUR, hazeAt(p));
}

vec3 rotateBy(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

vec4 classColour(uint kind, uint team) {
  return vec4(float(kind) / 255.0, float(team) / 255.0, 0.0, 1.0);
}

vec3 lit(vec3 c, vec3 normal, float ambient) {
  float diffuse = max(dot(normalize(normal), frame.sun.xyz), 0.0);
  return c * (ambient + (1.0 - ambient) * diffuse);
}

vec2 mapSize() {
  return vec2(float(frame.terrain.x - 1u), float(frame.terrain.y - 1u)) * frame.terrainScale.x;
}

// Texel t of a data texture laid out in rows of TABLE_WIDTH (backend/tables.ts).
vec4 tableTexel(sampler2D table, int t) {
  return texelFetch(table, ivec2(t % TABLE_WIDTH, t / TABLE_WIDTH), 0);
}
