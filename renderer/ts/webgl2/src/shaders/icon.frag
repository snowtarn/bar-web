// Unit icons (webgpu's icon.wgsl).
#include "include/fragment.glsl"

uniform sampler2D atlas;
in vec2 vUv;
in vec4 vColour;
flat in uint vTeam;

void main() {
  vec4 texel = texture(atlas, vUv);
  if (texel.a <= 0.05) discard;
  if (classMode()) {
    if (texel.a < 0.5) discard; // where the icon covers at least half of the pixel (webgpu's icon.wgsl)
    fragColour = classColour(CLASS_ICON, vTeam);
    return;
  }
  fragColour = vec4(texel.rgb * vColour.rgb, texel.a * vColour.a);
}
