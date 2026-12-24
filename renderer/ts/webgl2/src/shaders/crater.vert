// Scorch marks (webgpu's crater.wgsl), from five vec4 attributes (craters.ts CRATER_FLOATS).
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/ground-at.glsl"

layout(location = 0) in vec4 shape; // x, z, radius, rotation
layout(location = 1) in vec4 rect;  // u0, u1, v0, v1
layout(location = 2) in vec4 fade;  // born, alpha start, alpha decay, max alpha
layout(location = 3) in vec4 heat;  // heat start, heat decay, glow sustain, glow add
layout(location = 4) in vec4 more;  // fade-in frames; crowd: from, to, since
out vec2 vUv;
flat out vec3 vAlphaHeat; // alpha, temperature, the glow's alpha
flat out float vGlowAdd;
out vec3 vSunward;

const int GRID = 8;
const float LIFT = 1.5;
const float CROWDING = 0.5;

// The corner of the grid's cell that this vertex is on, in [-1, 1].
vec2 gridCorner(int index) {
  const ivec2 corners[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1), ivec2(0, 1));
  int cell = index / 6;
  ivec2 c = ivec2(cell % GRID, cell / GRID) + corners[index % 6];
  return vec2(c) / float(GRID) * 2.0 - 1.0;
}

// The sun's direction in the texture's own frame, times its light (webgpu's crater.wgsl sunward).
vec3 sunward(vec3 n, vec2 turn) {
  vec3 sun = frame.sun.xyz;
  vec3 t = vec3(n.x, n.y + 1.0, n.z);
  vec2 lean = t.xz * (dot(sun, t) / t.y) - sun.xz;
  return vec3(-dot(turn, lean), dot(vec2(-turn.y, turn.x), lean), dot(sun, n)) * 2.0 * frame.terrainScale.w;
}

void main() {
  vec2 c = gridCorner(gl_VertexID);
  vec2 turn = vec2(cos(shape.w), sin(shape.w));
  vec2 p = shape.xy + vec2(c.x * turn.x - c.y * turn.y, c.x * turn.y + c.y * turn.x) * shape.z * 0.5;
  float life = frame.shots.x - fade.x;
  float strength = min(1.0, life / more.x) * fade.y - life * fade.z;
  float alpha = clamp(strength, 0.0, fade.w);
  float crowd = mix(more.y, more.z, clamp((frame.shots.x - more.w) / more.x, 0.0, 1.0));
  float thinned = clamp(strength * (1.0 + crowd), 0.0, fade.w) / (1.0 + CROWDING * crowd);
  float hot = heat.x * exp(-0.033 * max(life - heat.z, 0.0) * heat.y);
  gl_Position = clipOf(vec3(p.x, groundAt(p.x, p.y) + LIFT, p.y));
  vUv = mix(rect.xz, rect.yw, c * 0.5 + 0.5);
  vAlphaHeat = life < 0.0 ? vec3(0.0) : vec3(thinned, hot, alpha);
  vGlowAdd = heat.w;
  ivec2 vertex = ivec2(floor(p / frame.terrainScale.x + 0.5));
  vSunward = sunward(normalize(gridNormal(vertex.x, vertex.y, 1)), turn);
}
