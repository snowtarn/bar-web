// The jet flames of aircraft (scene's jets.ts), as BAR's Airjets GL4 widget draws them
// (gfx_airjets_gl4.lua): a strip from the engine along the flame, turned about it towards the
// camera, in the unit's colour with a white heart, added to what is behind. The widget's textures,
// the flame's outline (jet2.bmp) and the noise that makes it flicker, are formulas here.
#include "include/frame.wgsl"
#include "include/noise.wgsl"

// jets.ts JET_FLOATS
struct Jet {
  start: vec3f,
  halfWidth: f32,
  direction: vec3f,
  length: f32,
  colour: vec3f,
  unused: f32,
}
@group(0) @binding(1) var<storage, read> jets: array<Jet>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) place: vec2f, // across, -1..1, and along from the engine, 0..1
  @location(1) @interpolate(flat) colour: vec3f,
  @location(2) @interpolate(flat) flow: f32, // how far the noise has moved out
}

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let jet = jets[instance];
  let across = select(-1.0, 1.0, index == 2u || index == 4u || index == 5u);
  let along = select(0.0, 1.0, index == 1u || index == 2u || index == 4u);
  let forward = normalize(jet.direction);
  let side = cross(forward, frame.eye.xyz - jet.start);
  let right = select(vec3f(1.0, 0.0, 0.0), normalize(side), dot(side, side) > 1e-6);
  let at = jet.start + forward * along * jet.length + right * across * jet.halfWidth;
  var out: Out;
  out.position = frame.viewProjection * vec4f(at, 1.0);
  out.place = vec2f(across, along);
  out.colour = jet.colour;
  out.flow = (frame.waterFresnel.z % 512.0) * 0.1; // small, so that the noise stays exact
  return out;
}

// How bright the widget's picture of a flame is.
fn flame(across: f32, along: f32) -> f32 {
  let flare = max(1.0 - along * 5.0, 0.0);
  let width = 0.68 * (1.0 - 0.8 * smoothstep(0.4, 1.0, along)) + 0.3 * flare * flare;
  let body = 1.0 - smoothstep(0.4 * width, width, abs(across));
  return 0.92 * pow(1.0 - along, 1.3) * body;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let across = in.place.x;
  let along = in.place.y;
  let at = vec2f(across * 0.5, in.flow - along);
  let sway = 0.4 * (noise(at * 5.0) - 0.5);
  let flicker = 0.04 + 0.07 * noise(at * 25.0);
  let light = flame(across + sway, along * (1.0 - flicker));
  if (frame.mode.x == 1u) {
    if (light < 0.5) { discard; }
    return vec4f(f32(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
  }
  return vec4f(light * in.colour + pow(light, 5.0), 0.0);
}
