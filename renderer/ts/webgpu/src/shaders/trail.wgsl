// Smoke trails and bubbles (smoke-trails.ts keeps the latest TRAIL_CAPACITY
// pieces, laid as the time drawn passes each frame). A piece of smoke is the
// engine's CSmokeTrailProjectile a frame long: a ribbon from where the
// projectile was to where it was a frame later, facing the camera at each
// end; as it ages (t: its age over the weapon's smoke time) each end widens
// by t times the weapon's smoke growth and fades by (1 - t), more where the
// ribbon is seen end-on (0.7 + |view . direction|), as the engine's do. The
// first piece behind the launcher fades in from its old end. A bubble rises
// 0.2 elmos a frame and grows to its size, as the engine's CBubbleProjectile;
// it is gone at the surface. A piece of a torpedo's wake is a frame of it (wakeCorner).
#include "include/shot-common.wgsl"

// smoke-trails.ts TRAIL_FLOATS; word: flags | slot << 8 (a wake) | weapon << 16
struct Piece {
  tail: vec3f, // smoke-trails.ts 'from': where the projectile was a frame before
  frame: f32,
  head: vec3f, // 'to': where it was at the frame laid; a bubble: lifetime, size, opacity
  word: u32,
}
@group(0) @binding(2) var<storage, read> pieces: array<Piece>;
@group(0) @binding(3) var<storage, read> viewGrid: array<u32>;
#include "include/view-grid.wgsl"

const FIRST_PIECE = 1u;
const BUBBLE_PIECE = 2u;
const WAKE_PIECE = 4u;

// How opaque an end of a piece is at age share t, seen along eye-to-end e.
fn smokeFade(t: f32, e: vec3f, dir: vec3f) -> f32 {
  return clamp((1.0 - t) * (0.7 + abs(dot(e, dir))), 0.0, 1.0);
}

fn bubbleCorner(p: Piece, age: f32, c: u32, out: ptr<function, Out>) {
  let life = p.head.x;
  let at = p.tail + vec3f(0.0, 0.2 * age, 0.0);
  if (age > life || at.y > 0.0 || !inSight(at)) { return; }
  let size = p.head.y * (1.0 - 0.6 * pow(0.8, age)) + 0.01 * age;
  discCorner(at, visibleWidth(size * 2.0, at, 1.0), c, out);
  (*out).round = BUBBLE;
  (*out).colour = vec4f(1.0, 1.0, 1.0, p.head.z);
}

fn smokeCorner(p: Piece, weapon: u32, age: f32, c: u32, out: ptr<function, Out>) {
  let smoke = weaponSmoke(weapon);
  let life = max(smoke.x, 1.0);
  if (age > life + 1.0 || !inSight(p.head)) { return; }
  let newer = c == 1u || c == 2u || c == 4u; // the head end, a frame newer than the tail
  let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
  let end = select(p.tail, p.head, newer);
  let t = select(age + 1.0, age, newer) / life;
  var dir = p.head - p.tail;
  dir = select(vec3f(0.0, 1.0, 0.0), normalize(dir), dot(dir, dir) > 1e-8);
  let e = normalize(end - frame.eye.xyz);
  var across = cross(e, dir);
  across = select(vec3f(1.0, 0.0, 0.0), normalize(across), dot(across, across) > 1e-8);
  var half = visibleWidth((1.0 + t * smoke.y) * 2.0, end, 1.0) * 0.5;
  if (look(LOOK_SMOKE)) { half = visibleWidth((2.5 + sqrt(t) * smoke.y * 1.5) * 2.0, end, 3.0) * 0.5; }
  (*out).place = end + across * side * half;
  (*out).position = frame.viewProjection * vec4f(end + across * side * half, 1.0);
  (*out).local = vec2f(side, select(0.0, 1.0, newer));
  var fade = smokeFade(t, e, dir) * smoke.w;
  if (!newer && (p.word & FIRST_PIECE) != 0u) { fade = 0.0; }
  (*out).colour = vec4f(vec3f(smoke.z), fade);
  (*out).round = SMOKE;
}

fn wakePiece(p: Piece, weapon: u32, age: f32, c: u32, out: ptr<function, Out>) {
  if (age >= WAKE_FRAMES || !inSight(p.head)) { return; }
  let slot = f32((p.word >> 8u) & 63u);
  (*out).pixelClass = CLASS_SHOT;
  wakeCorner(p.tail, p.head, vec2f(age + 1.0, age), weaponFlame(weapon).y, slot, c, out);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let p = pieces[instance];
  let weapon = p.word >> 16u;
  let age = frame.shots.x - p.frame;
  var out: Out;
  out.pixelClass = CLASS_EFFECT;
  out.round = 0u;
  out.position = HIDDEN;
  if (age < 0.0) { return out; }
  if ((p.word & BUBBLE_PIECE) != 0u) { bubbleCorner(p, age, index, &out); }
  else if ((p.word & WAKE_PIECE) != 0u) { wakePiece(p, weapon, age, index, &out); }
  else { smokeCorner(p, weapon, age, index, &out); }
  return out;
}
