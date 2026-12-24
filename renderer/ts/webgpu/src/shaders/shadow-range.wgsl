// What the shadow map holds around each of its places, coarse: the least and the greatest depth. Where
// a point lies before the least it is fully lit, behind the greatest fully in shadow, and its soft
// edge need not be looked for (include/sunlight.wgsl). Made in two passes: of each tile of the map
// alone, then of the tile and those around it.
@group(0) @binding(0) var shadowMap: texture_depth_2d;
@group(0) @binding(1) var nearest: sampler;
@group(0) @binding(2) var tiles: texture_2d<f32>;

const TILE = i32(SCENE_SHADOW_TILE);
const AROUND = i32(SCENE_SHADOW_TILES_AROUND);

// One triangle over the whole target.
@vertex fn vs(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  return vec4f(f32(index & 1u) * 4.0 - 1.0, f32(index >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

@fragment fn fsTile(@builtin(position) at: vec4f) -> @location(0) vec2f {
  let size = vec2f(textureDimensions(shadowMap));
  let first = floor(at.xy) * f32(TILE) + 1.0; // between four texels
  var range = vec2f(1.0, 0.0);
  for (var y = 0; y < TILE; y += 2) {
    for (var x = 0; x < TILE; x += 2) {
      let four = textureGather(shadowMap, nearest, (first + vec2f(f32(x), f32(y))) / size);
      let low = min(four.xy, four.zw);
      let high = max(four.xy, four.zw);
      range = vec2f(min(range.x, min(low.x, low.y)), max(range.y, max(high.x, high.y)));
    }
  }
  return range;
}

@fragment fn fsAround(@builtin(position) at: vec4f) -> @location(0) vec2f {
  let last = vec2i(textureDimensions(tiles)) - 1;
  var range = vec2f(1.0, 0.0);
  for (var y = -AROUND; y <= AROUND; y++) {
    for (var x = -AROUND; x <= AROUND; x++) {
      let tile = textureLoad(tiles, clamp(vec2i(at.xy) + vec2i(x, y), vec2i(0), last), 0).xy;
      range = vec2f(min(range.x, tile.x), max(range.y, tile.y));
    }
  }
  return range;
}
