// The map beyond its edges' colour (webgpu's edge.wgsl).
#include "include/fragment.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/edge-at.glsl"
#include "include/water-body.glsl"

uniform sampler2D mapTexture;
uniform sampler2D groundNormals;
in vec2 vWorld;
in float vHeight;

// webgpu's edge.wgsl edgeNormal.
vec3 edgeNormal(vec2 world) {
  vec2 size = vec2(textureSize(groundNormals, 0));
  vec2 s = mirroredOnMap(world);
  vec2 xz = texture(groundNormals, (s / frame.terrainScale.x + 0.5) / size).xy;
  vec2 flip = mix(vec2(1.0), vec2(-1.0), greaterThan(outsideMap(world), vec2(0.0)));
  vec2 n = xz * flip;
  return vec3(n.x, sqrt(max(1.0 - dot(n, n), 0.0)), n.y);
}

const float BEYOND_FADE = 1500.0;
const float BEYOND_BORDER = 40.0;
const float BEYOND_DARK = 0.55;
const float BEYOND_AIR = 0.34;

// webgpu's edge.wgsl underSea.
vec3 underSea(vec3 ground, float depth, float light) {
  if (!look(LOOK_WATER) || frame.water.w < 0.5 || depth <= 0.0) return ground;
  return waterBody(ground, depth, light);
}

// webgpu's edge.wgsl beyond: the land beyond the map, calm, lost with the distance in the colour `around` it.
vec3 beyond(vec3 minimap, vec3 soft, vec3 normal, vec3 around) {
  float off = length(outsideMap(vWorld));
  float far = 1.0 - exp(-off / BEYOND_FADE);
  vec3 ground = mix(minimap, soft, smoothstep(0.0, 0.5, far));
  vec3 grey = mix(vec3(dot(ground, LUMA)), ground, 0.75 - 0.35 * far);
  float light = clamp(dot(normal, frame.sun.xyz), 0.0, 1.0);
  vec3 lit = grey * (0.35 + 0.65 * light);
  float border = mix(1.0, BEYOND_DARK, smoothstep(0.0, BEYOND_BORDER, off));
  vec3 end = mix(airColour() * BEYOND_AIR, around, frame.outside.w);
  return hazed(mix(underSea(lit * border, -vHeight, light), end, far), vec3(vWorld.x, vHeight, vWorld.y));
}

void main() {
  vec2 uv = mirroredOnMap(vWorld) / mapSize();
  vec3 minimap = texture(mapTexture, uv).rgb;
  vec3 soft = texture(mapTexture, uv, 4.0).rgb;
  vec3 normal = edgeNormal(vWorld);
  float alpha = edgeAlpha(vWorld);
  if (classMode() || alpha <= 0.0) discard;
  vec3 p = vec3(vWorld.x, vHeight, vWorld.y);
  vec3 around = skyAt(normalize(p - frame.eye.xyz));
  if (look(LOOK_BEYOND)) {
    fragColour = vec4(mix(around, beyond(minimap, soft, normal, around), alpha), 1.0);
    return;
  }
  float luma = dot(minimap, LUMA);
  vec3 dimmed = minimap - (luma - min(1.0, luma * float(SCENE_EDGE_BRIGHTNESS)));
  vec3 lit = clamp(dimmed * (dot(normal, frame.sun.xyz) * 0.5 + 1.0), vec3(0.0), vec3(1.0));
  fragColour = vec4(mix(around, hazed(groundTone(lit), p), alpha), 1.0);
}
