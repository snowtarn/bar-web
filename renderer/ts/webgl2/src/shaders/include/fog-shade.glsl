// Fog of war from its field, an RGBA8 texture made by the fold (passes/fog.ts;
// webgpu's include/fog-shade.wgsl).
//
// The fog's field: per texel the fog shown when the newest grid came (r line
// of sight, g radar), then that grid filtered (b, a); bilinear between the
// four texels around a point, blended towards the newest by frame.fog.x.
uniform sampler2D fogField;
const float FOG_DARK = 0.45;
const float FOG_RADAR = 0.65;
const vec3 COVERAGE_SIGHT = vec3(0.25, 1.0, 0.35);
const vec3 COVERAGE_RADAR = vec3(0.3, 0.55, 1.0);
const int FOG_PER_CELL = int(SCENE_FOG_TEXELS_PER_CELL);

vec4 fogTexel(ivec2 i) {
  ivec2 size = ivec2(frame.view.yz) * FOG_PER_CELL;
  return texelFetch(fogField, clamp(i, ivec2(0), size - 1), 0);
}

// How far the point is in line of sight (x) and in radar cover (y), 0..1, blended as fogShade's.
vec2 fogLevels(vec2 world) {
  vec2 c = world / frame.view.w * float(FOG_PER_CELL) - 0.5;
  ivec2 i = ivec2(floor(c));
  vec2 f = c - floor(c);
  vec4 v = mix(mix(fogTexel(i), fogTexel(i + ivec2(1, 0)), f.x),
               mix(fogTexel(i + ivec2(0, 1)), fogTexel(i + ivec2(1, 1)), f.x), f.y);
  return vec2(mix(v.r, v.b, frame.fog.x), mix(v.g, v.a, frame.fog.x));
}

float fogShade(vec2 world) {
  if (frame.view.x == 0.0) return 1.0;
  vec2 levels = fogLevels(world);
  return mix(mix(FOG_DARK, FOG_RADAR, levels.y), 1.0, levels.x);
}

// The coverage view: the colour dimmed and tinted green where the team sees, blue where only its
// radar does.
vec3 coverageShade(vec3 colour, vec2 levels) {
  vec3 tint = mix(COVERAGE_RADAR, COVERAGE_SIGHT, levels.x);
  vec3 lit = colour * 0.55 + tint * 0.45;
  return mix(colour * FOG_DARK, lit, max(levels.x, levels.y));
}

// A ground colour as the view shows it: in the fog, or in the coverage view.
vec3 fogged(vec3 colour, vec2 world) {
  if (frame.view.x == 0.0) return colour;
  if (frame.fog.y == 0.0) return colour * fogShade(world);
  return coverageShade(colour, fogLevels(world));
}
