// Blob shadows (webgpu's blob-shadow.wgsl), from one vec4 attribute (discs.ts BLOB_FLOATS).
//
// A soft dark disc where the sun casts the shadow of the unit's middle.
#include "include/vertex.glsl"
#include "include/heights.glsl"
#include "include/ground-at.glsl"

layout(location = 0) in vec4 blob; // x, middle's height, z, radius
out vec2 vLocal;
flat out float vStrength;

const float DARKEST = 0.45;
const float SIZE = 0.8;
const float LIFT = 1.0;

void main() {
  const vec2 corners[6] = vec2[6](vec2(-1, -1), vec2(1, -1), vec2(-1, 1), vec2(1, -1), vec2(1, 1), vec2(-1, 1));
  vec2 c = corners[gl_VertexID];
  vec3 sun = frame.sun.xyz;
  float above = max(blob.y - groundAt(blob.x, blob.z), 0.0);
  vec2 centre = vec2(blob.x, blob.z) - sun.xz / max(sun.y, 0.2) * above;
  float r = blob.w * SIZE;
  vec2 p = centre + c * r;
  gl_Position = clipOf(vec3(p.x, groundAt(p.x, p.y) + LIFT, p.y));
  vLocal = c;
  vStrength = DARKEST * clamp(1.0 - above / (6.0 * r), 0.2, 1.0);
}
