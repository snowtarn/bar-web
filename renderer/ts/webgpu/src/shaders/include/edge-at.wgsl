// The map beyond its edges (scene's map-edge.ts): the map mirrored across each
// edge and corner, its heights bent down and faded out away from the map. Needs
// terrain-at.wgsl.

// The map point that world point (x, z) mirrors (itself on the map).
fn mirroredOnMap(world: vec2f) -> vec2f {
  let size = mapSize();
  return size - abs(size - abs(world));
}

// How far out of the map (x, z) lies along each axis (0 on it).
fn outsideMap(world: vec2f) -> vec2f {
  return max(max(-world, world - mapSize()), vec2f(0.0));
}

// The ground's height at (x, z): the map's, mirrored and bent down beyond its edges.
fn extendedHeight(world: vec2f) -> f32 {
  let s = mirroredOnMap(world);
  let bend = outsideMap(world) / f32(SCENE_EDGE_BEND);
  return terrainAt(s.x, s.y) - dot(bend, bend);
}

// How much of the ground at (x, z) shows: 1 on the map and near it, 0 at EDGE_BAND map sizes out.
fn edgeAlpha(world: vec2f) -> f32 {
  let r = outsideMap(world) / mapSize();
  return clamp(1.0 + 6.0 * (0.18 - dot(r, r)), 0.0, 1.0);
}
