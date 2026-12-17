// Unit and feature models (webgpu's model.wgsl); features with FEATURES defined.
// Instances come from three vec4 attributes (unit-batches.ts INSTANCE_FLOATS);
// the piece palette, team colours and definition sizes from data textures.
//
// The vertex's piece between its previous and current pose from the palette
// texture (four texels a piece, palette-layout.ts).
#include "include/vertex.glsl"

uniform sampler2D palette;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec2 uv;
layout(location = 3) in uint piece;
layout(location = 4) in vec4 place; // x y z team
layout(location = 5) in vec4 turn;  // orientation
layout(location = 6) in vec4 extra; // fade, draw height, first piece, build progress
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUv;
flat out uint vTeam;
flat out float vFade;
out float vAo;
flat out float vDrawHeight;
out float vHeight;
flat out float vBuilt;

#ifdef FEATURES
// BAR's fixed feature surface (fragment shader); w is 1 where it applies.
uniform vec4 surface;
#endif

// BAR's tree randomization also scales each tree by 0.9 to 1.1 by its id
// (webgpu's model.wgsl modelScale); units and other features keep their size.
float modelScale(float id) {
#ifdef FEATURES
  if (surface.w > 0.5) return fract(id * 0.01) * 0.2 + 0.9;
#endif
  return 1.0;
}

void main() {
  int p = (int(extra.z) + int(piece)) * 4;
  vec4 q0 = tableTexel(palette, p);
  vec4 t0 = tableTexel(palette, p + 1);
  vec4 q1 = tableTexel(palette, p + 2);
  vec4 t1 = tableTexel(palette, p + 3);
  float a = frame.pieces.x;
  vec4 q = normalize(mix(dot(q0, q1) < 0.0 ? -q0 : q0, q1, a));
  vec3 model = (rotateBy(q, position) + mix(t0.xyz, t1.xyz, a)) * modelScale(extra.w);
  vec3 world = place.xyz + rotateBy(turn, model);
  gl_Position = t1.w > 0.5 ? HIDDEN : clipOf(world); // a hidden piece
  vWorld = world;
  vNormal = rotateBy(turn, rotateBy(q, normal));
  vUv = vec2(uv.x, 1.0 - uv.y);
  vTeam = uint(place.w) % 256u;
  vFade = extra.x;
  vDrawHeight = extra.y;
  vBuilt = extra.w;
  vHeight = model.y;
#ifdef FEATURES
  vAo = 1.0; // BAR's vertex AO is a unit option: features have none
#else
  vAo = clamp(fract(uv.x * 16384.0), 0.1, 1.0);
#endif
}
