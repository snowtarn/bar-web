// The shadow the ground throws (webgpu's include/ground-shade.wgsl).
uniform highp sampler2D groundShade;

const float SHADE_EDGE = 6.0;

float sunOverHills(vec3 world) {
  vec2 size = vec2(textureSize(groundShade, 0));
  vec2 uv = (world.xz / mapSize() * (size - 1.0) + 0.5) / size;
  return 1.0 - smoothstep(0.0, SHADE_EDGE, textureLod(groundShade, uv, 0.0).r - world.y);
}
