// Laser beams (webgpu's beam.wgsl vs), from beams.ts BEAM_FLOATS as four vec4 attributes.
#include "include/vertex.glsl"

layout(location = 0) in vec4 startWidth;
layout(location = 1) in vec4 endStrength;
layout(location = 2) in vec4 colourFalloff;
layout(location = 3) in vec4 flarePhaseHit;
out vec2 vPlace;
flat out vec3 vColour;
flat out vec4 vSize;
flat out vec4 vLight;

const float LEAST_WIDTH = 0.0018;
const float GLOW_WIDTH = 8.0;
const float WIDE_GLOW = 13.0;
const float WIDER = 1.35;
const float PULSE_WIDTH = 2.0;
const float FLARE = -1.0;
const float HIT = -2.0;

vec3 squareTo(vec3 x, vec3 otherwise) {
  return dot(x, x) > 1e-6 ? normalize(x) : otherwise;
}

// Six vertices draw the beam, six more its flare, the last six its hit.
void main() {
  int c = gl_VertexID % 6;
  float side = c == 2 || c == 4 || c == 5 ? 1.0 : -1.0;
  float along = c == 1 || c == 2 || c == 4 ? 1.0 : -1.0;
  vec3 start = startWidth.xyz;
  vec3 end = endStrength.xyz;
  float strength = endStrength.w;
  float len = distance(start, end);
  vPlace = vec2(side, along);
  vColour = colourFalloff.rgb;
  vSize = vec4(0.0);
  vLight = vec4(strength, colourFalloff.w, mix(0.2, 1.0, smoothstep(0.6, 1.2, startWidth.w)), flarePhaseHit.y);
  gl_Position = HIDDEN;
  if (len < 0.01) return;
  if (gl_VertexID >= 6) {
    bool hit = gl_VertexID >= 12;
    float size = hit ? flarePhaseHit.z : flarePhaseHit.x;
    if (size <= 0.0) return;
    vec3 at = hit ? end : start;
    vec3 toEye = normalize(frame.eye.xyz - at);
    vec3 right = squareTo(cross(vec3(0.0, 1.0, 0.0), toEye), vec3(1.0, 0.0, 0.0));
    vec3 offset = right * side + cross(toEye, right) * along + toEye * (hit ? 0.5 : 0.0);
    gl_Position = clipOf(at + offset * size);
    vSize = vec4(hit ? HIT : FLARE, 0.0, 0.0, distance(frame.eye.xyz, at) / frame.viewport.w / size);
    return;
  }
  vec3 forward = (end - start) / len;
  vec3 toEye = frame.eye.xyz - (start + end) * 0.5;
  float away = length(toEye);
  float pixelSize = away / frame.viewport.w;
  float width = startWidth.w * strength;
  float least = max(LEAST_WIDTH * away, pixelSize) * (look(LOOK_SHOTS) ? WIDER : 1.0);
  float glow = width * (look(LOOK_SHOTS) ? WIDE_GLOW : GLOW_WIDTH);
  float across = max(glow, max(width, least) * PULSE_WIDTH);
  float y = along > 0.0 ? len + glow : -glow;
  vec3 right = squareTo(cross(forward, toEye), vec3(1.0, 0.0, 0.0));
  gl_Position = clipOf(start + forward * y + right * side * across);
  vPlace = vec2(side * across, y);
  vSize = vec4(len, width, least, pixelSize);
}
