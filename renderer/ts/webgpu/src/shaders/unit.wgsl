// One box per unit, sized by its unit definition, or, when the box would be
// smaller than frame.viewport.z pixels, a square marker of that size facing the
// screen. 36 vertices made in the shader; the instance's position, orientation,
// team and definition from storage buffers. An instance of a unit that has a
// model asks for the marker only (extra.y = 1), dissolved against the model by
// the model's fade (extra.z; unit-batches.ts). Features without a model use
// the same pipeline with FEATURES set: a tree (definition shape 1) is a green
// cone, anything else a brown box; features have no markers.
#include "include/frame.wgsl"

override FEATURES: bool = false;
@group(0) @binding(1) var<storage, read> units: array<vec4f>; // x y z team, orientation, definition marker fade built
@group(0) @binding(2) var<storage, read> defs: array<vec4f>;  // half width, height, half length, shape (0 box, 1 tree)
@group(0) @binding(3) var<storage, read> teams: array<vec4f>; // colour

struct Out {
  @builtin(position) position: vec4f,
  @location(0) normal: vec3f,
  @location(1) @interpolate(flat) team: u32,
  @location(2) @interpolate(flat) marker: u32,
  @location(3) local: vec2f,
  @location(4) @interpolate(flat) fade: f32,
  @location(5) @interpolate(flat) shape: u32,
  @location(6) world: vec3f,
}

const NORMALS = array(vec3f(1, 0, 0), vec3f(-1, 0, 0), vec3f(0, 1, 0), vec3f(0, -1, 0), vec3f(0, 0, 1), vec3f(0, 0, -1));
const ORDER = array(0u, 1u, 2u, 0u, 2u, 3u);
const TREE = 1u;

// Corner c (0..3) of a square from -1 to 1.
fn square(c: u32) -> vec2f {
  return vec2f(select(-1.0, 1.0, c == 1u || c == 2u), select(-1.0, 1.0, c >= 2u));
}

// Corner c (0..3) of face f, in a cube from -1 to 1.
fn corner(f: u32, c: u32) -> vec3f {
  let n = NORMALS[f];
  var u = vec3f(0, 1, 0);
  if (f == 2u || f == 3u) { u = vec3f(0, 0, 1); }
  let v = cross(n, u);
  let q = square(c);
  return n + u * q.x + v * q.y;
}

fn markerVertex(index: u32, centre: vec4f) -> vec4f {
  if (index >= 6u) { return vec4f(0.0, 0.0, -2.0, 1.0); } // outside the clip volume: nothing drawn
  let offset = square(ORDER[index]) * frame.viewport.z / frame.viewport.xy;
  // Drawn a little towards the camera, so the terrain under the unit does not cut it.
  return vec4f(centre.xy + offset * centre.w, centre.z - 0.002 * centre.w, centre.w);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let place = units[instance * 3u];
  let q = units[instance * 3u + 1u];
  let extra = units[instance * 3u + 2u];
  let team = u32(place.w);
  let def = defs[u32(extra.x)];
  let size = def.xyz;
  let centre = frame.viewProjection * vec4f(place.xyz + rotateBy(q, vec3f(0.0, size.y * 0.5, 0.0)), 1.0);
  let extent = max(max(size.x, size.z), size.y * 0.5);
  let pixels = extent * frame.viewport.w / max(centre.w, 1e-3);
  var out: Out;
  out.team = team % 256u;
  out.fade = extra.z;
  out.shape = u32(def.w);
  if (!FEATURES && (extra.y == 1.0 || (frame.mode.z == 1u && pixels < frame.viewport.z * 0.5))) {
    out.position = markerVertex(index, centre);
    out.normal = vec3f(0, 1, 0);
    out.marker = 1u;
    out.local = square(ORDER[index % 6u]);
    out.world = place.xyz;
    return out;
  }
  let face = index / 6u;
  var local = corner(face, ORDER[index % 6u]);
  if (out.shape == TREE && local.y > 0.0) { local = vec3f(0.0, local.y, 0.0); } // a cone (a pyramid)
  let scaled = vec3f(size.x, size.y * 0.5, size.z) * local + vec3f(0.0, size.y * 0.5, 0.0);
  out.world = place.xyz + rotateBy(q, scaled);
  out.position = frame.viewProjection * vec4f(out.world, 1.0);
  out.normal = rotateBy(q, NORMALS[face]);
  out.marker = 0u;
  out.local = vec2f(0.0);
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (in.marker == 1u && dither(in.position.xy) < in.fade) { discard; }
  if (frame.mode.x == 1u) {
    let kind = select(select(CLASS_UNIT, CLASS_MARKER, in.marker == 1u), CLASS_FEATURE, FEATURES);
    return classColour(kind, in.team);
  }
  if (FEATURES) {
    let colour = select(vec3f(0.42, 0.36, 0.28), vec3f(0.18, 0.42, 0.16), in.shape == TREE);
    return vec4f(hazed(lit(colour, in.normal, 0.45), in.world), 1.0);
  }
  let colour = teams[in.team].rgb;
  if (in.marker == 1u) {
    // A dark rim, so neighbouring markers and light terrain do not blend.
    let rim = max(abs(in.local.x), abs(in.local.y)) > 0.7;
    return vec4f(select(colour, colour * 0.25, rim), 1.0);
  }
  return vec4f(hazed(lit(colour, in.normal, 0.45), in.world), 1.0);
}
