// Laser beams (beams.ts keeps one per emitter and writes those that show),
// as BAR's Beam Laser GL4 gadget draws them: a body with a hot core that tapers
// towards its end, brighter pulses running along it, a dim wide glow around it,
// a flare at the muzzle and a glow where it hits. The numbers are the gadget's; its textures (a soft
// strip, a star with a level streak) are formulas here, and body, pulses and
// glow are one quad. Added to what is behind.
#include "include/frame.wgsl"

// beams.ts BEAM_FLOATS
struct Beam {
  start: vec3f,
  width: f32, // half the body's
  end: vec3f,
  strength: f32, // 1 while fired, fading to 0
  colour: vec3f,
  falloff: f32,
  flare: f32, // half its size (0: none)
  phase: f32,
  hit: f32, // half the size of the glow at its end (0: none)
  unused: f32,
}
@group(0) @binding(1) var<storage, read> beams: array<Beam>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) place: vec2f, // across and along (elmos); a billboard's: -1..1
  @location(1) @interpolate(flat) colour: vec3f,
  @location(2) @interpolate(flat) size: vec4f, // length, half width, least half width, a pixel (elmos); a billboard's: which, 0, 0, a pixel
  @location(3) @interpolate(flat) light: vec4f, // strength, falloff, the glow's, phase
}

const HIDDEN = vec4f(0.0, 0.0, -1.0, 1.0); // outside the clip volume
const LEAST_WIDTH = 0.0018; // of the distance to the camera
const GLOW_WIDTH = 8.0;     // times the body's
const WIDE_GLOW = 13.0;     // the look tried out: a wider glow, thin beams wider without being dimmer,
const WIDER = 1.35;
const COVERING = 0.75;      // and the bright ground behind them held back, on which red would hardly show
const PULSE_WIDTH = 2.0;
const FLARE = -1.0; // the billboards, in place of a length
const HIT = -2.0;

fn squareTo(x: vec3f, otherwise: vec3f) -> vec3f {
  return select(otherwise, normalize(x), dot(x, x) > 1e-6);
}

// Six vertices draw the beam, six more its flare, the last six its hit.
@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let b = beams[instance];
  let c = index % 6u;
  let side = select(-1.0, 1.0, c == 2u || c == 4u || c == 5u);
  let along = select(-1.0, 1.0, c == 1u || c == 2u || c == 4u);
  let len = distance(b.start, b.end);
  var out: Out;
  out.colour = b.colour;
  out.position = HIDDEN;
  if (len < 0.01) { return out; }
  if (index >= 6u) {
    let hit = index >= 12u;
    let half = select(b.flare, b.hit, hit);
    if (half <= 0.0) { return out; }
    let at = select(b.start, b.end, hit);
    let toEye = normalize(frame.eye.xyz - at);
    let right = squareTo(cross(vec3f(0.0, 1.0, 0.0), toEye), vec3f(1.0, 0.0, 0.0));
    // a hit is drawn a little in front of what it hits, or half of it would be inside
    let world = at + (right * side + cross(toEye, right) * along + toEye * select(0.0, 0.5, hit)) * half;
    out.position = frame.viewProjection * vec4f(world, 1.0);
    out.place = vec2f(side, along);
    out.size = vec4f(select(FLARE, HIT, hit), 0.0, 0.0, distance(frame.eye.xyz, at) / frame.viewport.w / half);
    out.light = vec4f(b.strength);
    return out;
  }
  let forward = (b.end - b.start) / len;
  let toEye = frame.eye.xyz - (b.start + b.end) * 0.5;
  let away = length(toEye);
  let pixel = away / frame.viewport.w;
  let width = b.width * b.strength;
  var least = max(LEAST_WIDTH * away, pixel);
  var across = max(width * GLOW_WIDTH, max(width, least) * PULSE_WIDTH);
  var y = select(-width * GLOW_WIDTH, len + width * GLOW_WIDTH, along > 0.0);
  if (look(LOOK_SHOTS)) {
    least *= WIDER;
    across = max(width * WIDE_GLOW, max(width, least) * PULSE_WIDTH);
    y = select(-width * WIDE_GLOW, len + width * WIDE_GLOW, along > 0.0);
  }
  let right = squareTo(cross(forward, toEye), vec3f(1.0, 0.0, 0.0));
  out.position = frame.viewProjection * vec4f(b.start + forward * y + right * side * across, 1.0);
  out.place = vec2f(side * across, y);
  out.size = vec4f(len, width, least, pixel);
  out.light = vec4f(b.strength, b.falloff, mix(0.2, 1.0, smoothstep(0.6, 1.2, b.width)), b.phase);
  return out;
}

// The colour at `d` (0 the middle, 1 the edge): white-hot in the core.
fn hot(colour: vec3f, d: f32, pixel: f32) -> vec3f {
  let core = 1.0 - smoothstep(0.02 - pixel * 0.5, max(0.44, 0.02 + pixel), d);
  return mix(colour, min(colour + 0.5, vec3f(1.0)), core) * 1.5 * (1.0 + 1.1 * core);
}

// The flare: a bright middle with a thin level streak across it.
fn flareShape(p: vec2f, pixel: f32) -> f32 {
  let disc = 1.0 - smoothstep(0.09, 0.24, length(p));
  let thin = max(0.04, pixel);
  let streak = (1.0 - abs(p.x)) * (1.0 - smoothstep(0.0, thin, abs(p.y))) * 0.04 / thin;
  return max(disc, streak);
}

// The glow where the beam hits: a small bright middle in a wide soft one.
fn hitShape(r: f32) -> f32 {
  let soft = max(1.0 - r, 0.0);
  return pow(soft, 3.0) * 0.45 + (1.0 - smoothstep(0.05, 0.25, r)) * 0.55;
}

// The pulses at `y` elmos along the beam: soft bright stretches, unevenly spaced, on their way to its end.
const PULSE_SPEED = 950.0; // elmos a second
const PULSE_SPACING = 200.0;
const PULSE_LENGTH = 35.0;
fn pulsesAt(y: f32, len: f32, phase: f32, seconds: f32) -> f32 {
  let at = (y - seconds * PULSE_SPEED) / PULSE_SPACING - phase;
  let uneven = (fract(floor(at + 0.5) * 0.618 + phase) - 0.5) * 0.3;
  let away = (fract(at + uneven + 0.5) - 0.5) * PULSE_SPACING / PULSE_LENGTH;
  return exp(-0.5 * away * away) * (1.0 - smoothstep(len - 2.0 * PULSE_LENGTH, len, y));
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let classes = frame.mode.x == 1u;
  let pixel = in.size.w;
  let len = in.size.x;
  if (len < 0.0) { // the flare or the hit
    let r = length(in.place);
    let shape = select(flareShape(in.place, pixel), hitShape(r) * in.light.x, len == HIT);
    if (classes) {
      if (shape < 0.5) { discard; }
      return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
    }
    return vec4f(hot(in.colour, r, pixel) * shape, 0.0);
  }
  let x = abs(in.place.x);
  let y = in.place.y;
  let share = clamp(y / len, 0.0, 1.0);
  let seconds = frame.shots.x / 30.0;
  let shimmer = sin(seconds * 40.0 + (in.light.w + share) * 6.28);
  let width = in.size.y * (1.0 - 0.3 * share) * (1.0 + 0.13 * shimmer);
  let body = max(width, in.size.z);
  let coverage = min(width * select(1.0, WIDER, look(LOOK_SHOTS)) / body, 1.0); // a beam thinner than the least is drawn as wide as that, dimmer
  let d = x / body;
  let inside = y >= 0.0 && y <= len;
  if (classes) {
    if (!inside || d > 0.7 || in.light.x < 0.25) { discard; }
    return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
  }
  var light = vec3f(0.0);
  var cover = 0.0;
  if (inside) {
    let edge = max(1.0 - d * d, 0.0);
    let strip = 0.83 * edge * edge * edge * (1.0 - smoothstep(0.93, 1.0, share));
    light = hot(in.colour, d, pixel / body) * strip * sqrt(coverage);
    cover = select(0.0, COVERING, look(LOOK_SHOTS)) * strip;
    let across = x / (body * mix(0.3, PULSE_WIDTH, coverage));
    let pulse = pulsesAt(y, len, in.light.w, seconds) * (1.0 - smoothstep(0.3, 1.0, across));
    light += in.colour * pulse * 3.3 * coverage * in.light.x;
  }
  let past = y - clamp(y, 0.0, len);
  if (look(LOOK_SHOTS)) {
    let wide = max(1.0 - length(vec2f(x, past)) / (in.size.y * WIDE_GLOW), 0.0);
    light += in.colour * pow(wide, 1.8) * 0.4 * in.light.z;
  } else {
    let glow = max(1.0 - length(vec2f(x, past)) / (in.size.y * GLOW_WIDTH), 0.0);
    light += in.colour * pow(glow, 1.8) * 0.17 * in.light.z;
  }
  return vec4f(light, cover) * in.light.x * (1.0 - in.light.y * share);
}
