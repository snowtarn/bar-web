// The light of shots, beams and explosions on a surface, from the light map (light.wgsl): all
// lights over a place as one, with their mean direction and radius. The shader that includes this has
// lightColours, lightPlaces and lightSampler.
const LIGHT_STRENGTH = 1.8;     // BAR's deferred_lights_gl4.frag.glsl
// How much the surface's own colour counts (BAR: 0.05), and what no light adds more than; for shots
// and for large blasts, whose own flash is white already: units and ground near them stay readable.
const LIGHT_TINT = vec2f(0.3, 0.8);
const LIGHT_MOST = vec2f(0.8, 0.3);
const LIGHT_LARGE = vec2f(200.0, 600.0); // radii from a shot's light to a large blast's
const LIGHT_RIM = 0.9;          // from here to its edge the light map fades out

fn lightsAt(p: vec3f, normal: vec3f, albedo: vec3f) -> vec3f {
  if (frame.lights.z == 0.0) { return vec3f(0.0); }
  let across = (p.xz - frame.lights.xy) * frame.lights.zw;
  let rim = max(abs(across.x), abs(across.y));
  if (rim >= 1.0) { return vec3f(0.0); }
  let uv = across * 0.5 + 0.5;
  let place = textureSampleLevel(lightPlaces, lightSampler, uv, 0.0);
  if (place.w < 1e-4) { return vec3f(0.0); }
  let colour = textureSampleLevel(lightColours, lightSampler, uv, 0.0);
  let mean = place.xyz / place.w;
  let radius = max(colour.a / place.w, 1.0);
  let towards = vec3f(mean.x, mean.y - p.y, mean.z);
  let away = max(length(towards), 1.0);
  // the map has the falloff over the ground; the rest is for the height
  let height = min(lightFalloff(away / radius) / max(lightFalloff(length(mean.xz) / radius), 1e-3), 1.0);
  let facing = clamp(dot(normal, towards) / away, 0.0, 1.0);
  let large = smoothstep(LIGHT_LARGE.x, LIGHT_LARGE.y, radius);
  let tint = mix(vec3f(1.0), 2.0 * max(albedo, vec3f(0.2)), mix(LIGHT_TINT.x, LIGHT_TINT.y, large));
  let light = colour.rgb * tint * (LIGHT_STRENGTH * facing * height * (1.0 - smoothstep(LIGHT_RIM, 1.0, rim)));
  if (look(LOOK_GLOW)) { // more of the light, but many small ones add up to no more than a few
    let more = light * mix(1.8, 1.5, large);
    return more / (1.0 + max(more.r, max(more.g, more.b)) / mix(0.9, 0.6, large));
  }
  let excess = max(light.r, max(light.g, light.b)) / mix(LIGHT_MOST.x, LIGHT_MOST.y, large);
  return light / sqrt(1.0 + excess * excess);
}
