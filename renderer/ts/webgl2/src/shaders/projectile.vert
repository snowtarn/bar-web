// Projectiles (webgpu's projectile.wgsl).
//
// One instance per projectile slot, with a tail from where it was a moment ago to where it is.
#include "include/vertex.glsl"
#include "include/shot-vertex.glsl"
#include "include/view-grid.glsl"

layout(location = 0) in vec4 positionFrame;     // position, keyframe's frame
layout(location = 1) in vec4 velocityBorn;      // velocity, frame made
layout(location = 2) in vec3 acceleration;
layout(location = 3) in uint kindWeapon;        // kind (0: not drawn, 12: by shards.vert) | weapon << 16

vec3 predicted(float k) {
  return positionFrame.xyz + k * velocityBorn.xyz + (k * (k + 1.0) * 0.5) * acceleration;
}

// How long a shot's tail is (frames) and how wide it is (webgpu's projectile.wgsl tailFrames, shotWidth, comet).
float tailFrames(uint kind, float speed) {
  return kind == 3u ? 1.4 + max(speed - 50.0, 0.0) * 0.035 : 3.0;
}

float shotWidth(uint weapon, uint kind) {
  vec4 size = weaponSize(weapon);
  if (kind == 3u && size.y > 0.0) return 3.2 * size.y;
  return clamp(size.x, 1.5, 6.0) * 2.0;
}

const float MOST_TAIL = 10.0;
const float HIT_FRAMES = 2.0;
// As a streak: the light around it, wider and drawn out further (LOOK_SHOTS).
const float STREAK_WIDER = 3.4;
const float STREAK_FRAMES = 6.0;
void comet(uint weapon, uint kind, vec3 head, float k, bool streak, int corner) {
  vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
  float speed = length(motion);
  if (kind == 3u && speed < 1e-3 && k > HIT_FRAMES) {
    hide();
    return;
  }
  float width = visibleWidth(shotWidth(weapon, kind), head, 7.0);
  float most = (streak ? 2.0 * MOST_TAIL * width : kind == 3u ? 1e4 : MOST_TAIL * width) / max(speed, 1e-3);
  float longest = streak ? STREAK_FRAMES : tailFrames(kind, speed);
  float frames = min(min(longest, frame.shots.x - velocityBorn.w), most);
  vRound = streak ? STREAK : COMET;
  vColour.rgb = weaponColour(weapon, kind);
  cometCorner(head - motion * frames, head, width * (streak ? STREAK_WIDER : 1.0), corner);
}

// A cannon's shell and the faint light around it (webgpu's shell, shellGlow).
const uint CANNON = 1u;
const float LEAST_SHELL_PIXELS = 8.5;
void shell(uint weapon, vec3 head, float k, int corner) {
  vec4 flame = weaponFlame(weapon);
  vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
  float speed = length(motion);
  vec3 forward = speed > 1e-3 ? motion / speed : vec3(0.0, 1.0, 0.0);
  float radius = 0.5 * visibleWidth(2.0 * flame.y, head, LEAST_SHELL_PIXELS);
  float longer = mix(2.2, 6.5, min(speed / 25.0, 1.0));
  float trail = min(flame.x, frame.shots.x - velocityBorn.w) * speed;
  shellCorner(head, forward, radius, longer, trail, corner);
  vRound = SHELL;
  vColour = vec4(weaponColour(weapon, CANNON), fract(float(gl_InstanceID) * 0.618));
  vPlace.yz = vec2(flame.z / flame.y, shellGrain(radius, head));
}

void shellGlow(uint weapon, vec3 head, int corner) {
  float size = weaponFlame(weapon).y;
  discCorner(head, 5.5 * size, corner);
  vRound = SHELL_GLOW;
  vColour = vec4(weaponColour(weapon, CANNON) * (look(LOOK_SHOTS) ? 0.24 : 0.08) * min(size / 5.0, 1.0), 1.0);
}

// A flame thrower's fire (webgpu's blaze): a tongue a shot, two where they are small.
const float BLAZE_WIDTH = 0.17;
const float LOW_BLAZE_WIDTH = 0.145;
const float LOW_BLAZE_END = 0.88;
const float BLAZE_RISE = 0.09;
const float BLAZE_HALF_STEP = 0.8;
void blaze(float range, float k, float second, int corner) {
  float age = frame.shots.x - velocityBorn.w - second * BLAZE_HALF_STEP;
  float speed = length(velocityBorn.xyz);
  float t = age * speed / max(range, 1.0);
  bool fine = effect(FX_FINE_FIRE);
  float width = range * mix(0.025, fine ? BLAZE_WIDTH : LOW_BLAZE_WIDTH, sqrt(max(t, 0.0)));
  float left = 1.0 - second * smoothstep(1.3, 2.1, width / max(2.0 * speed, 1e-3));
  if (age < 0.0 || t >= (fine ? 1.0 : LOW_BLAZE_END) || left < 0.4) {
    hide();
    return;
  }
  float seed = fract(float(gl_InstanceID) * 0.618 + 0.37 * second);
  vec3 at = predicted(k - second * BLAZE_HALF_STEP) + vec3(0.0, BLAZE_RISE * (0.4 + 1.2 * seed) * range * t * t, 0.0);
  vec3 forward = normalize(velocityBorn.xyz + vec3(0.0, 1e-4, 0.0));
  vec3 way = mix(forward, vec3(0.0, 1.0, 0.0), (fine ? 0.7 : 0.45) * smoothstep(0.15, 0.7, t));
  float size = visibleWidth(width * (0.75 + 0.5 * fract(seed * 7.0)), at, 3.0);
  tongueCorner(at, way, size * left, mix(2.6, 1.3, smoothstep(0.0, 0.4, t)), corner);
  vRound = BLAZE;
  vColour = vec4(t, seed, 0.0, 1.0);
}

// BAR's torpedo trail (webgpu's torpedoWake).
const float WAKE_FRAMES = 5.5;
const float WAKE_WIDTH = 3.4;
const float WAKE_DEPTH = 90.0;
void torpedoWake(vec3 head, float k, int corner) {
  vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
  float frames = min(WAKE_FRAMES, frame.shots.x - velocityBorn.w);
  segmentCorner(head - motion * frames, head, visibleWidth(WAKE_WIDTH, head, 2.5), corner);
  vRound = WAKE;
  vColour = vec4(float(gl_InstanceID % 64) * 7.3 + mod(frame.shots.x, 512.0) * 0.7, exp(min(head.y, 0.0) / WAKE_DEPTH), 0.0, 1.0);
}

// A rocket's flame in this frame (webgpu's flicker).
float flicker() {
  float seed = float(gl_InstanceID % 512) + 0.37 * floor(mod(frame.shots.x, 1024.0));
  return 1.0 + 0.3 * fract(sin(seed * 12.9898) * 43758.5453);
}

// Missiles and starburst rockets: a flame and a glow of the weapon's look
// (webgpu's projectile.wgsl isRocket); six vertices draw a shot, a flame or a tongue of fire, six more a rocket's or a shell's glow or a second tongue.
bool isRocket(uint kind) {
  return kind == 5u || kind == 6u;
}

void main() {
  uint kind = kindWeapon & 0xffffu;
  uint weapon = kindWeapon >> 16u;
  float now = frame.shots.x;
  float k = now - positionFrame.w;
  int corner = gl_VertexID % 6;
  bool second = gl_VertexID >= 6;
  vClass = CLASS_SHOT;
  vRound = 0u;
  vPlace = vec3(0.0);
  vec3 head = predicted(k);
  if (kind == 0u || kind == 12u || now < velocityBorn.w || !inSight(head)) {
    hide();
    return;
  }
  if (isRocket(kind)) {
    vec4 flame = weaponFlame(weapon);
    vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
    vec3 along = dot(motion, motion) > 1e-8 ? normalize(motion) : vec3(0.0, 1.0, 0.0);
    vec3 root = head - along * flame.w;
    vColour = vec4(1.0);
    if (second) {
      if (flame.z <= 0.0) {
        hide();
        return;
      }
      discCorner(root - along * flame.x * 0.4, flame.z * 2.2, corner);
      vRound = GLOW;
      return;
    }
    segmentCorner(root - along * flame.x * flicker(), root, visibleWidth(flame.y * 2.0, head, 2.0), corner);
    vRound = FLAME;
    return;
  }
  if (kind == 8u) {
    blaze(weaponFlame(weapon).x, k, second ? 1.0 : 0.0, corner);
    return;
  }
  bool isShell = kind == CANNON && weaponFlame(weapon).y > 0.0;
  if (isShell) {
    if (second) shellGlow(weapon, head, corner);
    else shell(weapon, head, k, corner);
    return;
  }
  bool streak = second && look(LOOK_SHOTS) && kind != 7u;
  if ((second && !streak) || (kind == CANNON && weaponHarmless(weapon))) {
    hide();
    return;
  }
  if (kind == 7u) torpedoWake(head, k, corner);
  else comet(weapon, kind, head, k, streak, corner);
}
