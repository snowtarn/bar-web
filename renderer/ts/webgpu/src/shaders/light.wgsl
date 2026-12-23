// The light map: every light (scene's lights.ts) added up, seen from straight above. Each is a
// quad around a line (a point: one of no length). Into the first target goes its colour, by the
// distance over the ground, into the second where it is from there; both weighted by how bright it is,
// so that a reader gets the mean of the lights over a place (include/lights-at.wgsl).
#include "include/frame.wgsl"
#include "include/light-falloff.wgsl"

// lights.ts LIGHT_FLOATS
struct Light {
  start: vec3f,
  radius: f32,
  end: vec3f,
  startStrength: f32,
  colour: vec3f,
  endStrength: f32,
}
@group(0) @binding(1) var<storage, read> lights: array<Light>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) ground: vec2f,
  @location(1) @interpolate(flat) light: u32,
}

// The looks tried out reach further.
fn reachOf(light: Light) -> f32 { return light.radius * select(1.0, 1.6, look(LOOK_GLOW)); }

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let light = lights[instance];
  let line = light.end.xz - light.start.xz;
  let reach = length(line);
  let along = select(vec2f(1.0, 0.0), line / max(reach, 1e-3), reach > 1e-3);
  let side = vec2f(-along.y, along.x);
  let corner = array(vec2f(0, -1), vec2f(1, -1), vec2f(0, 1), vec2f(0, 1), vec2f(1, -1), vec2f(1, 1))[index];
  let ground = mix(light.start.xz - along * reachOf(light), light.end.xz + along * reachOf(light), corner.x) + side * corner.y * reachOf(light);
  let across = (ground - frame.lights.xy) * frame.lights.zw;
  return Out(vec4f(across.x, -across.y, 0.0, 1.0), ground, instance);
}

struct Sums {
  @location(0) colour: vec4f, // rgb, and the radius times the weight
  @location(1) place: vec4f,  // from here to the light over the ground, its height; each times the weight; the weight
}

@fragment fn fs(in: Out) -> Sums {
  let light = lights[in.light];
  let line = light.end - light.start;
  let t = clamp(dot(in.ground - light.start.xz, line.xz) / max(dot(line.xz, line.xz), 1e-3), 0.0, 1.0);
  let nearest = light.start + line * t;
  let towards = nearest.xz - in.ground;
  let strength = mix(light.startStrength, light.endStrength, t) * lightFalloff(length(towards) / reachOf(light));
  let colour = light.colour * strength;
  let weight = dot(colour, LUMA);
  return Sums(vec4f(colour, reachOf(light) * weight), vec4f(towards.x, nearest.y, towards.y, 1.0) * weight);
}
