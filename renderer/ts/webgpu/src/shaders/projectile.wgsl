// Projectiles: one instance per slot of the projectile table (decoded on the
// CPU into shot-instances.ts's layout), drawn with a tail from where the
// keyframe says the projectile was a moment ago to where it is now.
#include "include/shot-common.wgsl"

// shot-instances.ts PROJECTILE_FLOATS; kindWeapon: kind (0: not drawn) | weapon << 16
struct Projectile {
  position: vec3f,
  frame: f32,
  velocity: vec3f,
  born: f32,
  acceleration: vec3f,
  kindWeapon: u32,
}
@group(0) @binding(2) var<storage, read> slots: array<Projectile>;
@group(0) @binding(3) var<storage, read> viewGrid: array<u32>;
#include "include/view-grid.wgsl"

// The interface's motion rule: position + k velocity + acceleration k (k + 1) / 2.
fn predicted(p: Projectile, k: f32) -> vec3f {
  return p.position + k * p.velocity + (k * (k + 1.0) * 0.5) * p.acceleration;
}

// How long a shot's tail is, in frames of its flight: a rail gun's, the fastest bolt, is a long line.
fn tailFrames(kind: u32, speed: f32) -> f32 {
  return select(3.0, 1.4 + max(speed - 50.0, 0.0) * 0.035, kind == LASER);
}

const MOST_TAIL = 10.0; // times the width; a rail gun's bolt has no limit

// How wide a shot is: a bolt by its weapon's thickness, others by their size.
fn shotWidth(weapon: u32, kind: u32) -> f32 {
  let size = weaponSize(weapon);
  if (kind == LASER && size.y > 0.0) { return 3.2 * size.y; }
  return clamp(size.x, 1.5, 6.0) * 2.0;
}

// A shot in flight: its tail no further back than where it was fired. A bolt that has hit
// stands still for a while in the engine, unseen after its tail has caught up. As a streak: the
// light around it, wider and drawn out further (LOOK_SHOTS).
const HIT_FRAMES = 2.0;
const STREAK_WIDER = 3.4;
const STREAK_FRAMES = 6.0;
fn comet(p: Projectile, weapon: u32, kind: u32, head: vec3f, streak: bool, corner: u32, out: ptr<function, Out>) {
  let k = frame.shots.x - p.frame;
  let motion = p.velocity + (k + 0.5) * p.acceleration;
  let speed = length(motion);
  if (kind == LASER && speed < 1e-3 && k > HIT_FRAMES) { return; }
  let width = visibleWidth(shotWidth(weapon, kind), head, 7.0);
  let most = select(select(MOST_TAIL, 1e4, kind == LASER), 2.0 * MOST_TAIL, streak) * width / max(speed, 1e-3);
  let longest = select(tailFrames(kind, speed), STREAK_FRAMES, streak);
  let frames = min(min(longest, frame.shots.x - p.born), most);
  cometCorner(head - motion * frames, head, width * select(1.0, STREAK_WIDER, streak), corner, out);
  (*out).round = select(COMET, STREAK, streak);
  (*out).colour = vec4f(weaponColour(weapon, kind), (*out).colour.a);
}

// A cannon's shell, as BAR's Plasma Cannon GL4 gadget sizes it (weapon-looks.ts shellLook): the
// faster, the longer. Artillery draws a streak behind it.
const LEAST_SHELL_PIXELS = 8.5;
fn shell(slot: u32, p: Projectile, weapon: u32, k: f32, head: vec3f, corner: u32, out: ptr<function, Out>) {
  let flame = weaponFlame(weapon);
  let motion = p.velocity + (k + 0.5) * p.acceleration;
  let speed = length(motion);
  let forward = select(vec3f(0.0, 1.0, 0.0), motion / max(speed, 1e-3), speed > 1e-3);
  let half = 0.5 * visibleWidth(2.0 * flame.y, head, LEAST_SHELL_PIXELS);
  let longer = mix(2.2, 6.5, min(speed / 25.0, 1.0));
  let trail = min(flame.x, frame.shots.x - p.born) * speed;
  shellCorner(head, forward, half, longer, trail, corner, out);
  (*out).round = SHELL;
  (*out).colour = vec4f(weaponColour(weapon, CANNON), fract(f32(slot) * 0.618));
  (*out).place = vec3f((*out).place.x, flame.z / flame.y, shellGrain(half, head));
}

// The faint light around it, ten times its size in BAR; only its middle can be seen.
fn shellGlow(weapon: u32, head: vec3f, corner: u32, out: ptr<function, Out>) {
  let size = weaponFlame(weapon).y;
  discCorner(head, 5.5 * size, corner, out);
  let strength = 0.08 * min(size / 5.0, 1.0) * select(1.0, 3.0, look(LOOK_SHOTS));
  (*out).round = SHELL_GLOW;
  (*out).colour = vec4f(weaponColour(weapon, CANNON) * strength, 1.0);
}

// Missiles and starburst rockets: BAR draws their exhaust as a flame of a
// fixed size behind the nozzle, whatever the speed, not a streak along the
// path (which at a nuke's speed outshone the missile): its length and width
// are the weapon's look (weapon-looks.ts), with a dim glow around it.
fn isRocket(kind: u32) -> bool {
  return kind == 5u || kind == 6u;
}

const FLAMES = 8u;
const CANNON = 1u;
const LASER = 3u;
const DEBRIS = 12u; // drawn by shards.wgsl
const TORPEDO = 7u;

// A flame thrower's fire: a tongue of it a shot, a narrow jet along its flight at the nozzle, which
// widens over the weapon's range and turns up as it burns out. As long as it is too small to reach the
// next shot's, which flies up to two frames behind, a second one fills the gap.
const BLAZE_WIDTH = 0.17; // at its end, of the range
const LOW_BLAZE_WIDTH = 0.145; // in low: the last tongues are the largest and lie over each other, so they cost most
const BLAZE_RISE = 0.09;
const BLAZE_HALF_STEP = 0.8; // frames from a shot's first tongue to its second
fn blaze(slot: u32, p: Projectile, range: f32, index: u32, out: ptr<function, Out>) {
  let second = f32(index / 6u);
  let k = frame.shots.x - p.frame - second * BLAZE_HALF_STEP;
  let age = frame.shots.x - p.born - second * BLAZE_HALF_STEP;
  let speed = length(p.velocity);
  let t = age * speed / max(range, 1.0);
  let fine = effect(FX_FINE_FIRE);
  let width = range * mix(0.025, select(LOW_BLAZE_WIDTH, BLAZE_WIDTH, fine), sqrt(max(t, 0.0)));
  let left = 1.0 - second * smoothstep(1.3, 2.1, width / max(2.0 * speed, 1e-3));
  if (age < 0.0 || t >= select(LOW_BLAZE_END, 1.0, fine) || left < 0.4) { return; }
  let seed = fract(f32(slot) * 0.618 + 0.37 * second);
  let at = predicted(p, k) + vec3f(0.0, BLAZE_RISE * (0.4 + 1.2 * seed) * range * t * t, 0.0);
  let forward = normalize(p.velocity + vec3f(0.0, 1e-4, 0.0));
  let way = mix(forward, vec3f(0.0, 1.0, 0.0), select(0.45, 0.7, fine) * smoothstep(0.15, 0.7, t));
  let size = visibleWidth(width * (0.75 + 0.5 * fract(seed * 7.0)), at, 3.0);
  tongueCorner(at, way, size * left, mix(2.6, 1.3, smoothstep(0.0, 0.4, t)), index % 6u, out);
  (*out).round = BLAZE;
  (*out).colour = vec4f(t, seed, 0.0, 1.0);
}

// BAR's torpedo trail: the froth of its last frames, dimmer under more water.
const WAKE_FRAMES = 5.5;
const WAKE_WIDTH = 3.4;
const WAKE_DEPTH = 90.0; // elmos of water that leave a third of its light
fn torpedoWake(slot: u32, p: Projectile, k: f32, head: vec3f, corner: u32, out: ptr<function, Out>) {
  let motion = p.velocity + (k + 0.5) * p.acceleration;
  let frames = min(WAKE_FRAMES, frame.shots.x - p.born);
  segmentCorner(head - motion * frames, head, visibleWidth(WAKE_WIDTH, head, 2.5), corner, out);
  (*out).round = WAKE;
  (*out).colour = vec4f(f32(slot % 64u) * 7.3 + (frame.shots.x % 512.0) * 0.7, exp(min(head.y, 0.0) / WAKE_DEPTH), 0.0, 1.0);
}

// How much longer than it is at least a rocket's flame is in this frame: BAR draws it up to 30 % longer.
fn flicker(slot: u32) -> f32 {
  return 1.0 + 0.3 * hashOf(f32(slot % 512u) + 0.37 * floor(frame.shots.x % 1024.0));
}

// Six vertices per slot draw a shot, a rocket's flame or a tongue of fire, six more a rocket's or a
// shell's glow, a second tongue or ultra's streak of light.
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) slot: u32) -> Out {
  let p = slots[slot];
  let kind = p.kindWeapon & 0xffffu;
  let weapon = p.kindWeapon >> 16u;
  let now = frame.shots.x;
  let k = now - p.frame;
  var out: Out;
  out.pixelClass = CLASS_SHOT;
  out.round = 0u;
  out.position = HIDDEN;
  if (kind == 0u || kind == DEBRIS || now < p.born) { return out; }
  let head = predicted(p, k);
  if (!inSight(head)) { return out; }
  let corner = index % 6u;
  if (isRocket(kind)) {
    let flame = weaponFlame(weapon);
    let motion = p.velocity + (k + 0.5) * p.acceleration;
    let along = select(vec3f(0.0, 1.0, 0.0), normalize(motion), dot(motion, motion) > 1e-8);
    let root = head - along * flame.w;
    if (index >= 6u) {
      if (flame.z <= 0.0) { return out; }
      discCorner(root - along * flame.x * 0.4, flame.z * 2.2, corner, &out);
      out.round = GLOW;
      return out;
    }
    let width = visibleWidth(flame.y * 2.0, head, 2.0);
    segmentCorner(root - along * flame.x * flicker(slot), root, width, corner, &out);
    out.round = FLAME;
    out.colour = vec4f(1.0);
    return out;
  }
  if (kind == FLAMES) {
    blaze(slot, p, weaponFlame(weapon).x, index, &out);
    return out;
  }
  if (kind == TORPEDO) {
    if (index < 6u) { torpedoWake(slot, p, k, head, corner, &out); }
    return out;
  }
  if (kind == CANNON && weaponHarmless(weapon)) { return out; }
  if (kind == CANNON && weaponFlame(weapon).y > 0.0) { // no shell: it has a model
    if (index < 6u) { shell(slot, p, weapon, k, head, corner, &out); } else { shellGlow(weapon, head, corner, &out); }
    return out;
  }
  let streak = index >= 6u;
  if (!streak || look(LOOK_SHOTS)) { comet(p, weapon, kind, head, streak, corner, &out); }
  return out;
}
