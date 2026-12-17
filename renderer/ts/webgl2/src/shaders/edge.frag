// The map beyond its edges' colour (webgpu's edge.wgsl).
#include "include/fragment.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/edge-at.glsl"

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

void main() {
  vec3 minimap = texture(mapTexture, mirroredOnMap(vWorld) / mapSize()).rgb;
  vec3 normal = edgeNormal(vWorld);
  float alpha = edgeAlpha(vWorld);
  if (classMode() || alpha <= 0.0) discard;
  float luma = dot(minimap, LUMA);
  vec3 dimmed = minimap - (luma - min(1.0, luma * float(SCENE_EDGE_BRIGHTNESS)));
  vec3 lit = clamp(dimmed * (dot(normal, frame.sun.xyz) * 0.5 + 1.0), vec3(0.0), vec3(1.0));
  vec3 p = vec3(vWorld.x, vHeight, vWorld.y);
  vec3 seen = hazed(lit, p);
  fragColour = vec4(mix(skyAt(normalize(p - frame.eye.xyz)), seen, alpha), 1.0);
}
