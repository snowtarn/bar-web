// The foam and spray at the water's surface (scene's water-particles.ts works out each particle on
// the CPU): a square lying flat on the water, turned along its motion, or facing the camera. What is
// under the surface is not drawn. The shapes stand in for BAR's textures, made of noise.
#include "include/frame.wgsl"
#include "include/noise.wgsl"
#include "include/foam.wgsl"

// water-particles.ts WATER_PARTICLE_FLOATS
struct Particle {
  position: vec3f,
  size: f32,
  colour: vec4f,
  shape: u32, // the shape, how it lies, whether its axis points down
  seed: f32,
  axis: vec2f, // x and z of the square's first side
}
@group(0) @binding(1) var<storage, read> particles: array<Particle>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) colour: vec4f,
  @location(1) local: vec2f,
  @location(2) emerged: f32, // 0 at the surface, 1 well over it
  @location(3) @interpolate(flat) shape: u32,
  @location(4) @interpolate(flat) seed: f32,
}

const LIE_FLAT = 1u;
const LIE_ALONG = 2u;
const AXIS_DOWN = 0x40u;
// Spray fades in over this share of its half width above the surface: no line where they cross.
const EMERGES = 0.4;

fn unitOr(v: vec3f, otherwise: vec3f) -> vec3f {
  return select(otherwise, normalize(v), dot(v, v) > 1e-6);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let p = particles[instance];
  let sx = select(-1.0, 1.0, index == 2u || index == 4u || index == 5u);
  let sy = select(-1.0, 1.0, index == 1u || index == 2u || index == 4u);
  let lie = (p.shape >> 4u) & 3u;
  let level = sqrt(max(1.0 - dot(p.axis, p.axis), 0.0));
  let axis = vec3f(p.axis.x, select(level, -level, (p.shape & AXIS_DOWN) != 0u), p.axis.y);
  let toEye = normalize(frame.eye.xyz - p.position);
  var right = axis;
  var up = vec3f(-axis.z, 0.0, axis.x);
  if (lie == LIE_ALONG) {
    up = unitOr(cross(toEye, axis), vec3f(0.0, 0.0, 1.0));
    right = cross(up, toEye);
  } else if (lie != LIE_FLAT) {
    right = unitOr(cross(vec3f(0.0, 1.0, 0.0), toEye), vec3f(1.0, 0.0, 0.0));
    up = cross(toEye, right);
  }
  let at = p.position + (right * sx + up * sy) * p.size;
  var out: Out;
  out.position = frame.viewProjection * vec4f(at, 1.0);
  out.colour = p.colour;
  out.local = vec2f(sx, sy);
  out.emerged = select(at.y / (EMERGES * p.size), 1.0, lie == LIE_FLAT);
  out.shape = p.shape & 0xfu;
  out.seed = p.seed;
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u || in.emerged < 0.0 || dot(in.local, in.local) >= 1.0) { discard; }
  let t = foamTexel(in.shape, in.local, in.seed);
  return vec4f(in.colour.rgb * t.x, in.colour.a * t.y) * min(in.emerged, 1.0);
}
