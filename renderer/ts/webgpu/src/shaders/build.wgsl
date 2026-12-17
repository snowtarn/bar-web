// Nano streams: for each builder at work, PARTICLES small glowing dots
// flowing from its nano piece to its target (the other way when reclaiming),
// spreading over the target as they go, in the builder's team colour. Simple
// shapes, not BAR's effects.
#include "include/shot-common.wgsl"

@group(0) @binding(2) var<storage, read> streams: array<vec4f>; // origin.xyz team, goal.xyz action, radius
@group(0) @binding(3) var<storage, read> teams: array<vec4f>;

const PARTICLES = u32(SCENE_STREAM_PARTICLES);
const PERIOD = 24.0; // frames a particle takes from end to end
const RECLAIM = 3u;

fn hash(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967295.0;
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  var out: Out;
  if (!(frame.shots.x > -1e30)) { out.position = HIDDEN; return out; } // shots off: no time to animate by
  let builder = instance / PARTICLES;
  let k = instance % PARTICLES;
  let origin = streams[builder * 3u];
  let goal = streams[builder * 3u + 1u];
  let radius = streams[builder * 3u + 2u].x;
  let action = u32(goal.w);
  var a = origin.xyz;
  var b = goal.xyz;
  if (action == RECLAIM) { a = goal.xyz; b = origin.xyz; }
  let seed = builder * 7919u + k;
  let phase = fract(frame.shots.x / PERIOD + hash(seed));
  // a direction across the stream, fixed per particle, opening up towards the target
  let spread = normalize(vec3f(hash(seed + 1u) - 0.5, hash(seed + 2u) - 0.5, hash(seed + 3u) - 0.5) + vec3f(1e-4));
  let open = select(phase, 1.0 - phase, action == RECLAIM);
  let p = mix(a, b, phase) + spread * radius * 0.5 * open;
  discCorner(p, visibleWidth(3.0, p, 3.0), index % 6u, &out);
  out.round = 1u;
  out.pixelClass = CLASS_BUILD;
  out.colour = vec4f(teams[u32(origin.w) % 256u].rgb, 0.9 * sin(3.14159 * phase));
  return out;
}
