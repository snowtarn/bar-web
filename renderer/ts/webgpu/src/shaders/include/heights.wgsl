// The heightmap: a height per vertex, row by row.
@group(0) @binding(1) var<storage, read> heights: array<f32>;

fn heightAt(x: i32, z: i32) -> f32 {
  let w = i32(frame.terrain.x);
  let h = i32(frame.terrain.y);
  return heights[clamp(z, 0, h - 1) * w + clamp(x, 0, w - 1)];
}
