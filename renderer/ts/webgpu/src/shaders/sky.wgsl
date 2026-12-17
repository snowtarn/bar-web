// The sky where nothing else is drawn: a cube around the eye at the far plane, as
// the engine draws its sky box (CubeMapVS.glsl), each pixel the sky in its
// direction (skyAt: below the horizon the map's water plane colour). Drawn after
// the opaque ground (terrain, the map beyond its edges), depth tested, so only
// the pixels they leave are shaded; only on a map that sets a plane colour (else
// the picture's clear colour is the sky).
#include "include/frame.wgsl"

struct Out {
  @builtin(position) position: vec4f,
  @location(0) direction: vec3f,
}

// The cube's 36 corners: six faces of two triangles, from a corner index 0..7 (bits x, y, z).
const FACES = array(0u, 1u, 3u, 0u, 3u, 2u, 4u, 6u, 7u, 4u, 7u, 5u, 0u, 4u, 5u, 0u, 5u, 1u, 2u, 3u, 7u, 2u, 7u, 6u, 0u, 2u, 6u, 0u, 6u, 4u, 1u, 5u, 7u, 1u, 7u, 3u);

@vertex fn vs(@builtin(vertex_index) index: u32) -> Out {
  let c = FACES[index];
  let corner = vec3f(f32(c & 1u), f32((c >> 1u) & 1u), f32((c >> 2u) & 1u)) * 2.0 - 1.0;
  let clip = frame.viewProjection * vec4f(frame.eye.xyz + corner * 16.0, 1.0);
  var out: Out;
  out.position = clip.xyww; // at the far plane: depth 1, behind everything drawn
  out.direction = corner;
  return out;
}

@fragment fn fs(in: Out) -> @location(0) vec4f {
  if (frame.mode.x == 1u) { discard; } // class mode: the cleared sky
  return vec4f(skyAt(normalize(in.direction)), 1.0);
}
