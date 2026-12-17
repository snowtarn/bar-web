// The ground's height at (x, z); the water's surface where the ground is below it.
#include "terrain-at.glsl"

float groundAt(float x, float z) {
  float h = terrainAt(x, z);
  return frame.water.w > 0.5 ? max(h, 0.0) : h;
}
