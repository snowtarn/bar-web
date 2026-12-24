// The marks units leave on the ground (webgpu's ground-track.wgsl): a factor of the ground's colour, 0.5
// leaving it as it is.
#include "include/fragment.glsl"
#include "include/noise.glsl"

in vec2 vAt;
in vec2 vWorld;
flat in vec4 vShape;
flat in float vStrength;

const float FEET = 1.0;
const vec3 PRESSED = vec3(0.68, 0.65, 0.63);

// Left and right feet in turn.
float feet(vec2 at, float along, float half_, float pixel) {
  float step_ = max(half_ * 1.1, 5.0);
  float foot = along / step_;
  float side = fract(foot * 0.5) >= 0.5 ? 1.0 : -1.0;
  vec2 off = vec2(at.x - side * half_ * 0.55, (fract(foot) - 0.5) * step_) / vec2(half_ * 0.22, step_ * 0.38);
  return 1.0 - smoothstep(0.7 - pixel / half_, 1.0 + pixel / half_, length(off));
}

// Two bands with the prints of their links.
float bands(vec2 at, float along, float half_, float pixel) {
  float wide = half_ * 0.32;
  float off = abs(abs(at.x) - half_ + wide) / wide;
  float links = smoothstep(0.2, 0.5, abs(fract(along / 5.0) - 0.5) * 2.0);
  return (1.0 - smoothstep(0.65, 1.0, off)) * mix(links, 0.75, smoothstep(0.6, 1.8, pixel));
}

void main() {
  float pixel_ = length(fwidth(vAt));
  if (classMode()) discard;
  float half_ = vShape.x;
  float along = vShape.z + vAt.y + vShape.y;
  float print = vShape.w == FEET ? feet(vAt, along, half_, pixel_) : bands(vAt, along, half_, pixel_);
  float uneven = 0.6 + 0.4 * noise(vWorld * 0.11);
  fragColour = vec4(0.5 * mix(vec3(1.0), PRESSED, print * uneven * vStrength), 1.0);
}
