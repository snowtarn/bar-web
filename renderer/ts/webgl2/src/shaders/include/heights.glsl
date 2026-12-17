// The heightmap from an R32F texture (webgpu's include/heights.wgsl).
uniform sampler2D heights;

float heightAt(int x, int z) {
  int w = int(frame.terrain.x);
  int h = int(frame.terrain.y);
  return texelFetch(heights, ivec2(clamp(x, 0, w - 1), clamp(z, 0, h - 1)), 0).r;
}
