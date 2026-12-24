// Smoke trails and bubbles (webgpu's trail.wgsl), one instance a piece.
#include "include/vertex.glsl"
#include "include/shot-vertex.glsl"
#include "include/view-grid.glsl"

layout(location = 0) in vec4 fromFrame; // from, the frame it was laid
layout(location = 1) in vec3 to;        // to; a bubble: lifetime, size, opacity
layout(location = 2) in uint word;      // flags | slot << 8 (a wake) | weapon << 16

const uint FIRST_PIECE = 1u;
const uint BUBBLE_PIECE = 2u;
const uint WAKE_PIECE = 4u;

float smokeFade(float t, vec3 e, vec3 dir) {
  return clamp((1.0 - t) * (0.7 + abs(dot(e, dir))), 0.0, 1.0);
}

void bubbleCorner(float age, int c) {
  vec3 at = fromFrame.xyz + vec3(0.0, 0.2 * age, 0.0);
  if (age > to.x || at.y > 0.0 || !inSight(at)) {
    hide();
    return;
  }
  float size = to.y * (1.0 - 0.6 * pow(0.8, age)) + 0.01 * age;
  discCorner(at, visibleWidth(size * 2.0, at, 1.0), c);
  vRound = BUBBLE;
  vColour = vec4(1.0, 1.0, 1.0, to.z);
}

void smokeCorner(uint weapon, float age, int c) {
  vec4 smoke = weaponSmoke(weapon);
  float life = max(smoke.x, 1.0);
  if (age > life + 1.0 || !inSight(to)) {
    hide();
    return;
  }
  bool newer = c == 1 || c == 2 || c == 4;
  float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
  vec3 end = newer ? to : fromFrame.xyz;
  float t = (newer ? age : age + 1.0) / life;
  vec3 dir = to - fromFrame.xyz;
  dir = dot(dir, dir) > 1e-8 ? normalize(dir) : vec3(0.0, 1.0, 0.0);
  vec3 e = normalize(end - frame.eye.xyz);
  vec3 across = cross(e, dir);
  across = dot(across, across) > 1e-8 ? normalize(across) : vec3(1.0, 0.0, 0.0);
  float half_ = visibleWidth((1.0 + t * smoke.y) * 2.0, end, 1.0) * 0.5;
  if (look(LOOK_SMOKE)) half_ = visibleWidth((2.5 + sqrt(t) * smoke.y * 1.5) * 2.0, end, 3.0) * 0.5;
  vPlace = end + across * side * half_;
  gl_Position = clipOf(vPlace);
  vLocal = vec2(side, newer ? 1.0 : 0.0);
  float fade = smokeFade(t, e, dir) * smoke.w;
  if (!newer && (word & FIRST_PIECE) != 0u) fade = 0.0;
  vColour = vec4(vec3(smoke.z), fade);
  vRound = SMOKE;
}

void wakePiece(uint weapon, float age, int c) {
  if (age >= WAKE_FRAMES || !inSight(to)) {
    hide();
    return;
  }
  vClass = CLASS_SHOT;
  wakeCorner(fromFrame.xyz, to, vec2(age + 1.0, age), weaponFlame(weapon).y, float((word >> 8u) & 63u), c);
}

void main() {
  uint weapon = word >> 16u;
  float age = frame.shots.x - fromFrame.w;
  vClass = CLASS_EFFECT;
  vRound = 0u;
  vPlace = vec3(0.0);
  if (age < 0.0) {
    hide();
    return;
  }
  if ((word & BUBBLE_PIECE) != 0u) bubbleCorner(age, gl_VertexID);
  else if ((word & WAKE_PIECE) != 0u) wakePiece(weapon, age, gl_VertexID);
  else smokeCorner(weapon, age, gl_VertexID);
}
