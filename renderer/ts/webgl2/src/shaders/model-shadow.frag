// The shadow map's models, and those whose depth is drawn before the picture (webgpu's model.wgsl fsShadow): their see-through texels left out.
// WHOLE: models without holes, whose depth alone is drawn.
#include "include/precision.glsl"

uniform sampler2D tex2;
in vec2 vUv;

void main() {
#ifndef WHOLE
  if (texture(tex2, vUv).a < 0.5) discard;
#endif
}
