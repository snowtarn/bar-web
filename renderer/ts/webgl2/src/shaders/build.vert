// Nano streams (webgpu's build.wgsl).
//
// PARTICLES glowing dots per builder at work, flowing from its nano piece to
// its target (the other way when reclaiming). The stream's attributes advance
// every PARTICLES instances (their divisor).
#include "include/vertex.glsl"
#include "include/shot-vertex.glsl"

uniform sampler2D teams;
layout(location = 0) in vec4 origin; // start, team
layout(location = 1) in vec4 goal;   // target, action
layout(location = 2) in vec4 extra;  // radius, builder id, nozzle index and count

const float PERIOD = 60.0;
const uint RECLAIM = 3u;
const uint PARTICLES = uint(SCENE_STREAM_PARTICLES);

float hash(uint n) {
  uint x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return float((x >> 22u) ^ x) / 4294967295.0;
}

void main() {
  vClass = CLASS_BUILD;
  vRound = 1u;
  if (!(frame.shots.x > -1e30)) {
    hide();
    return;
  }
  uint k = uint(gl_InstanceID) % PARTICLES;
  uint action = uint(goal.w);
  vec3 a = origin.xyz;
  vec3 b = goal.xyz;
  if (action == RECLAIM) {
    a = goal.xyz;
    b = origin.xyz;
  }
  vec3 team = texelFetch(teams, ivec2(int(uint(origin.w) % 256u), 0), 0).rgb;
  const uint slots = PARTICLES - 2u;
  if (k >= slots) {
    bool nozzle = k == slots;
    vec3 centre = nozzle ? origin.xyz : goal.xyz;
    discCorner(centre, nozzle ? 18.0 : 24.0, gl_VertexID % 6);
    vRound = HALO;
    vColour = vec4(team, (nozzle ? 0.45 : 0.32) / extra.w);
    return;
  }
  // Fixed launch times keep particles in order when the stream changes length.
  float launch = (float(k) + hash(uint(extra.y))) * (PERIOD / float(slots));
  float cycle = floor((frame.shots.x - launch) / PERIOD);
  float age = frame.shots.x - (cycle * PERIOD + launch);
  float duration = clamp(distance(a, b) / 4.0, 6.0, PERIOD);
  if (age >= duration || k % uint(extra.w) != uint(extra.z)) { hide(); return; }
  uint seed = uint(extra.y) * 7919u + uint(cycle + 1.0) * slots + k;
  float phase = age / duration;
  vec3 spread = normalize(vec3(hash(seed + 1u) - 0.5, hash(seed + 2u) - 0.5, hash(seed + 3u) - 0.5) + vec3(1e-4));
  float open = action == RECLAIM ? 1.0 - phase : phase;
  vec3 p = mix(a, b, phase) + spread * extra.x * 0.5 * open;
  discCorner(p, visibleWidth(3.0, p, 3.0), gl_VertexID % 6);
  vColour = vec4(team, 0.9 * sin(3.14159 * phase));
}
