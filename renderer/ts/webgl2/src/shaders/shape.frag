// Boxes, markers and feature shapes (webgpu's unit.wgsl); features with FEATURES defined.
#include "include/fragment.glsl"

uniform sampler2D teams;
in vec3 vNormal;
flat in uint vTeam;
flat in uint vMarker;
in vec2 vLocal;
flat in float vFade;
flat in uint vShape;
in vec3 vWorld;

void main() {
  if (vMarker == 1u && dither(pixel()) < vFade) discard;
#ifdef FEATURES
  if (classMode()) {
    fragColour = classColour(CLASS_FEATURE, vTeam);
    return;
  }
  vec3 c = vShape == 1u ? vec3(0.18, 0.42, 0.16) : vec3(0.42, 0.36, 0.28);
  fragColour = vec4(hazed(lit(c, vNormal, 0.45), vWorld), 1.0);
#else
  if (classMode()) {
    fragColour = classColour(vMarker == 1u ? CLASS_MARKER : CLASS_UNIT, vTeam);
    return;
  }
  vec3 team = texelFetch(teams, ivec2(int(vTeam), 0), 0).rgb;
  if (vMarker == 1u) {
    bool rim = max(abs(vLocal.x), abs(vLocal.y)) > 0.7;
    fragColour = vec4(rim ? team * 0.25 : team, 1.0);
    return;
  }
  fragColour = vec4(hazed(lit(team, vNormal, 0.45), vWorld), 1.0);
#endif
}
