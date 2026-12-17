// The water's colour (webgpu's water.wgsl).
#include "include/fragment.glsl"
#include "include/heights.glsl"
#include "include/terrain-at.glsl"
#include "include/edge-at.glsl"
#include "include/water-over.glsl"
#include "include/ocean.glsl"

in vec2 vWorld;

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
  fragColour = waterAt(vWorld, depth, cover, footprint);
}
