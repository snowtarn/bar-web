// How much of the sunlight reaches a point (0..1), read from the shadow map
// (scene's shadow-view.ts), 1 where none is drawn or the map does not reach, and past the hills.
#include "ground-shade.wgsl"
#include "clouds.wgsl"
fn sunlightAt(world: vec3f, normal: vec3f) -> f32 {
  return shadowLight(world, normal) * cloudLight(world);
}

fn shadowLight(world: vec3f, normal: vec3f) -> f32 {
  let look = frame.shadowLook;
  if (look.x == 0.0) { return 1.0; }
  let at = frame.shadow * vec4f(world + normal * look.z, 1.0);
  let uv = vec2f(0.5 + 0.5 * at.x, 0.5 - 0.5 * at.y);
  // Four reads, each of the four texels around it: a soft edge three texels wide.
  let near = look.w * 0.75;
  let lit = shadowRead(uv + vec2f(-near, -near), at.z) + shadowRead(uv + vec2f(near, -near), at.z)
    + shadowRead(uv + vec2f(-near, near), at.z) + shadowRead(uv + vec2f(near, near), at.z);
  let reached = clamp((1.0 - max(abs(at.x), abs(at.y))) * 16.0, 0.0, 1.0); // fades at the map's edge
  return mix(1.0, min(mix(1.0, lit / 4.0, reached), sunOverHills(world)), look.y);
}

fn shadowRead(uv: vec2f, depth: f32) -> f32 {
  return textureSampleCompareLevel(shadowMap, shadowSampler, uv, depth);
}
