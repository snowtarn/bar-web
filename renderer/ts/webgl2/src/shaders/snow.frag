// Snow (webgpu's snow.wgsl fs).
#include "include/fragment.glsl"

in vec2 vLocal;
flat in float vLight;

const vec3 COLOUR = vec3(0.8, 0.8, 0.9);

void main() {
  if (classMode()) discard;
  float soft = 1.0 - smoothstep(0.2, 0.7, length(vLocal));
  fragColour = vec4(COLOUR * vLight * soft, 0.0);
}
