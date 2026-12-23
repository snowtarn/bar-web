// The heightmap: a height per vertex, row by row.
@group(0) @binding(1) var<storage, read> heights: array<f32>;

fn heightAt(x: i32, z: i32) -> f32 {
  let w = i32(frame.terrain.x);
  let h = i32(frame.terrain.y);
  return heights[clamp(z, 0, h - 1) * w + clamp(x, 0, w - 1)];
}

// The grid's vertex normal at heightmap vertex (x, z): the differences to the
// vertices a grid step (d) away.
fn gridNormal(x: i32, z: i32, d: i32) -> vec3f {
  let s = frame.terrainScale.x;
  return vec3f(heightAt(x - d, z) - heightAt(x + d, z), 2.0 * f32(d) * s, heightAt(x, z - d) - heightAt(x, z + d));
}
