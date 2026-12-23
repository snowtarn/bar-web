// The heightmap from an R32F texture (webgpu's include/heights.wgsl).
uniform sampler2D heights;

float heightAt(int x, int z) {
  int w = int(frame.terrain.x);
  int h = int(frame.terrain.y);
  return texelFetch(heights, ivec2(clamp(x, 0, w - 1), clamp(z, 0, h - 1)), 0).r;
}

// webgpu's heights.wgsl gridNormal.
vec3 gridNormal(int x, int z, int d) {
  float s = frame.terrainScale.x;
  return vec3(heightAt(x - d, z) - heightAt(x + d, z), 2.0 * float(d) * s, heightAt(x, z - d) - heightAt(x, z + d));
}
