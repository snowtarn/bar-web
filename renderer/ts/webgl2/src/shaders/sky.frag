// webgpu's sky.wgsl: the sky in each pixel's direction.
#include "include/fragment.glsl"

in vec3 vDirection;

void main() {
  if (classMode()) discard;
  fragColour = vec4(skyAt(normalize(vDirection)), 1.0);
}
