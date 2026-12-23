// Pieces of metal that fly from units and buildings that die (webgpu's shards.wgsl fs).
#include "include/fragment.glsl"

in vec3 vWorld;
flat in vec3 vColour;

void main() {
  if (classMode()) {
    fragColour = classColour(CLASS_EFFECT, 0u);
    return;
  }
  fragColour = vec4(hazed(vColour, vWorld), 1.0);
}
