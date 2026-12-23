// A plate on the ground (scene's ground-plates.ts): a grid of SCENE_PLATE_CELLS cells a side that
// follows the ground. Needs frame.wgsl, heights.wgsl and terrain-at.wgsl before it.
const PLATE_LIFT = 1.0; // elmos above the ground

// Vertex `index` of the grid, from -1 to 1.
fn plateCorner(index: u32) -> vec2f {
  let corners = array(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1), vec2u(0, 1));
  let n = u32(SCENE_PLATE_CELLS);
  let cell = index / 6u;
  let at = vec2u(cell % n, cell / n) + corners[index % 6u];
  return vec2f(at) / f32(n) * 2.0 - 1.0;
}

// Where `corner` of the plate at `place` is drawn; sides: the direction of its x axis on the
// ground, its half sizes x and z.
fn plateAt(place: vec3f, sides: vec4f, corner: vec2f) -> vec4f {
  let offset = corner * sides.zw;
  let p = place.xz + sides.xy * offset.x + vec2f(-sides.y, sides.x) * offset.y;
  let height = max(terrainAt(p.x, p.y), min(place.y, 0.0));
  return frame.viewProjection * vec4f(p.x, height + PLATE_LIFT, p.y, 1.0);
}
