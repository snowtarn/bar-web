// The ground's height at (x, z); the water's surface where the ground is below it.
#include "terrain-at.wgsl"

fn groundAt(x: f32, z: f32) -> f32 {
  let h = terrainAt(x, z);
  return select(h, max(h, 0.0), frame.water.w > 0.5); // on the water's surface
}
