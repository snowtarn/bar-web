// The ground's relief, patches and cliffs (webgpu's include/ground-look.wgsl). Needs mapTexture, tiles,
// splatNormals and the Ground block before it.
#include "soft-noise.glsl"

const uint LOOK_RELIEF = 2u;
const uint LOOK_VARIETY = 4u;
const uint LOOK_CLIFFS = 8u;
const vec2 CLIFF = vec2(0.5, 0.8);

// The tile colour `lod` levels down.
vec3 tileLevel(vec2 world, float lod) {
  vec2 p = world / ground.pages.z;
  vec2 page = clamp(floor(p), vec2(0.0), ground.pages.xy - 1.0);
  return textureLod(tiles, vec3(p - page, page.y * ground.pages.x + page.x), lod).rgb;
}

vec3 mapLevel(vec2 world, float lod) {
  return textureLod(mapTexture, world / mapSize(), lod).rgb;
}

// webgpu's ground-look.wgsl slopeOf.
vec2 slopeOf(vec4 h) {
  return (h.xz - h.yw) / (0.25 * dot(h, vec4(1.0)) + 0.04);
}

vec2 tileSlope(vec2 world, float reach, float lod) {
  vec2 x = vec2(reach, 0.0);
  return slopeOf(vec4(dot(tileLevel(world + x, lod), LUMA), dot(tileLevel(world - x, lod), LUMA),
                      dot(tileLevel(world + x.yx, lod), LUMA), dot(tileLevel(world - x.yx, lod), LUMA)));
}

vec2 mapSlope(vec2 world, float reach, float lod) {
  vec2 x = vec2(reach, 0.0);
  return slopeOf(vec4(dot(mapLevel(world + x, lod), LUMA), dot(mapLevel(world - x, lod), LUMA),
                      dot(mapLevel(world + x.yx, lod), LUMA), dot(mapLevel(world - x.yx, lod), LUMA)));
}

// webgpu's ground-look.wgsl relief.
vec3 relief(vec3 normal, vec2 world, float footprint) {
  vec2 shown = 1.0 - smoothstep(vec2(1.5, 5.0), vec2(4.0, 12.0), vec2(footprint));
  vec2 slope = 0.9 * shown.x * tileSlope(world, 5.0, 2.0) + 1.35 * shown.y * tileSlope(world, 16.0, 3.0) + 0.6 * mapSlope(world, 48.0, 1.5);
  vec2 bounded = 0.75 * slope / (1.0 + length(slope));
  return normalize(normal - vec3(bounded.x, 0.0, bounded.y));
}

// webgpu's ground-look.wgsl variety.
vec3 variety(vec2 world) {
  float near = dot(mapLevel(world, 1.0), LUMA);
  float around = dot(mapLevel(world, 5.0), LUMA);
  float own = pow(clamp((near + 0.04) / (around + 0.04), 0.6, 1.25), 0.6);
  vec2 turned = vec2(world.x * 0.8 - world.y * 0.6, world.x * 0.6 + world.y * 0.8);
  float large = softNoise(turned / 900.0) * 0.6 + softNoise(turned / 370.0) * 0.4;
  float small = softNoise(world / 140.0) * 0.6 + softNoise(turned / 55.0) * 0.4;
  float warm = softNoise(world / 620.0 + 40.0);
  vec3 gain = own * (1.0 + 0.16 * large + 0.12 * small) * (1.0 + 0.05 * warm * vec3(1.0, 0.1, -1.0));
  float room = 1.0 - smoothstep(0.3, 0.55, around);
  return min(gain, mix(vec3(1.0), gain, room));
}

// A place on the ground with its screen derivatives, for samples that are taken only on cliffs.
struct Place {
  vec3 at;
  vec3 dx;
  vec3 dy;
};

float cliffAt(vec3 surface) {
  if (!look(LOOK_CLIFFS) || ground.flags.y == 0u) return 0.0;
  return 1.0 - smoothstep(CLIFF.x, CLIFF.y, surface.y);
}

vec2 sideShares(vec3 surface) {
  vec2 w = pow(abs(surface.xz), vec2(4.0));
  return w / max(w.x + w.y, 1e-6);
}

// webgpu's ground-look.wgsl sideSplat.
const float SLABS = 0.27;
vec4 sideSplat(vec2 uv, vec2 dx, vec2 dy, vec4 cofac) {
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    if (cofac[i] <= 0.02) continue;
    float k = ground.splatScales[i];
    float l = k * SLABS;
    vec4 small = textureGrad(splatNormals, vec3(uv * k, i), dx * k, dy * k) * 2.0 - 1.0;
    vec4 large = textureGrad(splatNormals, vec3(uv * l, i), dx * l, dy * l) * 2.0 - 1.0;
    sum += cofac[i] * (0.35 * small + 0.65 * large) * vec4(2.4, 2.4, 1.0, 1.0);
  }
  return sum;
}

// A cliff's detail: the normal (xyz) and the brightness (w).
vec4 cliffDetail(Place p, vec3 surface, vec4 cofac) {
  vec2 share = sideShares(surface);
  vec3 bend = vec3(0.0);
  float bright = 0.0;
  if (share.x > 0.03) {
    vec4 s = sideSplat(p.at.zy, p.dx.zy, p.dy.zy, cofac);
    bend += share.x * vec3(0.0, s.y, s.x) / max(s.z, 0.2);
    bright += share.x * s.w;
  }
  if (share.y > 0.03) {
    vec4 s = sideSplat(p.at.xy, p.dx.xy, p.dy.xy, cofac);
    bend += share.y * vec3(s.x, s.y, 0.0) / max(s.z, 0.2);
    bright += share.y * s.w;
  }
  return vec4(normalize(surface + bend * min(1.0, dot(cofac, vec4(1.0)))), clamp(bright, -1.0, 1.0));
}

float cliffSky(vec3 normal, vec3 surface, float cliff) {
  return mix(1.0, clamp((0.45 + normal.y) / (0.45 + surface.y), 0.45, 1.7), cliff);
}
