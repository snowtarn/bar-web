// Projectiles: one instance per slot of the projectile table (decoded on the
// CPU into shot-instances.ts's layout), drawn as a streak from where the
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

// How long a streak is, in frames of its flight, by kind (rockets: flame()).
fn trail(kind: u32) -> f32 {
  switch kind {
    case 3u, 4u: { return 2.5; }    // laser bolts, EMG
    case 7u: { return 8.0; }        // torpedoes (BAR's torpedo trail)
    default: { return 1.5; }
  }
}

// How long a shot's tail is, in frames of its flight: a rail gun's, the fastest bolt, is a long line.
fn tailFrames(kind: u32, speed: f32) -> f32 {
  return select(2.0, 1.4 + max(speed - 50.0, 0.0) * 0.035, kind == LASER);
}

const MOST_TAIL = 8.0; // times the width; a rail gun's bolt has no limit

// How wide a shot is: a shell as BAR draws it (weapon-looks.ts shellWidth), a bolt by its
// weapon's thickness, others by their size.
fn shotWidth(weapon: u32, kind: u32) -> f32 {
  let shell = weaponFlame(weapon).y;
  let size = weaponSize(weapon);
  if (shell > 0.0) { return 1.9 * shell; }
  if (kind == LASER && size.y > 0.0) { return 3.2 * size.y; }
  return clamp(size.x, 1.5, 6.0) * 2.0;
}

// A shot in flight: its tail no further back than where it was fired. A bolt that has hit
// stands still for a while in the engine, unseen after its tail has caught up. As a streak: the
// light around it, wider and drawn out further (LOOK_SHOTS).
const HIT_FRAMES = 2.0;
const STREAK_WIDER = 3.4;
const STREAK_FRAMES = 5.0;
fn comet(p: Projectile, weapon: u32, kind: u32, head: vec3f, streak: bool, corner: u32, out: ptr<function, Out>) {
  let k = frame.shots.x - p.frame;
  let motion = p.velocity + (k + 0.5) * p.acceleration;
  let speed = length(motion);
  if (kind == LASER && speed < 1e-3 && k > HIT_FRAMES) { return; }
  let width = visibleWidth(shotWidth(weapon, kind), head, 5.0);
  let most = select(select(MOST_TAIL, 1e4, kind == LASER), 2.0 * MOST_TAIL, streak) * width / max(speed, 1e-3);
  let longest = select(tailFrames(kind, speed), STREAK_FRAMES, streak);
  let frames = min(min(longest, frame.shots.x - p.born), most);
  cometCorner(head - motion * frames, head, width * select(1.0, STREAK_WIDER, streak), corner, out);
  (*out).round = select(COMET, STREAK, streak);
  (*out).colour = vec4f(weaponColour(weapon, kind), (*out).colour.a);
}

// Missiles and starburst rockets: BAR draws their exhaust as a flame of a
// fixed size behind the nozzle, whatever the speed, not a streak along the
// path (which at a nuke's speed outshone the missile): its length and width
// are the weapon's look (weapon-looks.ts), with a dim glow around it.
fn isRocket(kind: u32) -> bool {
  return kind == 5u || kind == 6u;
}

const CANNON = 1u;
const FLAMES = 8u;
const LASER = 3u;
const DEBRIS = 12u; // drawn by shards.wgsl
const TORPEDO = 7u;
const TORPEDO_WAKE = vec3f(0.35, 0.65, 0.9);

// The glow of a shot's own colour around it.
fn halo(weapon: u32, kind: u32, at: vec3f, corner: u32, out: ptr<function, Out>) {
  let size = weaponSize(weapon);
  let across = clamp(max(size.x, 2.0 * size.y) * 11.0, 22.0, 90.0);
  discCorner(at, visibleWidth(across, at, 14.0), corner, out);
  (*out).round = HALO;
  (*out).colour = vec4f(weaponColour(weapon, kind), 0.6);
}

// A flame thrower's fire: it swells and cools on its way.
const BLAZE_LIFE = 30.0;
fn blaze(slot: u32, at: vec3f, age: f32, corner: u32, out: ptr<function, Out>) {
  let t = clamp(age / BLAZE_LIFE, 0.0, 1.0);
  discCorner(at, mix(10.0, 58.0, sqrt(t)), corner, out);
  (*out).round = BLAZE;
  (*out).colour = vec4f(mix(1.5, 0.75, t), 0.0, fract(f32(slot) * 0.618), 1.0 - 0.5 * t * t);
}

// Six vertices per slot draw its streak or flame, six more a rocket's glow.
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
    if (index >= 6u) {
      if (flame.z <= 0.0) { return out; }
      discCorner(head - along * flame.x * 0.4, flame.z * 2.2, corner, &out);
      out.round = GLOW;
      return out;
    }
    let width = visibleWidth(flame.y * 2.0, head, 2.0);
    segmentCorner(head - along * flame.x, head, width, corner, &out);
    out.round = FLAME;
    out.colour = vec4f(1.0);
    return out;
  }
  if (look(LOOK_SHOTS) && kind == FLAMES) {
    if (index < 6u) { blaze(slot, head, now - p.born, corner, &out); }
    return out;
  }
  if (index >= 6u) {
    if (!look(LOOK_SHOTS) || kind == TORPEDO) { return out; }
    if (look(LOOK_SHOT_SHAPES)) { comet(p, weapon, kind, head, true, corner, &out); }
    else { halo(weapon, kind, head, corner, &out); }
    return out;
  }
  if (look(LOOK_SHOT_SHAPES) && kind != TORPEDO) {
    comet(p, weapon, kind, head, false, corner, &out);
    return out;
  }
  let size = weaponSize(weapon);
  var width = clamp(size.x, 1.5, 6.0) * 1.5;
  var colour = weaponColour(weapon, kind);
  if (kind == TORPEDO) { // BAR's torpedo trail: a thin pale blue wake behind it
    width = 1.5;
    colour = TORPEDO_WAKE;
  }
  if (kind == LASER && size.y > 0.0) { // a bolt as wide as the engine's: its thickness to each side
    width = 2.0 * size.y;
    out.round = BOLT;
  }
  if (look(LOOK_SHOTS) && (kind == CANNON || kind == LASER || kind == 4u)) { width *= 1.5; out.round = BOLT; }
  segmentCorner(predicted(p, k - trail(kind)), head, visibleWidth(width, head, 2.0), corner, &out);
  out.colour = vec4f(colour, 1.0);
  return out;
}
