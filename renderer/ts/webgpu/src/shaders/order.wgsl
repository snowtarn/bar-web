// Order lines (order-lines.ts): each segment a quad of its width in
// pixels on the screen between its ends (cut at the near plane), dashed and
// moving towards the target where it leads from one place to the next (as the
// engine's stippled queue lines), drawn over everything (no depth test), as
// the engine draws a selected unit's queue.
#include "include/frame.wgsl"

@group(0) @binding(1) var<storage, read> segments: array<vec4f>; // a, width; b, dashed; colour

const NEAR = 1e-3;
const DASH = 16.0; // pixels a dash and its gap take
const GAP = 0.25; // of a dash
const CORNERS = array(vec2f(0, -1), vec2f(1, -1), vec2f(1, 1), vec2f(0, -1), vec2f(1, 1), vec2f(0, 1));

struct Out {
  @builtin(position) position: vec4f,
  @location(0) colour: vec4f,
  @location(1) along: f32, // pixels from the segment's start
  @location(2) @interpolate(flat) dashed: f32,
}

// p moved along towards q until it is in front of the camera.
fn inFront(p: vec4f, q: vec4f) -> vec4f {
  if (p.w >= NEAR) { return p; }
  return mix(p, q, (NEAR - p.w) / (q.w - p.w));
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) i: u32) -> Out {
  let a = segments[i * 3u];
  let b = segments[i * 3u + 1u];
  var out: Out;
  out.colour = segments[i * 3u + 2u];
  out.dashed = b.w;
  let ca = frame.viewProjection * vec4f(a.xyz, 1.0);
  let cb = frame.viewProjection * vec4f(b.xyz, 1.0);
  if (ca.w < NEAR && cb.w < NEAR) { out.position = vec4f(0.0, 0.0, -1.0, 1.0); return out; }
  let pa = inFront(ca, cb);
  let pb = inFront(cb, ca);
  let half = frame.viewport.xy * 0.5;
  let sa = pa.xy / pa.w * half;
  let sb = pb.xy / pb.w * half;
  let length_ = length(sb - sa);
  let dir = select(vec2f(1.0, 0.0), (sb - sa) / length_, length_ > 1e-4);
  let normal = vec2f(-dir.y, dir.x);
  let c = CORNERS[index];
  let end = select(pa, pb, c.x > 0.5);
  let s = select(sa, sb, c.x > 0.5) + (normal * c.y + dir * (c.x * 2.0 - 1.0)) * a.w * 0.5;
  out.position = vec4f(s / half * end.w, end.z, end.w);
  out.along = c.x * length_;
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (in.dashed > 0.5) {
    let time = select(0.0, frame.shots.x, frame.shots.x > -1e30);
    if (fract((in.along - time) / DASH) < GAP) { discard; }
  }
  if (frame.mode.x == 1u) { return classColour(CLASS_ORDER, 0u); }
  return in.colour;
}
