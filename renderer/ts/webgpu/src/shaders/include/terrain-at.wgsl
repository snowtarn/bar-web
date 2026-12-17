// The terrain's height at (x, z), bilinear between heightmap vertices.
fn terrainAt(x: f32, z: f32) -> f32 {
  let s = frame.terrainScale.x;
  let gx = x / s;
  let gz = z / s;
  let i = i32(floor(gx));
  let j = i32(floor(gz));
  let fx = gx - floor(gx);
  let fz = gz - floor(gz);
  return mix(mix(heightAt(i, j), heightAt(i + 1, j), fx), mix(heightAt(i, j + 1), heightAt(i + 1, j + 1), fx), fz);
}
