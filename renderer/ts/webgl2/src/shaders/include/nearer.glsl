// Flashes and clouds tested as if nearer to the eye, so that the ground does not cut them off
// (webgpu's include/nearer.wgsl).
const float NEARER_MOST = 3.0;
const float NEARER_SLOPE = 0.25;

vec4 clipNearer(vec3 p, float by) {
  vec4 clip = clipOf(p);
  vec3 toEye = frame.eye.xyz - p;
  vec4 near = clipOf(p + toEye * min(by / length(toEye), 0.5));
  return vec4(clip.xy, near.z / near.w * clip.w, clip.w);
}

float clearOfGround(float side, float halfWidth, float above, float rise) {
  float under = max(halfWidth * sqrt(1.0 - min(rise * rise, 1.0)) - above, 0.0);
  float nearer = min(under / max(rise, 0.01), NEARER_MOST * halfWidth);
  return (side < 0.0 ? nearer : 0.0) + NEARER_SLOPE * halfWidth;
}
