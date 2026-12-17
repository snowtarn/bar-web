// A new line-of-sight grid folded into the fog's field (a compute pass, a
// texel per invocation, FOG_TEXELS_PER_CELL texels per cell): its first two
// bytes are what the fog showed when the grid came in (the previous field's
// shown blended towards its newest by fold.carried), its last two the new
// grid's line of sight and radar cover filtered by a cubic B-spline over the
// 4 x 4 cells around the texel (smooth, so that neither the bilinear reading
// of the field nor a diagonal edge steps).
struct Fold {
  carried: f32, // how far the shown fog was from its shown towards its newest grid
  width: f32,   // texels of the field
  height: f32,
  unused: f32,
}
@group(0) @binding(0) var<uniform> fold: Fold;
@group(0) @binding(1) var grid: texture_2d<u32>;
@group(0) @binding(2) var<storage, read> shown: array<u32>;
@group(0) @binding(3) var<storage, read_write> next: array<u32>;

const PER_CELL = f32(SCENE_FOG_TEXELS_PER_CELL);
const GRID_LOS = 1u;
const GRID_RADAR_OR_SONAR = 12u;

// A cell's line of sight and radar cover, 0 or 1; cells beyond the edge are the edge's.
fn cell(c: vec2i) -> vec2f {
  let size = vec2i(textureDimensions(grid));
  let bits = textureLoad(grid, clamp(c, vec2i(0), size - 1), 0).r;
  return vec2f(select(0.0, 1.0, (bits & GRID_LOS) != 0u), select(0.0, 1.0, (bits & GRID_RADAR_OR_SONAR) != 0u));
}

// The uniform cubic B-spline's weights of the four cells around a point f of the way past the second.
fn bspline(f: f32) -> vec4f {
  let g = 1.0 - f;
  return vec4f(g * g * g, 3.0 * f * f * f - 6.0 * f * f + 4.0, -3.0 * f * f * f + 3.0 * f * f + 3.0 * f + 1.0, f * f * f) / 6.0;
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let width = u32(fold.width);
  if (id.x >= width || id.y >= u32(fold.height)) { return; }
  let n = id.y * width + id.x;
  let before = unpack4x8unorm(shown[n]);
  let s = (vec2f(id.xy) + 0.5) / PER_CELL - 0.5; // in cells, from the first cell's middle
  let first = vec2i(floor(s)) - 1;
  let wx = bspline(fract(s.x));
  let wy = bspline(fract(s.y));
  var sum = vec2f(0.0);
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      sum += wx[i] * wy[j] * cell(first + vec2i(i, j));
    }
  }
  next[n] = pack4x8unorm(vec4f(mix(before.rg, before.ba, fold.carried), sum));
}
