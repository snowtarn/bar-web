// Unit icons (webgpu's icon.wgsl).
#include "include/fragment.glsl"

uniform sampler2D atlas;
in vec2 vUv;
in vec4 vColour;
flat in uint vTeam;
flat in vec3 vCell;

const float ATLAS_CELLS = float(SCENE_ATLAS_CELLS);

void main() {
  vec2 uv = (vCell.xy + clamp(vUv, vec2(vCell.z), vec2(1.0 - vCell.z))) / ATLAS_CELLS;
  vec4 texel = textureGrad(atlas, uv, dFdx(vUv) / ATLAS_CELLS, dFdy(vUv) / ATLAS_CELLS);
  if (texel.a <= 0.05) discard;
  if (classMode()) {
    if (texel.a < 0.5) discard; // where the icon covers at least half of the pixel (webgpu's icon.wgsl)
    fragColour = classColour(CLASS_ICON, vTeam);
    return;
  }
  fragColour = vec4(texel.rgb * vColour.rgb, texel.a * vColour.a);
}
