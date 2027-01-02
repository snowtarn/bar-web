// Nano streams: small glowing dots flowing from each nano piece of a builder at work to its
// target (the other way when reclaiming), spreading over the target as they go, in the builder's
// team colour. A builder's SLOTS dots leave its pieces in turn, and a faint glow marks both ends.
// Simple shapes, not BAR's effects.
#include "include/shot-common.wgsl"

@group(0) @binding(2) var<storage, read> streams: array<vec4f>; // origin.xyz team, goal.xyz action, extra
@group(0) @binding(3) var<storage, read> teams: array<vec4f>;

const PARTICLES = u32(SCENE_STREAM_PARTICLES);
const SLOTS = PARTICLES - 2u; // the last two are the glows
const PERIOD = 60.0; // frames in which every slot sends one dot, more on a longer flight
const SPEED = 3.0; // elmos a frame, as the engine's nano particles
const SHORTEST = 6.0; // frames
const RECLAIM = 3u;

fn hash(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967295.0;
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  var out: Out;
  if (!(frame.shots.x > -1e30)) { out.position = HIDDEN; return out; } // shots off: no time to animate by
  let stream = instance / PARTICLES;
  let k = instance % PARTICLES;
  let origin = streams[stream * 3u];
  let goal = streams[stream * 3u + 1u];
  let extra = streams[stream * 3u + 2u]; // radius, builder id, nozzle index and count
  let action = u32(goal.w);
  var a = origin.xyz;
  var b = goal.xyz;
  if (action == RECLAIM) { a = goal.xyz; b = origin.xyz; }
  let team = teams[u32(origin.w) % 256u].rgb;
  if (k >= SLOTS) {
    let nozzle = k == SLOTS;
    let centre = select(goal.xyz, origin.xyz, nozzle);
    discCorner(centre, select(24.0, 18.0, nozzle), index % 6u, &out);
    out.round = HALO;
    out.pixelClass = CLASS_BUILD;
    out.colour = vec4f(team, select(0.32, 0.45, nozzle) / extra.w);
    return out;
  }
  let duration = max(distance(a, b) / SPEED, SHORTEST);
  // Whole PERIODs: a dot keeps its launch time while the stream's length changes a little.
  let period = PERIOD * ceil(duration / PERIOD);
  let launch = (f32(k) + hash(u32(extra.y))) * (period / f32(SLOTS));
  let cycle = floor((frame.shots.x - launch) / period); // -1 and less before the slot's first dot
  let age = frame.shots.x - (cycle * period + launch);
  if (cycle < 0.0 || age >= duration || k % u32(extra.w) != u32(extra.z)) { out.position = HIDDEN; return out; }
  let seed = u32(extra.y) * 7919u + u32(cycle) * SLOTS + k;
  let phase = age / duration;
  // a direction across the stream, fixed per particle, opening up towards the target
  let spread = normalize(vec3f(hash(seed + 1u) - 0.5, hash(seed + 2u) - 0.5, hash(seed + 3u) - 0.5) + vec3f(1e-4));
  let open = select(phase, 1.0 - phase, action == RECLAIM);
  let p = mix(a, b, phase) + spread * extra.x * 0.5 * open;
  discCorner(p, visibleWidth(3.0, p, 3.0), index % 6u, &out);
  out.round = 1u;
  out.pixelClass = CLASS_BUILD;
  out.colour = vec4f(team, 0.9 * sin(3.14159 * phase));
  return out;
}
