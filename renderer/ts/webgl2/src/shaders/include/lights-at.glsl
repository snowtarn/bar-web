// The light of shots, beams and explosions on a surface, from the light map (webgpu's include/lights-at.wgsl).
#include "light-falloff.glsl"

uniform sampler2DArray lightMap; // light.frag: the colours, the places

const float LIGHT_STRENGTH = 1.8;
const vec2 LIGHT_TINT = vec2(0.3, 0.8);
const vec2 LIGHT_MOST = vec2(0.8, 0.3);
const vec2 LIGHT_LARGE = vec2(200.0, 600.0);
const float LIGHT_RIM = 0.9;

vec3 lightsAt(vec3 p, vec3 normal, vec3 albedo) {
  if (frame.lights.z == 0.0) return vec3(0.0);
  vec2 across = (p.xz - frame.lights.xy) * frame.lights.zw;
  float rim = max(abs(across.x), abs(across.y));
  if (rim >= 1.0) return vec3(0.0);
  vec2 uv = across * 0.5 + 0.5;
  vec4 place = textureLod(lightMap, vec3(uv, 1.0), 0.0);
  if (place.w < 1e-4) return vec3(0.0);
  vec4 colour = textureLod(lightMap, vec3(uv, 0.0), 0.0);
  vec3 mean = place.xyz / place.w;
  float radius = max(colour.a / place.w, 1.0);
  vec3 towards = vec3(mean.x, mean.y - p.y, mean.z);
  float away = max(length(towards), 1.0);
  float height = min(lightFalloff(away / radius) / max(lightFalloff(length(mean.xz) / radius), 1e-3), 1.0);
  float facing = clamp(dot(normal, towards) / away, 0.0, 1.0);
  float large = smoothstep(LIGHT_LARGE.x, LIGHT_LARGE.y, radius);
  vec3 tint = mix(vec3(1.0), 2.0 * max(albedo, vec3(0.2)), mix(LIGHT_TINT.x, LIGHT_TINT.y, large));
  vec3 light = colour.rgb * tint * (LIGHT_STRENGTH * facing * height * (1.0 - smoothstep(LIGHT_RIM, 1.0, rim)));
  if (look(LOOK_GLOW)) { // more of the light, but many small ones add up to no more than a few
    vec3 more = light * mix(1.8, 1.5, large);
    return more / (1.0 + max(more.r, max(more.g, more.b)) / mix(0.9, 0.6, large));
  }
  float excess = max(light.r, max(light.g, light.b)) / mix(LIGHT_MOST.x, LIGHT_MOST.y, large);
  return light / sqrt(1.0 + excess * excess);
}
