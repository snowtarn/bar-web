// The shadow map's models (webgpu's model.wgsl fsShadow): their see-through texels left out.
#include "include/precision.glsl"

uniform sampler2D tex2;
in vec2 vUv;

void main() {
  if (texture(tex2, vUv).a < 0.5) discard;
}
