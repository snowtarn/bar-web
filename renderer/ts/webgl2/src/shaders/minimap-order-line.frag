// The selected units' order lines on the minimap (webgpu's minimap.wgsl).
#include "include/fragment.glsl"

in vec4 vColour;

void main() {
  fragColour = vColour;
}
