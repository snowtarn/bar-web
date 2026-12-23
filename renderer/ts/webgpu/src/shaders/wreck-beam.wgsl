// The columns of light on commanders' wrecks (scene's wreck-beams.ts), with the sizes and the light
// of BAR's widget (gfx_highlight_commander_wrecks.lua). The widget draws a cylinder's near and far
// side; here a strip that faces the camera has the light of both.
#include "include/frame.wgsl"

struct Column {
  place: vec4f,
  colour: vec4f,
}
@group(0) @binding(1) var<storage, read> columns: array<Column>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f, // across -1..1, up 0..1
  @location(1) @interpolate(flat) colour: vec4f,
}

const RADIUS = 5.0;
const HEIGHT = 500.0;
const SUNK = 50.0;   // of it, under the ground
const FAR = 4500.0;  // from here it is wider and brighter
const OPACITY = 0.5;

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let c = columns[instance];
  let side = select(-1.0, 1.0, index == 2u || index == 4u || index == 5u);
  let up = select(0.0, 1.0, index == 1u || index == 2u || index == 4u);
  let foot = c.place.xyz - vec3f(0.0, SUNK, 0.0);
  let eye = frame.eye.xyz - foot;
  let away = length(eye) / FAR;
  let right = normalize(vec3f(eye.z, 0.0, -eye.x) + vec3f(1e-3, 0.0, 0.0));
  let world = foot + vec3f(0.0, up * HEIGHT, 0.0) + right * side * RADIUS * clamp(away, 1.0, 2.5);
  var out: Out;
  out.position = frame.viewProjection * vec4f(world, 1.0);
  out.local = vec2f(side, up);
  out.colour = vec4f(c.colour.rgb, OPACITY * clamp(away, 0.25, 1.1));
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { discard; }
  let one = in.colour.a * (1.0 - sqrt(clamp(in.local.y, 0.0, 1.0)));
  let both = 1.0 - (1.0 - one) * (1.0 - one);
  let a = both * (1.0 - smoothstep(0.7, 1.0, abs(in.local.x)));
  return vec4f(in.colour.rgb * a, a);
}
