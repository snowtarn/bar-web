// Unit icons: a square on screen around the unit's middle, its half size in
// pixels, sampled from its cell of the icon atlas and tinted with its team
// colour (BAR's icons are white shapes), with the icon's alpha (the engine's
// alpha test at 0.05); drawn over everything, like the engine's icons as UI. A selected
// unit's icon is drawn nearly white, as its dot on the minimap; the marks over units
// (unit-marks.ts) and the orders' pictures (order-pictures.ts) have 2 for `selected` and keep
// their own colours.
#include "include/frame.wgsl"

@group(0) @binding(1) var<storage, read> icons: array<vec4f>; // x y z team, half size, alpha, cell, selected
@group(0) @binding(2) var<storage, read> teams: array<vec4f>;
@group(0) @binding(3) var atlas: texture_2d<f32>;
@group(0) @binding(4) var atlasSampler: sampler;

const ATLAS_CELLS = f32(SCENE_ATLAS_CELLS);
const CELL = f32(SCENE_CELL);
const SELECTED_WHITE = 0.8; // how far a selected unit's icon is tinted from its team colour to white

// Half a texel, as a share of the cell, of the coarsest mip level an icon `pixels` across reads:
// sampled no nearer to the cell's edge, the neighbour's picture stays out of it.
fn inset(pixels: f32) -> f32 {
  return 0.5 * exp2(ceil(log2(max(1.0, CELL / pixels)))) / CELL;
}

struct Out {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) colour: vec4f,
  @location(2) @interpolate(flat) team: u32,
  @location(3) @interpolate(flat) cell: vec3f, // its column and row, and how far inside it to sample
}

const CORNERS = array(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));

@vertex fn vs(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Out {
  let place = icons[instance * 2u];
  let look = icons[instance * 2u + 1u];
  let centre = frame.viewProjection * vec4f(place.xyz, 1.0);
  let corner = CORNERS[index];
  let offset = corner * look.x * 2.0 / frame.viewport.xy;
  let team = u32(place.w) % 256u;
  let cell = vec2f(f32(u32(look.z) % u32(ATLAS_CELLS)), f32(u32(look.z) / u32(ATLAS_CELLS)));
  var out: Out;
  out.position = vec4f(centre.xy + offset * centre.w, 0.0, centre.w);
  if (centre.w <= 0.0) { out.position = vec4f(0.0, 0.0, -1.0, 1.0); }
  out.uv = vec2f(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
  out.colour = vec4f(mix(teams[team].rgb, vec3f(1.0), min(1.0, SELECTED_WHITE * look.w)), look.y);
  out.team = team;
  out.cell = vec3f(cell, inset(look.x * 2.0));
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let uv = (in.cell.xy + clamp(in.uv, vec2f(in.cell.z), vec2f(1.0 - in.cell.z))) / ATLAS_CELLS;
  let texel = textureSampleGrad(atlas, atlasSampler, uv, dpdx(in.uv) / ATLAS_CELLS, dpdy(in.uv) / ATLAS_CELLS);
  if (texel.a <= 0.05) { discard; }
  if (frame.mode.x == 1u) {
    // an icon's pixel where it covers at least half of it (the atlas's mip levels
    // blend its edges with what is around it)
    if (texel.a < 0.5) { discard; }
    return classColour(CLASS_ICON, in.team);
  }
  return vec4f(texel.rgb * in.colour.rgb, texel.a * in.colour.a);
}
