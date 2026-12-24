// Shots, effects and nano streams (webgpu's include/shot-common.wgsl): camera-facing
// quads that glow (added to what is behind). Projectiles and effects are the frame
// builder's decoded instances (shot-instances.ts) as vertex attributes; the weapons'
// looks (tables.ts weaponData) a data texture.
uniform sampler2D weapons;
uniform int weaponCount; // WGSL's arrayLength(&weapons) / WEAPON_TEXELS
const int WEAPON_TEXELS = 7; // tables.ts WEAPON_FLOATS / 4
out vec4 vColour;
out vec2 vLocal; // across (-1..1) and along (0..1) the quad
flat out uint vClass;
flat out uint vRound;
out vec3 vPlace; // a piece of smoke's (LOOK_SMOKE); a shell's trail and grain (glow.frag shellColour)

const uint ROUND = 1u;
const uint SHAPED = 2u;
const uint FLAME = 3u;
const uint GLOW = 4u;
const uint SMOKE = 5u;
const uint BUBBLE = 6u;
const uint HALO = 8u;   // the glow around a muzzle
const uint BLAZE = 9u;
const uint COMET = 10u;
const uint WAKE = 15u;
const uint LIGHTNING = 11u;
const uint STREAK = 12u; // the light around a shot and behind it
const uint SHELL = 13u;
const uint SHELL_GLOW = 14u;

float visibleWidth(float width, vec3 p, float minPixels) {
  return max(width, minPixels * length(frame.eye.xyz - p) / frame.viewport.w);
}

// Corner c (0..5) of a quad from a to b, width w, facing the camera.
void segmentCorner(vec3 a, vec3 b, float w, int c) {
  float along = c == 1 || c == 2 || c == 4 ? 1.0 : 0.0;
  float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
  vec3 mid = (a + b) * 0.5;
  vec3 dir = b - a;
  if (dot(dir, dir) < 1e-6) dir = vec3(0.0, 1.0, 0.0);
  vec3 toEye = frame.eye.xyz - mid;
  vec3 across = cross(dir, toEye);
  if (dot(across, across) < 1e-6) across = vec3(1.0, 0.0, 0.0);
  vec3 ends = normalize(dir) * w * 0.5 * (along * 2.0 - 1.0);
  vec3 world = mix(a, b, along) + ends + normalize(across) * side * w * 0.5;
  gl_Position = clipOf(world);
  vLocal = vec2(side, along);
}

// Corner c (0..5) of a shot's quad (webgpu's cometCorner). vColour.a: one over its tail's length in half widths.
void cometCorner(vec3 tail, vec3 head, float w, int c) {
  bool along = c == 1 || c == 2 || c == 4;
  float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
  vec3 toEye = normalize(frame.eye.xyz - head);
  vec3 across = cross(toEye, tail - head);
  float seen = length(across);
  vec3 right = seen > 1e-3 ? across / seen : normalize(cross(toEye, vec3(0.6, 0.0, 0.8)));
  vec3 back = cross(right, toEye);
  float radius = w * 0.5;
  vec3 end = tail + back * max(radius - seen, 0.0);
  vec3 world = (along ? head - back * radius : end) + right * side * radius;
  float tailLength = max(seen / radius, 1.0);
  gl_Position = clipOf(world);
  vLocal = vec2(side, along ? 1.0 : -tailLength);
  vColour.a = 1.0 / tailLength;
}

// Corner c (0..5) of a lightning's quad (webgpu's lightningCorner).
const float LIGHTNING_REACH = 36.0;
void lightningCorner(vec3 a, vec3 b, int seed, vec3 colour, int c) {
  float reach = visibleWidth(LIGHTNING_REACH, a, 12.0);
  vec3 away = b - a;
  vec3 inset = away * 0.5 * min(reach / max(length(away), 1e-3), 0.98);
  segmentCorner(a + inset, b - inset, reach, c);
  vLocal.y = float(seed % 64) + 0.001 + 0.998 * vLocal.y;
  vRound = LIGHTNING;
  vColour = vec4(colour, visibleWidth(1.0, a, 1.5) / reach);
}

// Corner c (0..5) of a square of side size around p, facing the camera.
vec2 squareCorner(int c) {
  return vec2(c == 2 || c == 4 || c == 5 ? 1.0 : -1.0, c == 1 || c == 2 || c == 4 ? 1.0 : -1.0);
}

vec3 facingCorner(vec3 p, float size, vec2 corner) {
  vec3 toEye = normalize(frame.eye.xyz - p);
  vec3 right = cross(vec3(0.0, 1.0, 0.0), toEye);
  if (dot(right, right) < 1e-6) right = vec3(1.0, 0.0, 0.0);
  right = normalize(right);
  vec3 up = cross(toEye, right);
  return p + (right * corner.x + up * corner.y) * size * 0.5;
}

// Corner c (0..5) of a shell's quad (webgpu's shellCorner).
const float SHELL_AHEAD = 0.55;
const float SHELL_BEHIND = 1.0;
void shellCorner(vec3 at, vec3 forward, float radius, float longer, float trail, int c) {
  vec3 toEye = normalize(frame.eye.xyz - at);
  vec3 across = cross(toEye, forward);
  float seen = length(across);
  vec3 right = seen > 1e-3 ? across / seen : normalize(cross(toEye, vec3(0.6, 0.0, 0.8)));
  vec3 ahead = cross(right, toEye);
  float halfLength = radius * length(vec2(longer * seen, sqrt(max(1.0 - seen * seen, 0.0))));
  float trailLength = trail * seen / halfLength;
  vec2 corner = squareCorner(c);
  float along = corner.y > 0.0 ? SHELL_AHEAD : -max(SHELL_BEHIND, trailLength);
  gl_Position = clipOf(at + right * corner.x * radius + ahead * along * halfLength);
  vLocal = vec2(corner.x, along);
  vPlace = vec3(trailLength, 0.0, 0.0);
}

// Corner c (0..5) of a torpedo's wake (webgpu's wakeCorner).
const float WAKE_FRAMES = 5.5;
const float WAKE_DEPTH = 90.0;
void wakeCorner(vec3 tail, vec3 head, vec2 ages, float radius, float seed, int c) {
  bool newer = c == 1 || c == 2 || c == 4;
  float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
  vec3 end = newer ? head : tail;
  vec3 across = cross(head - tail, frame.eye.xyz - end);
  across = dot(across, across) > 1e-8 ? normalize(across) : vec3(1.0, 0.0, 0.0);
  float reach = 0.5 * visibleWidth(2.0 * radius, end, 2.5);
  gl_Position = clipOf(end + across * side * reach);
  vLocal = vec2(side, 1.0 - (newer ? ages.y : ages.x) / WAKE_FRAMES);
  vRound = WAKE;
  vColour = vec4(seed * 7.3 + mod(frame.shots.x, 512.0) * 0.7, exp(min(end.y, 0.0) / WAKE_DEPTH), 0.0, 1.0);
}

float shellGrain(float radius, vec3 at) {
  return smoothstep(2.0, 14.0, radius * frame.viewport.w / length(frame.eye.xyz - at));
}

// Corner c (0..5) of a tongue of fire around p (webgpu's tongueCorner).
void tongueCorner(vec3 p, vec3 way, float size, float stretch, int c) {
  vec3 toEye = normalize(frame.eye.xyz - p);
  vec3 right = cross(way, toEye);
  if (dot(right, right) < 1e-6) right = cross(vec3(0.6, 0.0, 0.8), toEye);
  right = normalize(right);
  vec2 corner = squareCorner(c);
  gl_Position = clipOf(p + (right * corner.x + cross(toEye, right) * corner.y * stretch) * size * 0.44);
  vLocal = vec2(corner.x, (corner.y + 1.0) * 0.5);
}

void discCorner(vec3 p, float size, int c) {
  vec2 corner = squareCorner(c);
  gl_Position = clipOf(facingCorner(p, size, corner));
  vLocal = vec2(corner.x, (corner.y + 1.0) * 0.5);
}

vec4 weaponTexel(uint weapon, int k) {
  return tableTexel(weapons, int(weapon) * WEAPON_TEXELS + k);
}

// The weapon's flame (length, half width, glow size, how far behind it begins) and smoke
// (lifetime, growth, tone, opacity): weapon-looks.ts.
vec4 weaponFlame(uint weapon) {
  return int(weapon) < weaponCount ? weaponTexel(weapon, 2) : vec4(0.0);
}

vec4 weaponSmoke(uint weapon) {
  return int(weapon) < weaponCount ? weaponTexel(weapon, 3) : vec4(0.0);
}

// The flame's colours (webgpu's weaponFlameColour): 0 at its root, 1 at its tail, 2 of its light.
vec3 weaponFlameColour(uint weapon, int which) {
  return int(weapon) < weaponCount ? weaponTexel(weapon, 4 + which).rgb : vec3(0.0);
}

bool weaponHarmless(uint weapon) {
  return int(weapon) < weaponCount && weaponTexel(weapon, 1).w > 0.5;
}

vec3 kindColour(uint kind) {
  switch (kind) {
    case 1u: case 2u: return vec3(1.0, 0.85, 0.5);
    case 3u: case 4u: return vec3(1.0, 0.3, 0.2);
    case 5u: case 6u: case 7u: return vec3(0.9, 0.9, 1.0);
    case 8u: case 9u: return vec3(1.0, 0.55, 0.1);
    case 10u: case 11u: return vec3(0.5, 0.8, 1.0);
    default: return vec3(0.7, 0.6, 0.5);
  }
}

vec3 weaponColour(uint weapon, uint kind) {
  if (int(weapon) < weaponCount) {
    vec3 c = weaponTexel(weapon, 0).rgb;
    if (dot(c, c) > 0.01) return c;
  }
  return kindColour(kind);
}

vec4 weaponSize(uint weapon) {
  if (int(weapon) < weaponCount) return vec4(weaponTexel(weapon, 0).w, weaponTexel(weapon, 1).xyz);
  return vec4(2.0, 1.0, 8.0, 0.0);
}

void hide() {
  gl_Position = HIDDEN;
  vColour = vec4(0.0);
  vLocal = vec2(0.0);
}
