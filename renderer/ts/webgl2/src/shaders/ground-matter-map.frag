// Where each matter of the ground lies (webgpu's ground-matter-map.wgsl), into the two layers of a texture:
// sand, gravel, grass and rock; snow, how far the place is moved along x and z, and how much of it all shows.
#include "include/shared.glsl"
#include "include/ground-block.glsl"
#include "include/soft-noise.glsl"
#include "include/matters.glsl"

uniform sampler2D mapTexture;
uniform sampler2D distribution;
uniform sampler2DArray splatNormals;
uniform sampler2D groundNormals;
in vec2 vUv;
layout(location = 0) out vec4 first;
layout(location = 1) out vec4 second;

float steepness(vec2 uv) {
  vec2 xz = textureLod(groundNormals, uv, 0.0).xy;
  return length(xz) / max(sqrt(max(1.0 - dot(xz, xz), 0.0)), 0.05);
}

// webgpu's ground-matter-map.wgsl besideOwn: less where the map's own detail normals are rough.
const vec2 OWN = vec2(0.03, 0.11);
const float LEFT = 0.5;
const float LAST_LEVEL = 99.0; // clamped to the smallest there is
float besideOwn(vec2 uv) {
  if (ground.flags.y == 0u) return 1.0;
  vec2 place = ground.flips.x == 1u ? vec2(uv.x, 1.0 - uv.y) : uv;
  vec4 cofac = textureLod(distribution, place, 0.0) * ground.splatMults;
  float rough = 0.0;
  for (int i = 0; i < 4; i++) {
    vec3 mean = textureLod(splatNormals, vec3(0.0, 0.0, i), LAST_LEVEL).xyz * 2.0 - 1.0;
    rough += cofac[i] * max(1.0 - length(mean), 0.0);
  }
  return mix(1.0, LEFT, smoothstep(OWN.x, OWN.y, rough));
}

// webgpu's ground-matter-map.wgsl matterShares: how much of each matter lies at a place, 1 together.
float[6] matterShares(vec2 uv, vec2 world, float slope) {
  vec3 c = textureLod(mapTexture, uv, 1.0).rgb;
  float top = max(max(c.r, max(c.g, c.b)), 0.02);
  float saturation = (top - min(c.r, min(c.g, c.b))) / top;
  float bright = dot(c, LUMA);
  float steep = smoothstep(0.3, 0.65, slope);
  float green = smoothstep(-0.1, 0.03, (c.g - c.r) / top) * smoothstep(0.02, 0.15, (c.g - c.b) / top) * smoothstep(0.25, 0.42, saturation);
  float pale = smoothstep(0.45, 0.62, bright) * (1.0 - smoothstep(0.12, 0.25, saturation)) * smoothstep(-0.1, -0.03, (c.b - c.r) / top);
  float shaded = smoothstep(0.36, 0.5, bright) * (1.0 - smoothstep(0.05, 0.1, saturation));
  float white = max(pale, shaded);
  float warm = smoothstep(0.2, 0.32, (c.r - c.b) / top) * smoothstep(0.26, 0.38, bright) * (1.0 - green);
  vec2 turned = vec2(world.x * 0.6 + world.y * 0.8, world.y * 0.6 - world.x * 0.8);
  float patches = 0.6 * softNoise(turned / 340.0) + 0.4 * softNoise(world / 130.0);
  float stony = 0.85 * smoothstep(0.12, 0.4, patches);
  float soft = min(green + white + warm, 1.0) * (1.0 - steep);
  float bare = max(1.0 - soft, 0.0);
  float rough = max(steep, 1.0 - smoothstep(-0.3, 0.0, patches));
  float shares[6];
  shares[SAND] = warm * (1.0 - steep) * (1.0 - stony);
  shares[GRASS] = green * (1.0 - steep) * (1.0 - 0.6 * stony);
  shares[SNOW] = white * (1.0 - steep) * (1.0 - 0.15 * stony);
  shares[ROCK] = bare * rough;
  shares[EARTH] = bare * (1.0 - rough) * (1.0 - stony);
  shares[GRAVEL] = max(1.0 - shares[SAND] - shares[GRASS] - shares[SNOW] - shares[ROCK] - shares[EARTH], 0.0);
  return shares;
}

void main() {
  vec2 world = vUv * mapSize();
  float shares[6] = matterShares(vUv, world, steepness(vUv));
  vec2 far = world / 520.0;
  vec2 moved = vec2(softNoise(far), softNoise(far.yx + 71.3)) * 0.5 + 0.5;
  first = vec4(shares[SAND], shares[GRAVEL], shares[GRASS], shares[ROCK]);
  second = vec4(shares[SNOW], moved, besideOwn(vUv));
}
