// The particles of Ultra's explosions and its smoke in the sun (webgpu's cloud.wgsl), for cloud.frag,
// whose vColour, vLocal and vSeed they are drawn from.
flat in vec3 vSun;    // towards the sun: across, up and towards the eye
flat in vec3 vGround; // the ground's own colour under it

const uint SHAPE_SPARK = 8u;
const uint SHAPE_BILLOW = 9u;
const uint SHAPE_DUST = 10u;
const uint SHAPE_EARTH = 11u;
const uint SHAPE_JET = 12u;
const uint SHAPE_CLOD = 13u;
const uint SHAPE_CHIP = 14u;
const uint SHAPE_WAVE = 15u;

const vec3 SMOKE_TONE = vec3(0.2, 0.19, 0.185); // what burnt fuel's smoke gives back of the light
const float DUST_TONE = 1.15; // dust in the air against the ground it is from

// How thick a lump of smoke is at `at` (its square's -1..1): a ball with cauliflower edges.
float lump(vec2 at, float seed) {
  float coarse = noise(at * 1.7 + seed * 97.0);
  float fine = noise(at * 4.3 + seed * 41.0 + coarse);
  float ragged = length(at) + 0.75 * (coarse - 0.5) + 0.35 * (fine - 0.5);
  return 1.0 - smoothstep(0.15, 0.85, ragged);
}

// The light on it: as on a ball, uneven where its thickness changes.
vec3 lumpLight(vec2 at, float thick, float seed, vec3 sun) {
  float apart = 0.12;
  vec2 slope = vec2(thick - lump(at + vec2(apart, 0.0), seed), thick - lump(at + vec2(0.0, apart), seed));
  vec3 ball = vec3(at * 0.9 + slope * 1.6, sqrt(max(1.0 - dot(at, at), 0.0)) * 0.8 + 0.2);
  float facing = dot(normalize(ball), sun) * 0.65 + 0.35;
  return frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(facing, 0.0) * 1.25;
}

const vec3 SOIL = vec3(1.2, 0.97, 0.74); // what lies under the grass: its colour, at the ground's brightness

// Earth in the air: as bright against the ground as vColour.r, as grey as vColour.g.
vec3 earthTone() {
  float brightness = dot(vGround, vec3(0.3, 0.5, 0.2));
  vec3 soil = mix(vGround, brightness * SOIL, 0.65);
  return mix(soil, vec3(brightness * 0.5 + 0.3), vColour.g) * vColour.r;
}

vec4 earthColour() {
  float thick = lump(vLocal, vSeed);
  float a = vColour.a * thick;
  return vec4(earthTone() * lumpLight(vLocal, thick, vSeed, vSun) * a, a);
}

// A plume of dirt: narrow where it comes from, wide and torn into grains at its head.
vec4 jetColour() {
  float along = vLocal.y * 0.5 + 0.5;
  float clumps = noise(vec2(vLocal.x * 2.2, along * 6.0) + vSeed * 97.0);
  float grains = noise(vec2(vLocal.x * 7.0, along * 26.0) + vSeed * 41.0 + clumps);
  float width = mix(0.22, 1.0, along) * (1.0 - smoothstep(0.6, 1.0, along));
  float inside = width + 0.9 * (clumps - 0.5) + 0.9 * (grains - 0.5) * (0.4 + along) - abs(vLocal.x);
  float edges = smoothstep(0.0, 0.12, along) * smoothstep(1.0, 0.85, abs(vLocal.x));
  float a = vColour.a * smoothstep(0.0, 0.2, inside) * edges * (0.65 + 0.35 * clumps);
  float facing = clamp(0.5 + 0.5 * vLocal.x * vSun.x + 1.3 * (grains - 0.5), 0.0, 1.4);
  vec3 light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * facing;
  return vec4(earthTone() * light * a, a);
}

// A tumbling lump: a lozenge that turns with its age (vColour.g), of earth or of metal.
vec4 tumbling(uint shape) {
  float turn = (vSeed + vColour.g * (2.0 + 3.0 * vSeed)) * 6.283;
  float c = cos(turn);
  float s = sin(turn);
  vec2 at = vec2(c * vLocal.x - s * vLocal.y, s * vLocal.x + c * vLocal.y);
  float slim = shape == SHAPE_CHIP ? 2.0 : 1.2;
  if (abs(at.x + 0.35 * at.y) + abs(at.y) * slim + 0.4 * max(at.x, 0.0) > 0.95) discard;
  float facing = 0.5 + 0.5 * sin(turn * 3.0 + vSeed * 40.0);
  vec3 light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * facing;
  if (shape == SHAPE_CLOD) return vec4(vGround * SOIL * vColour.r * light, 1.0);
  vec3 steel = vec3(0.17, 0.175, 0.19) * light + frame.modelDiffuse.rgb * pow(facing, 24.0) * 0.4;
  return vec4(mix(steel, vec3(2.2, 1.0, 0.25), vColour.r), 1.0);
}

// The ring of a shock wave: dust behind a sharp front, torn along its way.
vec4 waveColour() {
  float r = length(vLocal);
  vec2 way = vLocal / max(r, 0.01);
  float torn = noise(way * 3.5 + vSeed * 97.0) * 0.6 + noise(way * 11.0 + vSeed * 41.0) * 0.4;
  float front = 0.88 + 0.2 * (torn - 0.5);
  float ring = smoothstep(front - 0.2, front - 0.02, r) * (1.0 - smoothstep(front, front + 0.04, r));
  float a = vColour.a * ring * smoothstep(0.2, 0.75, torn);
  vec3 light = frame.modelAmbient.rgb + frame.modelDiffuse.rgb * 0.9;
  return vec4(earthTone() * light, 1.0) * min(a, 1.0);
}

vec4 sparkGlow(vec2 local, vec3 colour) {
  float across = 1.0 - abs(local.x);
  return vec4(colour * across * (0.5 + 0.5 * local.y), 0.0);
}

// The light of fire this hot: dark red, orange, yellow, white at 1.
vec3 burning(float heat) {
  float h = clamp(heat, 0.0, 1.2);
  return vec3(1.35 * smoothstep(0.08, 0.6, h), 1.0 * smoothstep(0.22, 0.95, h), 0.75 * smoothstep(0.6, 1.1, h));
}

// Smoke with fire in it (vColour: how hot the fire is, the smoke's opacity), or dust.
vec4 lumpColour(uint shape) {
  float seed = vSeed;
  float thick = lump(vLocal, seed);
  float a = vColour.a * thick;
  vec3 light = lumpLight(vLocal, thick, seed, vSun);
  vec3 tone = shape == SHAPE_DUST ? vGround * DUST_TONE : SMOKE_TONE;
  float billows = noise(vLocal * 2.6 + seed * 13.0);
  float veins = 0.6 * billows + 0.4 * noise(vLocal * 6.3 + seed * 53.0 + billows);
  float heat = vColour.r * thick * (0.6 + 0.65 * veins);
  return vec4(tone * light * a + burning(heat) * a, a);
}

// BAR's smoke in the sun: its own colour brighter on the lit side of its lumps, never as dark as soot.
vec3 litSmoke(vec3 colour, float a) {
  vec3 light = lumpLight(vLocal, lump(vLocal, vSeed), vSeed, vSun);
  return max(colour, SMOKE_TONE * a) * light;
}

// The shapes only the looks have: 8 to 15.
bool ofLooks(uint shape) {
  return shape >= SHAPE_SPARK && shape <= SHAPE_WAVE;
}

vec4 lookColour(uint shape) {
  if (shape == SHAPE_SPARK) return sparkGlow(vLocal, vColour.rgb);
  if (shape == SHAPE_JET) return jetColour();
  if (shape == SHAPE_CLOD || shape == SHAPE_CHIP) return tumbling(shape);
  if (length(vLocal) >= 1.0) discard;
  if (shape == SHAPE_WAVE) return waveColour();
  if (shape == SHAPE_EARTH) return earthColour();
  return lumpColour(shape);
}
