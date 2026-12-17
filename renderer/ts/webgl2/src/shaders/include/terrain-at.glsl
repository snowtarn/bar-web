// The terrain's height at (x, z), bilinear between heightmap vertices.
float terrainAt(float x, float z) {
  float s = frame.terrainScale.x;
  float gx = x / s;
  float gz = z / s;
  int i = int(floor(gx));
  int j = int(floor(gz));
  float fx = gx - floor(gx);
  float fz = gz - floor(gz);
  return mix(mix(heightAt(i, j), heightAt(i + 1, j), fx), mix(heightAt(i, j + 1), heightAt(i + 1, j + 1), fx), fz);
}
