// Snow (scene's snow.ts): each instance is a layer of flakes strewn over a cube that repeats around the
// camera; a flake is a soft dot, added to what is behind.
#include "include/frame.wgsl"

// snow.ts SNOW_FLOATS
struct Layer {
  side: f32,
  sunk: f32,
  drift: vec2f,
  number: vec4f, // x; the rest unused
}
@group(0) @binding(1) var<storage, read> layers: array<Layer>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) light: f32,
}

const FLAKE = 3.8; // half width in elmos
const LEAST = 2.0; // half width in pixels: a smaller one would twinkle, and is drawn as wide as that, dimmer
const COLOUR = vec3f(0.8, 0.8, 0.9);
const OPACITY = 0.66;

fn strewn(flake: vec2f, k: f32) -> f32 {
  return fract(sin(dot(flake, vec2f(12.9898, 78.233)) + k * 37.719) * 43758.5453);
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let layer = layers[instance];
  let corner = index % 6u;
  let flake = vec2f(f32(index / 6u), layer.number.x);
  let strewnAt = vec3f(strewn(flake, 0.0), strewn(flake, 1.0), strewn(flake, 2.0)) * layer.side;
  let moved = strewnAt + vec3f(layer.drift.x, -layer.sunk, layer.drift.y) - frame.eye.xyz;
  let fromEye = moved - floor(moved / layer.side) * layer.side - 0.5 * layer.side;
  let toEye = -normalize(fromEye);
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), toEye) + vec3f(1e-5, 0.0, 0.0));
  let up = cross(toEye, right);
  let local = vec2f(
    select(-1.0, 1.0, corner == 2u || corner == 4u || corner == 5u),
    select(-1.0, 1.0, corner == 1u || corner == 2u || corner == 4u),
  );
  let drawn = max(FLAKE, LEAST * length(fromEye) / frame.viewport.w);
  let thinned = FLAKE / drawn;
  var out: Out;
  let at = frame.eye.xyz + fromEye + (right * local.x + up * local.y) * drawn;
  out.position = frame.viewProjection * vec4f(at, 1.0);
  out.local = local;
  out.light = OPACITY * cos(1.5 * strewn(flake, 3.0)) * thinned * thinned;
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { discard; }
  let soft = 1.0 - smoothstep(0.2, 0.7, length(in.local));
  return vec4f(COLOUR * in.light * soft, 0.0);
}
