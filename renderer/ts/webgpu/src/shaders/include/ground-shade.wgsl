// The shadow the ground throws, from how high the shade of the hills reaches over the map
// (scene's ground-shade.ts). The shader that includes this has groundShade and lightSampler.
const SHADE_EDGE = 6.0; // elmos below the shade's top over which the sunlight goes

fn sunOverHills(world: vec3f) -> f32 {
  let size = vec2f(textureDimensions(groundShade)); // a point on each of the map's edges
  let uv = (world.xz / mapSize() * (size - 1.0) + 0.5) / size;
  let edge = select(SHADE_EDGE, 4.0 * SHADE_EDGE, look(LOOK_SHADOWS));
  return 1.0 - smoothstep(0.0, edge, textureSampleLevel(groundShade, lightSampler, uv, 0.0).r - world.y);
}
