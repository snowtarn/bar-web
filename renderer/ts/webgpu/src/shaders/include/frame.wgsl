// The per-frame uniforms every shader reads, and the helpers they share.
//
// In class mode (frame.mode.x == 1) every fragment writes what it is instead of
// its colour: red = class (CLASS_* in pixel-census.ts), green = team. Tests read
// that back to tell terrain, water, unit boxes, models, markers and teams apart
// exactly; models also write how much of the pixel is team colour (blue).
struct Frame {
  viewProjection: mat4x4f,
  sun: vec4f,          // direction towards the sun (xyz), ambient light (w)
  terrain: vec4u,      // heightmap width, height (vertices), what is beyond the map (OUTSIDE_* bits), unused
  terrainScale: vec4f, // square size, lowest height, highest height, the sun's strength on the ground (frame-uniforms.ts setGroundSun)
  viewport: vec4f,     // width and height in pixels, marker size in pixels, pixels per world unit at distance 1
  water: vec4f,        // (water-look.ts) surface colour (rgb), 1 if the map has water
  mode: vec4u,         // class mode, terrain textured, markers on, unused
  eye: vec4f,          // camera position (xyz)
  modelAmbient: vec4f, // models: ambient light (rgb), specular exponent (w)
  modelDiffuse: vec4f, // models: sun light (rgb)
  modelSpecular: vec4f, // models: specular light (rgb)
  pieces: vec4f,       // models: how far the pieces are from their previous towards their current pose (x), the map's tone: its lift (y), middle (z) and contrast (w) (map-tone.ts)
  shots: vec4f,        // shots: the simulation time drawn, in frames (x)
  view: vec4f,         // one ally team's view: shown (x 1), grid width, height, cell size (elmos)
  quality: vec4u,      // effect bits (quality.ts Effect), the looks tried out (Quality.look)
  haze: vec4f,         // haze: distance it starts at, 1 / distance to its most, its most, the share of its light the map's ground gets (w) (map-tone.ts)
  fog: vec4f,          // the fog's blend from the grid shown to the newest (x), the coverage view on (y)
  waterAbsorb: vec4f,  // the sea floor's colour lost per elmo (rgb), surface alpha
  waterBase: vec4f,    // the sea floor's colour at the surface (rgb), ambient factor
  waterMin: vec4f,     // the sea floor's least colour (rgb), specular power
  waterSpecular: vec4f, // specular colour times its factor (rgb), Fresnel minimum
  waterFresnel: vec4f, // Fresnel maximum, power, the simulation time drawn (frames, waves), unused
  outside: vec4f,      // (map-surroundings.ts) the map's water plane colour (rgb), 1 if it sets one
  ui: vec4f,           // the bars' scale (x) and height factor (y) (frame-uniforms.ts setBars), the selection rings' opacity (z), the fog's strength (w) (setLooks)
  sky: vec4f,          // the map's sky and horizon colour (rgb), 1 if it sets one (frame-uniforms.ts setSky)
  shadow: mat4x4f,     // world to the shadow map's clip space (shadow-view.ts)
  shadowLook: vec4f,   // (setShadow) 1 if a shadow map is drawn, how dark its shadows are, the offset out of a surface's own shadow, a texel's share of its side
  lights: vec4f,       // the light map: its middle (x, z), one over half its sides (0: no lights) (light-view.ts)
}
@group(0) @binding(0) var<uniform> frame: Frame;

// The quality ladder's shader effects (quality.ts Effect), each a bit of frame.quality.x.
const FX_SKY_LIGHT = 2u;
const FX_HAZE = 4u;
const FX_WATER_SKY = 8u;
const FX_WATER_WAVES = 256u;
const FX_WATER_REFRACTION = 512u;
const FX_EXPLOSION_SHAPES = 16u;
const FX_GROUND_SPECULAR = 32u;
const FX_NORMAL_MAPS = 64u;
const FX_GROUND_NORMALS = 128u;
const FX_UNIT_STATE_NOISE = 1024u;
// What is beyond the map (frame-uniforms.ts Outside), bits of frame.terrain.z.
const OUTSIDE_ENDLESS_OCEAN = 1u;
const OUTSIDE_VOID_WATER = 2u;
const HAZE_COLOUR = vec3f(0.62, 0.68, 0.76);
const SKY = vec3f(SCENE_SKY_R, SCENE_SKY_G, SCENE_SKY_B);
const LUMA = vec3f(0.2126, 0.7152, 0.0722);
const SKY_ABOVE = vec3f(1.12, 1.16, 1.26); // ambient from the sky, as a factor of the ambient light
const GROUND_BELOW = vec3f(0.66, 0.62, 0.56); // and from the ground below

const LOOK_BEYOND = 256u; // the land beyond the map: calm and hazy
const LOOK_CLOUDS = 512u; // the shadows of clouds
const LOOK_WATER = 1024u; // depth colour, foam at the shore, livelier light
const LOOK_AIR = 2048u; // haze tuned to the tilted view

// Whether a look being tried out is on (a bit of Quality.look).
const LOOK_BLASTS = 4096u;
const LOOK_SHOTS = 8192u;
const LOOK_GLOW = 16384u;
const LOOK_SMOKE = 32768u;
const LOOK_SHOT_SHAPES = 1048576u; // shots round, pointed and hot inside
fn look(bit: u32) -> bool {
  return (frame.quality.y & bit) != 0u;
}

#include "looks.wgsl"

fn effect(bit: u32) -> bool {
  return (frame.quality.x & bit) != 0u;
}

// Ambient light by a surface's normal: more from the sky above than from the
// ground below (about 1 on average), or plain ambient without the effect.
fn skyLight(n: vec3f) -> vec3f {
  if (!effect(FX_SKY_LIGHT)) { return vec3f(1.0); }
  return mix(GROUND_BELOW, SKY_ABOVE, clamp(n.y * 0.5 + 0.5, 0.0, 1.0));
}

// How much of the haze is over world point p (0..1), by its distance from the camera.
fn hazeAt(p: vec3f) -> f32 {
  if (look(LOOK_AIR)) { return airAt(p); }
  if (!effect(FX_HAZE)) { return 0.0; }
  return clamp((distance(frame.eye.xyz, p) - frame.haze.x) * frame.haze.y, 0.0, 1.0) * frame.haze.z;
}

// A colour at world point p faded towards the haze.
fn hazed(colour: vec3f, p: vec3f) -> vec3f {
  return mix(toned(colour), hazeColour(), hazeAt(p));
}

fn hazeColour() -> vec3f {
  return select(HAZE_COLOUR, airColour(), look(LOOK_AIR));
}

// The air's colour: the map's sky, or a plain haze where it sets none, between dusk and full day.
fn airColour() -> vec3f {
  let sky = mix(HAZE_COLOUR, frame.sky.rgb, frame.sky.w);
  return sky * clamp(0.55 / max(dot(sky, LUMA), 0.05), 0.6, 1.6);
}

// How much air lies over world point p: none straight below the camera, more the further off
// it is against the camera's height, and more in the valleys than on the hills.
fn airAt(p: vec3f) -> f32 {
  let above = max(frame.eye.y - p.y, 1.0);
  let slant = distance(frame.eye.xyz, p) / above - 1.2;
  let far = 1.0 - exp(-1.1 * max(slant, 0.0));
  let low = exp(-max(p.y, 0.0) / AIR_HEIGHT);
  return AIR_MOST * far * mix(0.55, 1.0, low);
}
const AIR_HEIGHT = 300.0; // elmos over which the air thins
const AIR_MOST = 0.5;

const CLASS_TERRAIN = 1u;
const CLASS_WATER = 2u;
const CLASS_UNIT = 3u;
const CLASS_MARKER = 4u;
const CLASS_MODEL = 5u;
const CLASS_SHOT = 6u;
const CLASS_EFFECT = 7u;
const CLASS_BAR = 8u;
const CLASS_FEATURE = 9u;
const CLASS_ICON = 10u;
const CLASS_BUILD = 11u;
const CLASS_SELECTION = 12u;
const CLASS_ORDER = 13u;

// v rotated by the unit quaternion q.
fn rotateBy(q: vec4f, v: vec3f) -> vec3f {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

fn classColour(kind: u32, team: u32) -> vec4f {
  return vec4f(f32(kind) / 255.0, f32(team) / 255.0, 0.0, 1.0);
}

// A 4x4 ordered-dither threshold in (0, 1) for a pixel: where a model and its
// marker are dissolved into each other, the model keeps the pixels whose
// threshold is below its fade, the marker the others.
fn dither(pixel: vec2f) -> f32 {
  let bayer = array(0u, 8u, 2u, 10u, 12u, 4u, 14u, 6u, 3u, 11u, 1u, 9u, 15u, 7u, 13u, 5u);
  let p = vec2u(pixel) % 4u;
  return (f32(bayer[p.y * 4u + p.x]) + 0.5) / 16.0;
}

fn lit(colour: vec3f, normal: vec3f, ambient: f32) -> vec3f {
  let diffuse = max(dot(normalize(normal), frame.sun.xyz), 0.0);
  return colour * (ambient + (1.0 - ambient) * diffuse);
}

// Whether the map's surroundings are drawn with `bit` (an OUTSIDE_* flag).
fn outsideHas(bit: u32) -> bool {
  return (frame.terrain.z & bit) != 0u;
}

// The sky in direction d (normalised, from the eye): the scene's sky, and below the
// horizon the map's water plane colour as the engine's sky mixes it in (map-surroundings.ts).
fn skyAt(d: vec3f) -> vec3f {
  let share = (1.0 - smoothstep(f32(SCENE_PLANE_FULL), f32(SCENE_PLANE_NONE), d.y)) * frame.outside.w;
  return mix(mix(SKY, frame.sky.rgb, frame.sky.w), frame.outside.rgb, share);
}

fn mapSize() -> vec2f {
  return vec2f(f32(frame.terrain.x - 1u), f32(frame.terrain.y - 1u)) * frame.terrainScale.x;
}
