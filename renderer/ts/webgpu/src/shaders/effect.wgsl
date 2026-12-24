// Effects from the event ring (shots.ts keeps the latest EFFECT_CAPACITY
// events, decoded on the CPU into shot-instances.ts's layout): explosions as
// flashes growing to their damage radius, lightning as lines that
// fade, muzzle flashes. Laser beams are drawn by beam.wgsl.
#include "include/shot-common.wgsl"

// shot-instances.ts EFFECT_FLOATS
struct Effect {
  position: vec3f,
  frame: f32,
  end: vec3f,
  radius: f32,
  type_: u32,
  kind: u32,
  weapon: u32,
  duration: f32,
}
@group(0) @binding(2) var<storage, read> events: array<Effect>;
@group(0) @binding(3) var<storage, read> viewGrid: array<u32>;
#include "include/view-grid.wgsl"
#include "include/nearer.wgsl"

const EXPLOSION = 1u;
const FIRED = 2u;
const BEAM = 3u;

// How long an effect shows, in frames.
fn lifetime(type_: u32, radius: f32, duration: f32) -> f32 {
  if (type_ == EXPLOSION) { return clamp(8.0 + radius / 12.0, 8.0, 30.0); }
  if (type_ == BEAM) { return duration + 6.0; }
  return 3.0;
}

// Corner c of a flash of width `size` on the ground at p, which does not cut it off.
fn flashCorner(p: vec3f, size: f32, c: u32, out: ptr<function, Out>) {
  discCorner(p, size, c, out);
  let corner = squareCorner(c);
  let nearer = clearOfGround(corner.y, size * 0.5, 0.0, normalize(frame.eye.xyz - p).y);
  (*out).position = clipNearer(facingCorner(p, size, corner), nearer);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let e = events[instance];
  let type_ = e.type_;
  let kind = e.kind;
  let weapon = e.weapon;
  let radius = e.radius;
  let duration = e.duration;
  let age = frame.shots.x - e.frame;
  let life = lifetime(type_, radius, duration);
  var out: Out;
  out.pixelClass = CLASS_EFFECT;
  out.round = 0u;
  if (type_ == EXPLOSION && look(LOOK_BLASTS)) { out.position = HIDDEN; return out; } // clouds.ts draws them
  let flash = type_ == EXPLOSION || type_ == FIRED;
  if (type_ == 0u || age < 0.0 || age > life || (flash && weaponHarmless(weapon))) {
    out.position = HIDDEN;
    return out;
  }
  let p = e.position;
  if (!inSight(p)) {
    out.position = HIDDEN;
    return out;
  }
  let fade = 1.0 - age / life;
  if (type_ == BEAM && look(LOOK_SHOT_SHAPES)) {
    lightningCorner(p, e.end, instance, weaponColour(weapon, kind) * fade, index, &out);
    return out;
  }
  if (type_ == BEAM) {
    let width = visibleWidth(clamp(radius, 1.0, 8.0) * 2.0, p, 1.5);
    segmentCorner(p, e.end, width, index, &out);
    out.colour = vec4f(weaponColour(weapon, kind), fade);
    return out;
  }
  // a flash: a disc facing the camera, growing to its radius as it fades
  var size = 6.0;
  var colour = vec3f(1.0, 0.9, 0.6);
  if (type_ == EXPLOSION) {
    size = max(radius, 6.0) * (0.35 + 0.65 * sqrt(age / life)) * 2.0;
    colour = mix(vec3f(1.0, 0.5, 0.15), vec3f(1.0, 0.95, 0.8), fade);
  }
  flashCorner(p, visibleWidth(size, p, select(3.0, 5.0, type_ == EXPLOSION)), index, &out);
  out.round = select(ROUND, SHAPED, type_ == EXPLOSION && effect(FX_EXPLOSION_SHAPES));
  out.colour = vec4f(colour, fade);
  if (type_ == FIRED && look(LOOK_SHOTS)) { // a muzzle flash as large as the shot
    let shot = weaponSize(weapon);
    flashCorner(p, visibleWidth(24.0 + 14.0 * min(shot.x, 6.0), p, 11.0), index, &out);
    out.round = HALO;
    out.colour = vec4f(vec3f(2.4, 1.8, 1.0), fade);
  }
  return out;
}
