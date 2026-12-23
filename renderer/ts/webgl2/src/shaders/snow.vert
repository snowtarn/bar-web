// Snow (webgpu's snow.wgsl vs), from the scene's snow.ts.
#include "include/vertex.glsl"

layout(location = 0) in vec4 sideSunkDrift;
layout(location = 1) in vec4 number;
out vec2 vLocal;
flat out float vLight;

const float FLAKE = 3.8; // half width in elmos
const float LEAST = 2.0; // half width in pixels: a smaller one would twinkle, and is drawn as wide as that, dimmer
const float OPACITY = 0.66;

float strewn(vec2 flake, float k) {
  return fract(sin(dot(flake, vec2(12.9898, 78.233)) + k * 37.719) * 43758.5453);
}

void main() {
  int corner = gl_VertexID % 6;
  vec2 flake = vec2(float(gl_VertexID / 6), number.x);
  float side = sideSunkDrift.x;
  vec3 strewnAt = vec3(strewn(flake, 0.0), strewn(flake, 1.0), strewn(flake, 2.0)) * side;
  vec3 moved = strewnAt + vec3(sideSunkDrift.z, -sideSunkDrift.y, sideSunkDrift.w) - frame.eye.xyz;
  vec3 fromEye = moved - floor(moved / side) * side - 0.5 * side;
  vec3 toEye = -normalize(fromEye);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toEye) + vec3(1e-5, 0.0, 0.0));
  vec3 up = cross(toEye, right);
  vLocal = vec2(
    corner == 2 || corner == 4 || corner == 5 ? 1.0 : -1.0,
    corner == 1 || corner == 2 || corner == 4 ? 1.0 : -1.0
  );
  float drawn = max(FLAKE, LEAST * length(fromEye) / frame.viewport.w);
  float thinned = FLAKE / drawn;
  gl_Position = clipOf(frame.eye.xyz + fromEye + (right * vLocal.x + up * vLocal.y) * drawn);
  vLight = OPACITY * cos(1.5 * strewn(flake, 3.0)) * thinned * thinned;
}
