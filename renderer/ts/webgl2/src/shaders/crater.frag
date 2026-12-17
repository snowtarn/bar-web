// Scorch marks (webgpu's crater.wgsl): glow plus the ground scaled by the alpha written.
#include "include/fragment.glsl"

uniform sampler2D atlas;
uniform sampler2D normals; // alpha: where the scar glows
in vec2 vUv;
flat in vec2 vAlphaHeat;
flat in float vGlowAdd;

const float MODULATION = 1.6;

// The decal widget's black body colour of a temperature (K), dark below 300 K.
vec3 temperature(float kelvin) {
  float t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
  vec3 c = t <= 66.0
    ? vec3(1.0, 0.39008157 * log(t) - 0.63184144, 0.0)
    : vec3(1.29293619 * pow(t - 60.0, -0.13320476), 1.12989086 * pow(t - 60.0, -0.07551485), 1.0);
  if (t > 19.0 && t < 66.0) c.z = 0.54320679 * log(t - 10.0) - 1.19625409;
  return clamp(c, 0.0, 1.0) * clamp((kelvin - 300.0) * 0.0005, 0.0, 1.0);
}

void main() {
  if (classMode()) discard;
  vec4 tex = texture(atlas, vUv);
  float a = tex.a * tex.a * vAlphaHeat.x;
  if (a < 0.003 && vAlphaHeat.y < 300.0) discard;
  float brightness = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
  float glowChannel = texture(normals, vUv).a * tex.a;
  vec3 hot = temperature(vAlphaHeat.y * glowChannel);
  vec3 glow = hot * glowChannel * 12.0 * vAlphaHeat.x + vGlowAdd * dot(hot, vec3(1.0)) * hot * vAlphaHeat.x;
  fragColour = vec4(glow, 1.0 - a + a * MODULATION * brightness);
}
