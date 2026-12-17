// Selection rings (webgpu's selection.wgsl).
#include "include/fragment.glsl"

in vec4 vColour;

void main() {
  fragColour = classMode() ? classColour(CLASS_SELECTION, 0u) : vColour;
}
