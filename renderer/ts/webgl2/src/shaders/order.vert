// Order lines (webgpu's order.wgsl): a quad per segment, its width in pixels on
// the screen, cut at the near plane, dashed and moving where it leads to a
// target, from three vec4 attributes (order-lines.ts SEGMENT_FLOATS).
#include "include/vertex.glsl"

layout(location = 0) in vec4 a; // start, width (pixels)
layout(location = 1) in vec4 b; // end, dashed
layout(location = 2) in vec4 colour;
out vec4 vColour;
out float vAlong;
flat out float vDashed;

const float NEAR = 1e-3;
const vec2 CORNERS[6] = vec2[6](vec2(0, -1), vec2(1, -1), vec2(1, 1), vec2(0, -1), vec2(1, 1), vec2(0, 1));

vec4 inFront(vec4 p, vec4 q) {
  return p.w >= NEAR ? p : mix(p, q, (NEAR - p.w) / (q.w - p.w));
}

void main() {
  vColour = colour;
  vDashed = b.w;
  vec4 ca = frame.viewProjection * vec4(a.xyz, 1.0);
  vec4 cb = frame.viewProjection * vec4(b.xyz, 1.0);
  vAlong = 0.0;
  if (ca.w < NEAR && cb.w < NEAR) { gl_Position = HIDDEN; return; }
  vec4 pa = inFront(ca, cb);
  vec4 pb = inFront(cb, ca);
  vec2 half_ = frame.viewport.xy * 0.5;
  vec2 sa = pa.xy / pa.w * half_;
  vec2 sb = pb.xy / pb.w * half_;
  float len = length(sb - sa);
  vec2 dir = len > 1e-4 ? (sb - sa) / len : vec2(1.0, 0.0);
  vec2 normal = vec2(-dir.y, dir.x);
  vec2 c = CORNERS[gl_VertexID];
  vec4 end = c.x > 0.5 ? pb : pa;
  vec2 s = (c.x > 0.5 ? sb : sa) + (normal * c.y + dir * (c.x * 2.0 - 1.0)) * a.w * 0.5;
  gl_Position = toGl(vec4(s / half_ * end.w, end.z, end.w));
  vAlong = c.x * len;
}
