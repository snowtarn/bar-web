// Shots and effects share these: a camera-facing quad along a segment, and
// what each weapon definition looks like (shots.ts: colour rgb, size; then
// thickness, damage radius, kind).
#include "frame.wgsl"
#include "noise.wgsl"

@group(0) @binding(1) var<storage, read> weapons: array<vec4f>;
const WEAPON_TEXELS = 7u; // tables.ts WEAPON_FLOATS / 4

struct Out {
  @builtin(position) position: vec4f,
  @location(0) colour: vec4f,
  @location(1) local: vec2f, // across (-1..1) and along (0..1) the quad
  @location(2) @interpolate(flat) pixelClass: u32,
  @location(3) @interpolate(flat) round: u32,
  @location(4) place: vec3f, // a piece of smoke's (LOOK_SMOKE); a shell's trail and grain (shellColour)
}

const HIDDEN = vec4f(0.0, 0.0, -1.0, 1.0); // outside the clip volume

// A width in world units that is at least minPixels wide on the screen at p.
fn visibleWidth(width: f32, p: vec3f, minPixels: f32) -> f32 {
  return max(width, minPixels * length(frame.eye.xyz - p) / frame.viewport.w);
}

// Corner c (0..5) of a quad from a to b, width w, facing the camera.
fn segmentCorner(a: vec3f, b: vec3f, w: f32, c: u32, out: ptr<function, Out>) {
  let along = select(0.0, 1.0, c == 1u || c == 2u || c == 4u);
  let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
  let mid = (a + b) * 0.5;
  var dir = b - a;
  if (dot(dir, dir) < 1e-6) { dir = vec3f(0.0, 1.0, 0.0); }
  let toEye = frame.eye.xyz - mid;
  var across = cross(dir, toEye);
  if (dot(across, across) < 1e-6) { across = vec3f(1.0, 0.0, 0.0); }
  // the ends stick out by half the width, so that a short segment is a dot
  let ends = normalize(dir) * w * 0.5 * (along * 2.0 - 1.0);
  let world = mix(a, b, along) + ends + normalize(across) * side * w * 0.5;
  (*out).position = frame.viewProjection * vec4f(world, 1.0);
  (*out).local = vec2f(side, along);
}

// Corner c (0..5) of a shot's quad, width w, from its tail to a round head around `head`, as seen
// from the eye: flying towards it, it is a disc. local: across and along in half widths, 0 the
// head's middle, 1 its nose; colour.a: one over the tail's length in them (cometDistance).
fn cometCorner(tail: vec3f, head: vec3f, w: f32, c: u32, out: ptr<function, Out>) {
  let along = c == 1u || c == 2u || c == 4u;
  let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
  let toEye = normalize(frame.eye.xyz - head);
  let behind = tail - head;
  let across = cross(toEye, behind);
  let seen = length(across); // the tail's length as seen
  let right = select(normalize(cross(toEye, vec3f(0.6, 0.0, 0.8))), across / max(seen, 1e-3), seen > 1e-3);
  let back = cross(right, toEye);
  let half = w * 0.5;
  let end = tail + back * max(half - seen, 0.0); // at least a disc
  let world = select(end, head - back * half, along) + right * side * half;
  let tailLength = max(seen / half, 1.0);
  (*out).position = frame.viewProjection * vec4f(world, 1.0);
  (*out).local = vec2f(side, select(-tailLength, 1.0, along));
  (*out).colour.a = 1.0 / tailLength;
}

// Corner c (0..5) of a shell's quad: a round body of half width `half`, `longer` times as long, that
// flies `forward`, with its trail (elmos). local: across and along in half widths and half lengths as
// seen, 0 its middle, 1 ahead. place.x: the trail's length in half lengths.
const SHELL_AHEAD = 0.55;
const SHELL_BEHIND = 1.0;
fn shellCorner(at: vec3f, forward: vec3f, half: f32, longer: f32, trail: f32, c: u32, out: ptr<function, Out>) {
  let toEye = normalize(frame.eye.xyz - at);
  let across = cross(toEye, forward);
  let seen = length(across); // the sine of the angle it is seen under
  let right = select(normalize(cross(toEye, vec3f(0.6, 0.0, 0.8))), across / max(seen, 1e-3), seen > 1e-3);
  let ahead = cross(right, toEye);
  let halfLength = half * length(vec2f(longer * seen, sqrt(max(1.0 - seen * seen, 0.0))));
  let trailLength = trail * seen / halfLength;
  let corner = squareCorner(c);
  let along = select(-max(SHELL_BEHIND, trailLength), SHELL_AHEAD, corner.y > 0.0);
  (*out).position = frame.viewProjection * vec4f(at + right * corner.x * half + ahead * along * halfLength, 1.0);
  (*out).local = vec2f(corner.x, along);
  (*out).place = vec3f(trailLength, 0.0, 0.0);
}

// Corner c (0..5) of a torpedo's wake from `tail` to `head`, that many frames old; pieces of it meet
// end to end. BAR's is the froth of the last frames, dimmer under more water. seed: the torpedo's own.
const WAKE_FRAMES = 5.5;
const WAKE_DEPTH = 90.0; // elmos of water that leave a third of its light
fn wakeCorner(tail: vec3f, head: vec3f, ages: vec2f, half: f32, seed: f32, c: u32, out: ptr<function, Out>) {
  let newer = c == 1u || c == 2u || c == 4u;
  let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
  let end = select(tail, head, newer);
  var across = cross(head - tail, frame.eye.xyz - end);
  across = select(vec3f(1.0, 0.0, 0.0), normalize(across), dot(across, across) > 1e-8);
  let reach = 0.5 * visibleWidth(2.0 * half, end, 2.5);
  (*out).position = frame.viewProjection * vec4f(end + across * side * reach, 1.0);
  (*out).local = vec2f(side, 1.0 - select(ages.x, ages.y, newer) / WAKE_FRAMES);
  (*out).round = WAKE;
  (*out).colour = vec4f(seed * 7.3 + (frame.shots.x % 512.0) * 0.7, exp(min(end.y, 0.0) / WAKE_DEPTH), 0.0, 1.0);
}

// How much of a shell's grain shows: from far it would only shimmer.
fn shellGrain(half: f32, at: vec3f) -> f32 {
  let pixels = half * frame.viewport.w / length(frame.eye.xyz - at);
  return smoothstep(2.0, 14.0, pixels);
}

// Corner c (0..5) of a lightning's quad from a to b: local.y runs from its seed to one more,
// colour.a is half the bolt's own width as a share of the quad's.
const LIGHTNING_REACH = 36.0; // elmos across, room for its corners and its glow
fn lightningCorner(a: vec3f, b: vec3f, seed: u32, colour: vec3f, c: u32, out: ptr<function, Out>) {
  let reach = visibleWidth(LIGHTNING_REACH, a, 12.0);
  let away = b - a;
  let inset = away * 0.5 * min(reach / max(length(away), 1e-3), 0.98); // segmentCorner sticks out by as much
  segmentCorner(a + inset, b - inset, reach, c, out);
  (*out).local.y = f32(seed % 64u) + 0.001 + 0.998 * (*out).local.y;
  (*out).round = LIGHTNING;
  (*out).colour = vec4f(colour, visibleWidth(1.0, a, 1.5) / reach);
}

// Corner c (0..5) of a tongue of fire around p, `size` wide: as long as it is wide times `stretch`,
// along `way` as seen from the eye. Its outermost is empty and not drawn: the quad ends at 0.88 (blazeColour).
fn tongueCorner(p: vec3f, way: vec3f, size: f32, stretch: f32, c: u32, out: ptr<function, Out>) {
  let toEye = normalize(frame.eye.xyz - p);
  var right = cross(way, toEye);
  if (dot(right, right) < 1e-6) { right = cross(vec3f(0.6, 0.0, 0.8), toEye); }
  right = normalize(right);
  let corner = squareCorner(c);
  let world = p + (right * corner.x + cross(toEye, right) * corner.y * stretch) * size * 0.44;
  (*out).position = frame.viewProjection * vec4f(world, 1.0);
  (*out).local = vec2f(corner.x, (corner.y + 1.0) * 0.5);
}

// Corner c (0..5) of a square, across and up (-1 or 1).
fn squareCorner(c: u32) -> vec2f {
  return vec2f(select(-1.0, 1.0, c == 2u || c == 4u || c == 5u), select(-1.0, 1.0, c == 1u || c == 2u || c == 4u));
}

// Where a corner of a square of side size around p is, facing the camera.
fn facingCorner(p: vec3f, size: f32, corner: vec2f) -> vec3f {
  let toEye = normalize(frame.eye.xyz - p);
  var right = cross(vec3f(0.0, 1.0, 0.0), toEye);
  if (dot(right, right) < 1e-6) { right = vec3f(1.0, 0.0, 0.0); }
  right = normalize(right);
  let up = cross(toEye, right);
  return p + (right * corner.x + up * corner.y) * size * 0.5;
}

// Corner c (0..5) of a square of side size around p, facing the camera.
fn discCorner(p: vec3f, size: f32, c: u32, out: ptr<function, Out>) {
  let corner = squareCorner(c);
  (*out).position = frame.viewProjection * vec4f(facingCorner(p, size, corner), 1.0);
  (*out).local = vec2f(corner.x, (corner.y + 1.0) * 0.5);
}

// A harmless weapon (damages nothing): its events are effects such as a
// walker's footsteps, which the game draws as dust, not as fireballs.
fn weaponHarmless(weapon: u32) -> bool {
  return weapon < arrayLength(&weapons) / WEAPON_TEXELS && weapons[weapon * WEAPON_TEXELS + 1u].w > 0.5;
}

fn weaponColour(weapon: u32, kind: u32) -> vec3f {
  if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) {
    let c = weapons[weapon * WEAPON_TEXELS].rgb;
    if (dot(c, c) > 0.01) { return c; }
  }
  return kindColour(kind);
}

// A colour per kind for weapons whose definition has none.
fn kindColour(kind: u32) -> vec3f {
  switch kind {
    case 1u, 2u: { return vec3f(1.0, 0.85, 0.5); }    // shells, bombs
    case 3u, 4u: { return vec3f(1.0, 0.3, 0.2); }     // lasers, EMG
    case 5u, 6u, 7u: { return vec3f(0.9, 0.9, 1.0); } // missiles, torpedoes
    case 8u, 9u: { return vec3f(1.0, 0.55, 0.1); }    // flames, fireballs
    case 10u, 11u: { return vec3f(0.5, 0.8, 1.0); }   // beams, lightning
    default: { return vec3f(0.7, 0.6, 0.5); }         // others
  }
}

// The weapon's flame: length, half width, glow size, how far behind it begins (weapon-looks.ts).
fn weaponFlame(weapon: u32) -> vec4f {
  if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) { return weapons[weapon * WEAPON_TEXELS + 2u]; }
  return vec4f(0.0);
}

// The weapon's smoke: lifetime (frames), growth, tone, opacity.
fn weaponSmoke(weapon: u32) -> vec4f {
  if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) { return weapons[weapon * WEAPON_TEXELS + 3u]; }
  return vec4f(0.0);
}

// The weapon's flame's colours: 0 at its root, 1 at its tail, 2 of the light around it (flame-looks.ts).
fn weaponFlameColour(weapon: u32, which: u32) -> vec3f {
  if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) { return weapons[weapon * WEAPON_TEXELS + 4u + which].rgb; }
  return vec3f(0.0);
}

fn weaponSize(weapon: u32) -> vec4f {
  if (weapon < arrayLength(&weapons) / WEAPON_TEXELS) { return vec4f(weapons[weapon * WEAPON_TEXELS].w, weapons[weapon * WEAPON_TEXELS + 1u].xyz); }
  return vec4f(2.0, 1.0, 8.0, 0.0);
}

const ROUND = 1u;
const SHAPED = 2u; // an explosion with a shape (FX_EXPLOSION_SHAPES)
const FLAME = 3u;  // a rocket's exhaust: a cone from the nozzle, white at its root
const GLOW = 4u;   // the dim glow around a rocket's exhaust
const SMOKE = 5u;  // a piece of smoke trail (premultiplied, not added)
const BUBBLE = 6u; // a torpedo's bubble
const HALO = 8u;   // the glow around a muzzle
const BLAZE = 9u;  // a tongue of a flame thrower's fire (blazeCorner)
const COMET = 10u; // a shell, bullet or bolt in flight: a hot round head drawn out into a pointed tail (cometCorner)
const STREAK = 12u; // the light around a shot and behind it (cometCorner)
const SHELL = 13u; // a cannon's shell and its trail (shellCorner)
const SHELL_GLOW = 14u; // the faint light around it
const WAKE = 15u;  // the froth behind a torpedo
const LIGHTNING = 11u; // a jagged bolt (lightningCorner)

// BAR's thruster flame (its Missile Thruster GL4 gadget): its colour runs
// from the nozzle's to the tail's over 70 % of the length, it fades over the
// last 40 %, and it is drawn twice as bright as its texture, whose core is
// near white. At (across, along) the quad, along 1 at the nozzle; the texture's
// shape: a spindle, widest and brightest at a fifth of its length, pointed at the tail.
fn flameGlow(local: vec2f, root: vec3f, tail: vec3f) -> vec3f {
  let t = 1.0 - local.y;
  let d = min(abs(local.x) / (mix(1.0, 0.35, smoothstep(0.15, 0.8, t)) * smoothstep(-0.15, 0.15, t)), 1.0);
  let colour = mix(root, tail, smoothstep(0.0, 0.7, t));
  let blob = (1.0 - d * d) * (1.0 - d * d) * smoothstep(-0.03, 0.15, t);
  return colour * 2.0 * blob * (1.0 - smoothstep(0.55, 1.0, t));
}

// BAR's torpedo trail: white-blue froth at the screw that thins, darkens and is gone at the end of
// its run (along 1 at the torpedo), uneven as water is. seed: its own unevenness, that runs with it.
const WAKE_ROOT = vec3f(0.70, 0.95, 1.25);
const WAKE_TAIL = vec3f(0.16, 0.34, 0.68);
fn wakeGlow(local: vec2f, seed: f32) -> vec3f {
  let t = 1.0 - local.y;
  let uneven = noise(vec2f(14.0 * t + seed, 1.3 * local.x + seed)) - 0.5;
  let d = min(abs(local.x + 0.5 * uneven) / mix(0.9, 0.35, t), 1.0);
  let blob = (1.0 - d * d) * (1.0 - d * d) * (1.0 + uneven);
  return mix(WAKE_ROOT, WAKE_TAIL, smoothstep(0.0, 0.8, t)) * blob * (1.0 - smoothstep(0.35, 1.0, t)) * smoothstep(0.0, 0.08, t);
}

// BAR's thruster glow: a camera-facing billboard of its glow texture (grey,
// about 0.3 at its middle, times its alpha), dim.
fn thrusterGlow(d: f32, light: vec3f) -> vec3f {
  let g = 1.0 - d;
  return light * 1.1 * 0.3 * g * g;
}

// A piece of smoke (BAR's smoke trail textures): dense along the middle,
// soft at its edges; premultiplied by its opacity.
fn smokeColour(local: vec2f, colour: vec4f) -> vec4f {
  let d = abs(local.x);
  let a = colour.a * (1.0 - smoothstep(0.2, 1.0, d));
  return vec4f(colour.rgb * a, a);
}

// A piece of trail as a round, lumpy column in the sun: its lumps stand still in the world.
fn trailSmoke(in: Out) -> vec4f {
  let at = in.place / 9.0;
  let n = noise(at.xz + at.y * 0.7) * 0.6 + noise(at.xz * 2.3 - at.y * 1.6) * 0.4;
  let d = abs(in.local.x) + 0.7 * (n - 0.5);
  let thick = 1.0 - smoothstep(0.2, 0.9, d);
  let round = 0.55 + 0.45 * n - 0.35 * in.local.x * sign(frame.sun.x);
  let tone = mix(0.22, 0.8, in.colour.r) * (frame.modelAmbient.rgb + frame.modelDiffuse.rgb * max(round, 0.0));
  let a = in.colour.a * thick;
  return vec4f(tone * a, a);
}

// How far a point of a shot's quad is from its middle line, 1 at its edge: a circle around the
// nose, behind it an ellipse that narrows to the tail's end.
fn cometDistance(local: vec2f, perTail: f32) -> f32 {
  let behind = max(-local.y * perTail, 0.0);
  return length(vec2f(local.x * (1.0 + behind * (1.0 - perTail)), max(local.y, behind)));
}

// White-hot inside, its colour around that, soft at its edge. It covers a part of what is behind
// (alpha), so that its colour holds on bright ground.
fn cometColour(d: f32, colour: vec3f) -> vec4f {
  let edge = 1.0 - d * d;
  let core = 1.0 - smoothstep(0.0, 0.5, d);
  return vec4f(mix(colour * 1.2, vec3f(1.6), core * 0.8), 0.6) * edge * edge;
}

fn streakColour(d: f32, colour: vec3f) -> vec3f {
  let near = 1.0 - d;
  return colour * near * near * (0.4 + 0.5 * near * near);
}

// A shell's plasma, as BAR's Plasma Cannon GL4 gadget has it: a boiling, ragged grain of its colour,
// drawn out along its flight, yellow to white inside, blunt ahead and thinner behind.
const SHELL_REACH = 1.11; // no grain reaches further
fn shellColour(in: Out) -> vec4f {
  let at = in.local;
  let trail = shellTrail(at, in.place);
  let away = length(vec2f(at.x * (1.0 + 0.3 * max(-at.y, 0.0)), at.y * (1.0 + 2.0 * max(at.y, 0.0))));
  if (away > SHELL_REACH) { return trail; }
  let seed = in.colour.a * 97.0;
  let run = (frame.shots.x % 64.0) * 1.7; // a noise far from 0 is flat
  let grain = 0.5 * noise(at * vec2f(9.0, 8.0) + vec2f(seed, run)) + 0.5 * noise(at * vec2f(23.0, 17.0) + vec2f(-seed, 2.3 * run));
  let d = away + mix(0.3, 0.85, in.place.z) * (grain - 0.5);
  let body = 1.0 - smoothstep(0.33, 0.68, d);
  let core = 1.0 - smoothstep(0.1, 0.52, d);
  let hot = min(in.colour.rgb + 0.4, vec3f(1.0)) * 2.0;
  return vec4f(mix(in.colour.rgb * 1.3, hot, core) * body + trail.rgb, max(0.85 * body, trail.a));
}

// The streak behind an artillery shell (BAR's arty-* effects): yellow inside, orange around it and at its end.
fn shellTrail(at: vec2f, place: vec3f) -> vec4f {
  if (place.x <= 0.0) { return vec4f(0.0); }
  let t = clamp(-at.y / place.x, 0.0, 1.0);
  let across = max(1.0 - length(vec2f(at.x / (place.y * (1.0 - 0.8 * t)), 4.0 * max(at.y, 0.0))), 0.0);
  let glow = smoothstep(0.0, 0.5, across) * (1.0 - t * t);
  let heat = smoothstep(0.1, 0.55, across * (1.0 - t));
  return vec4f(mix(vec3f(1.1, 0.42, 0.1), vec3f(1.8, 1.45, 0.7), heat) * glow, 0.85 * glow);
}

fn hashOf(x: f32) -> f32 {
  return fract(sin(x * 12.9898) * 43758.5453);
}

// A line of random corners, one at each whole y (-1..1).
fn jagged(y: f32) -> f32 {
  return mix(hashOf(floor(y)), hashOf(floor(y) + 1.0), fract(y)) * 2.0 - 1.0;
}

// A lightning, as BAR's Lightning Cannon GL4 gadget has it: a thin jagged bolt, white inside, in a
// dim glow. Its ends stay where they are. A burst of them, each of its own shape, is what flickers.
fn lightningColour(local: vec2f, colour: vec4f) -> vec3f {
  let along = fract(local.y);
  let place = floor(local.y) * 61.0;
  let ends = min(8.0 * min(along, 1.0 - along), 1.0);
  let bend = 0.4 * jagged(place + along * 13.0) + 0.2 * jagged(place + 5000.0 + along * 37.0);
  let away = abs(local.x - bend * ends);
  let body = 1.0 - smoothstep(0.3 * colour.a, 1.6 * colour.a, away);
  let glow = max(1.0 - 2.6 * away, 0.0);
  let core = 1.0 - smoothstep(0.0, 0.9 * colour.a, away);
  let hottest = max(colour.r, max(colour.g, colour.b));
  return colour.rgb * body + vec3f(0.6 * hottest * core) + colour.rgb * 0.35 * glow * glow * ends;
}

// A flame thrower's fire by its heat: dark red, orange, yellow, near white.
fn fireColour(heat: f32) -> vec3f {
  return vec3f(1.4 * smoothstep(0.0, 0.5, heat), 1.1 * smoothstep(0.0, 0.9, heat), 0.03 + 0.8 * smoothstep(0.7, 1.3, heat));
}

// The threads of a fire, which run along it; without FX_FINE_FIRE (the low preset) one noise, not two.
fn threads(at: vec2f, run: vec2f, seed: f32) -> f32 {
  if (!effect(FX_FINE_FIRE)) { return 0.25 + 0.5 * noise(at * vec2f(4.6, 2.7) - 1.4 * run + seed * 97.0); }
  return 0.6 * noise(at * vec2f(3.2, 1.9) - run + seed * 97.0) + 0.4 * noise(at * vec2f(8.5, 4.8) - 2.4 * run + seed * 31.0);
}

// A ragged tongue of it at (across, along) its quad (-1..1, along 1 at its tip), t (0..1) of its way
// flown: it cools from its edges inwards while its pattern runs to the tip, and ends as dark smoke.
const LOW_BLAZE_END = 0.88; // in low its smoke ends sooner (projectile.wgsl blaze)
const SOOT = vec3f(0.045, 0.04, 0.038);
fn blazeColour(at: vec2f, t: f32, seed: f32) -> vec4f {
  let n = threads(at, vec2f(0.0, 5.0 * t), seed);
  let narrow = 1.0 + 0.7 * t * max(at.y, 0.0);
  let away = length(vec2f(at.x * narrow, at.y)) + mix(0.5, 1.5, min(2.0 * t, 1.0)) * (n - 0.5);
  let thick = (1.0 - smoothstep(0.2, 0.85, away)) * (1.0 - smoothstep(0.65, 0.88, length(at)));
  let heat = (0.35 + 0.65 * thick) * mix(1.5, 0.22, t * (2.2 - 1.2 * t));
  let smoky = smoothstep(0.42, 0.75, t + 0.5 * (n - 0.5));
  let end = select(LOW_BLAZE_END, 1.0, effect(FX_FINE_FIRE));
  let cover = thick * mix(0.82, 0.5, smoky) * (1.0 - smoothstep(0.7, end, t));
  return vec4f(mix(fireColour(heat), SOOT, smoky) * cover, cover);
}

// The engine's bubble texture: a thin bright rim around a faint inside.
fn bubbleColour(d: f32, alpha: f32) -> vec4f {
  let rim = smoothstep(0.65, 0.9, d) * (1.0 - smoothstep(0.9, 1.0, d));
  let a = alpha * (0.25 * rim + 0.08);
  return vec4f(vec3f(0.8, 0.9, 1.0) * a * 1.2, a);
}

// An explosion's glow at distance d (0..1) from its centre, as it
// fades (1 to 0): a white-hot core that shrinks, inside a ring of its colour
// at the edge of the blast, over a dimmer fill.
fn shapedGlow(d: f32, colour: vec3f, fade: f32) -> vec3f {
  let core = pow(max(1.0 - d / max(fade, 0.15), 0.0), 2.0);
  let ring = smoothstep(0.55, 0.85, d) * (1.0 - smoothstep(0.85, 1.0, d));
  let fill = (1.0 - d * d) * 0.35;
  return (vec3f(1.0, 0.95, 0.85) * core + colour * (ring * 0.9 + fill)) * fade;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  // across the quad the glow falls off; a round effect (a flash) by distance from its centre
  var d = abs(in.local.x);
  let disc = in.round == ROUND || in.round == SHAPED || in.round == GLOW || in.round == BUBBLE || in.round == HALO || in.round == BLAZE || in.round == SHELL_GLOW;
  if (disc) { d = length(vec2f(in.local.x, in.local.y * 2.0 - 1.0)); }
  let comet = in.round == COMET || in.round == STREAK;
  if (comet) { d = cometDistance(in.local, in.colour.a); }
  let shell = in.round == SHELL;
  if (shell) { d = 1.4 * length(vec2f(in.local.x, in.local.y * select(1.0, 1.8, in.local.y > 0.0))); }
  if (d > 1.0 && !shell) { discard; }
  let glow = (1.0 - d * d) * select(in.colour.a, 1.0, comet || shell);
  let trail = in.round == SMOKE || in.round == BUBBLE || in.round == GLOW || in.round == HALO || in.round == STREAK || in.round == SHELL_GLOW;
  if (frame.mode.x == 1u) {
    if (glow < 0.25 || trail) { discard; }
    return vec4f(f32(in.pixelClass) / 255.0, 0.0, 0.0, 1.0);
  }
  if (in.round == LIGHTNING) { return vec4f(lightningColour(in.local, in.colour), 0.0); }
  if (in.round == STREAK) { return vec4f(streakColour(d, in.colour.rgb), 0.0); }
  if (in.round == COMET) { return cometColour(d, in.colour.rgb); }
  if (shell) { return shellColour(in); }
  if (in.round == SHELL_GLOW) { return vec4f(in.colour.rgb * (1.0 - d) * (1.0 - d), 0.0); }
  if (in.round == SMOKE && look(LOOK_SMOKE)) { return trailSmoke(in); }
  if (in.round == SMOKE) { return smokeColour(in.local, in.colour); }
  if (in.round == BUBBLE) { return bubbleColour(d, in.colour.a); }
  // premultiplied and alpha 0: added to what is behind (the pipeline blends one, one-minus-src-alpha)
  if (in.round == SHAPED) { return vec4f(shapedGlow(d, in.colour.rgb, in.colour.a), 0.0); }
  if (in.round == WAKE) { return vec4f(wakeGlow(in.local, in.colour.x) * in.colour.y, 0.0); }
  if (in.round == FLAME) { return vec4f(flameGlow(in.local, in.colour.rgb, in.place), 0.0); }
  if (in.round == GLOW) { return vec4f(thrusterGlow(d, in.colour.rgb), 0.0); }
  if (in.round == HALO) { return vec4f(in.colour.rgb * (in.colour.a * pow(1.0 - d, 2.2)), 0.0); }
  if (in.round == BLAZE) { return blazeColour(0.88 * (in.local * vec2f(1.0, 2.0) - vec2f(0.0, 1.0)), in.colour.x, in.colour.y); }
  return vec4f(in.colour.rgb * glow, 0.0);
}
