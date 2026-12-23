// The view's line-of-sight grid from an R8UI texture (webgpu's include/view-grid.wgsl).
uniform usampler2D viewGrid;
const uint GRID_LOS = 1u;
const uint GRID_AIR_LOS = 2u;
const uint GRID_RADAR = 4u;
const uint GRID_SONAR = 8u;

// The cell's byte; off the map the nearest one's, as the engine has it (LosMap.h).
uint gridCell(int i, int j) {
  int w = int(frame.view.y);
  int h = int(frame.view.z);
  return texelFetch(viewGrid, ivec2(clamp(i, 0, w - 1), clamp(j, 0, h - 1)), 0).r;
}

bool inSight(vec3 p) {
  if (frame.view.x == 0.0) return true;
  ivec2 c = ivec2(floor(p.xz / frame.view.w));
  return (gridCell(c.x, c.y) & (GRID_LOS | GRID_AIR_LOS)) != 0u;
}
