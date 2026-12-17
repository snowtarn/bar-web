// Unit icons: a square on screen around the unit's middle, its half size in
// pixels, sampled from its cell of the icon atlas and tinted with its team
// colour (BAR's icons are white shapes), with the icon's alpha (the engine's
// alpha test at 0.05); drawn over everything, like the engine's icons as UI. A selected
// unit's icon is drawn nearly white, as its dot on the minimap.
#include "include/frame.wgsl"

@group(0) @binding(1) var<storage, read> icons: array<vec4f>; // x y z team, half size, alpha, cell, selected
@group(0) @binding(2) var<storage, read> teams: array<vec4f>;
@group(0) @binding(3) var atlas: texture_2d<f32>;
@group(0) @binding(4) var atlasSampler: sampler;

const ATLAS_CELLS = f32(SCENE_ATLAS_CELLS);
const SELECTED_WHITE = 0.8; // how far a selected unit's icon is tinted from its team colour to white

struct Out {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) colour: vec4f,
  @location(2) @interpolate(flat) team: u32,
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
  out.uv = (cell + vec2f(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5)) / ATLAS_CELLS;
  out.colour = vec4f(mix(teams[team].rgb, vec3f(1.0), select(0.0, SELECTED_WHITE, look.w > 0.5)), look.y);
  out.team = team;
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  let texel = textureSample(atlas, atlasSampler, in.uv);
  if (texel.a <= 0.05) { discard; }
  if (frame.mode.x == 1u) {
    // an icon's pixel where it covers at least half of it (the atlas's mip levels
    // blend its edges with what is around it)
    if (texel.a < 0.5) { discard; }
    return classColour(CLASS_ICON, in.team);
  }
  return vec4f(texel.rgb * in.colour.rgb, texel.a * in.colour.a);
}
