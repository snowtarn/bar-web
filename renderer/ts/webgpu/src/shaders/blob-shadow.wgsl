// Blob shadows (blob-shadows.ts): a soft dark disc on the ground per
// unit drawn as its model, where the sun casts the shadow of its middle (a
// flying unit's falls away from it), fainter the higher the unit is above it.
#include "include/frame.wgsl"
#include "include/heights.wgsl"
#include "include/ground-at.wgsl"

@group(0) @binding(2) var<storage, read> blobs: array<vec4f>; // x, middle's height, z, radius

const DARKEST = 0.45;
const SIZE = 0.8; // of the model's radius
const LIFT = 1.0; // elmos above the ground

struct Out {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) strength: f32,
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let blob = blobs[instance];
  let corners = array(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, 1));
  let c = corners[index];
  let sun = frame.sun.xyz;
  let above = max(blob.y - groundAt(blob.x, blob.z), 0.0);
  let centre = vec2f(blob.x, blob.z) - sun.xz / max(sun.y, 0.2) * above;
  let r = blob.w * SIZE;
  let p = centre + c * r;
  var out: Out;
  out.position = frame.viewProjection * vec4f(p.x, groundAt(p.x, p.y) + LIFT, p.y, 1.0);
  out.local = c;
  out.strength = DARKEST * clamp(1.0 - above / (6.0 * r), 0.2, 1.0);
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { discard; }
  let d = dot(in.local, in.local);
  if (d > 1.0) { discard; }
  return vec4f(0.0, 0.0, 0.0, in.strength * (1.0 - d) * (1.0 - d));
}
