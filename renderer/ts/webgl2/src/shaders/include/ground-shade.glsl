// The shadow the ground throws (webgpu's include/ground-shade.wgsl).
uniform highp sampler2D groundShade;

const float SHADE_EDGE = 6.0;

float sunOverHills(vec3 world) {
  vec2 size = vec2(textureSize(groundShade, 0));
  vec2 uv = (world.xz / mapSize() * (size - 1.0) + 0.5) / size;
  float edge = look(LOOK_SHADOWS) ? 4.0 * SHADE_EDGE : SHADE_EDGE;
  return 1.0 - smoothstep(0.0, edge, textureLod(groundShade, uv, 0.0).r - world.y);
}
