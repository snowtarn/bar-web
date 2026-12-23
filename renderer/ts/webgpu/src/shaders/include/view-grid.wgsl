// The view's line-of-sight grid (passes/view.ts): a byte per cell, four to a u32.
const GRID_LOS = 1u;
const GRID_AIR_LOS = 2u;
const GRID_RADAR = 4u;
const GRID_SONAR = 8u;

// The cell's byte; off the map the nearest one's, as the engine has it (LosMap.h).
fn gridCell(i: i32, j: i32) -> u32 {
  let w = i32(frame.view.y);
  let h = i32(frame.view.z);
  let n = u32(clamp(j, 0, h - 1) * w + clamp(i, 0, w - 1));
  return (viewGrid[n / 4u] >> ((n % 4u) * 8u)) & 0xffu;
}

// Whether a point is in the view's line of sight (or air line of sight); always without a view.
fn inSight(p: vec3f) -> bool {
  if (frame.view.x == 0.0) { return true; }
  let c = vec2i(floor(p.xz / frame.view.w));
  return (gridCell(c.x, c.y) & (GRID_LOS | GRID_AIR_LOS)) != 0u;
}
