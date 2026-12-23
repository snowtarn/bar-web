// The water's colour (webgpu's water.wgsl).
#include "include/fragment.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/edge-at.glsl"
#include "include/water-over.glsl"
#include "include/ocean.glsl"

in vec2 vWorld;
uniform sampler2D refraction; // the picture before the water (passes/refraction.ts)

// What is below the water, seen displaced by its waves (webgpu's water.wgsl; here the window's y is up).
vec3 refracted(vec3 n, float depth) {
  vec3 v = normalize(frame.eye.xyz - vec3(vWorld.x, 0.0, vWorld.y));
  vec2 size = vec2(textureSize(refraction, 0));
  float pixels = 60.0 * size.y / 1080.0 * (1.0 - pow(gl_FragCoord.z, 80.0)) * shallowScale(depth, v);
  return textureLod(refraction, (gl_FragCoord.xy + vec2(n.x, -n.z) * pixels) / size, 0.0).rgb;
}

void main() {
  bool onMap = all(equal(outsideMap(vWorld), vec2(0.0)));
  // on the map its own ground; beyond it the bent ground of the extension, under which the ocean goes on
  float depth = onMap ? -terrainAt(vWorld.x, vWorld.y) : -extendedHeight(vWorld);
  float cover = shoreCover(depth, fwidth(depth));
  float footprint = max(length(dFdx(vWorld)), length(dFdy(vWorld))); // elmos per pixel
  vec3 disc = ocean();
  if (cover <= 0.0 || distance(vWorld, disc.xy) > disc.z) discard;
  if (classMode()) {
    if (!onMap) discard; // the class checks count the map's water alone
    fragColour = classColour(CLASS_WATER, 0u);
    return;
  }
  vec3 n = waveNormal(vWorld, footprint);
  vec4 water = waterWith(vWorld, n, depth, cover);
  if (effect(FX_WATER_REFRACTION)) water = vec4(water.rgb + refracted(n, depth) * (cover - water.a), cover);
  fragColour = water;
}
