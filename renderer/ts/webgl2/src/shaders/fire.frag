// The fire of burning trees (webgpu's fire.wgsl).
#include "include/fragment.glsl"
#include "include/noise.glsl"

flat in vec4 vColour;
in vec2 vLocal;
flat in vec3 vLook; // kind, seed, age share

const float SMOKE = 0.0;
const float FLAME = 1.0;
const float EMBER = 2.0;

// BAR's flame texture: a ragged ball of bright curling threads, half see-through.
// The six runs of its animation that a particle can show go from a wisp to a
// full ball and back; which one goes by the seed. Returns brightness and opacity.
vec2 flame(vec2 local, float seed, float t) {
  float stage = floor(seed * 6.0) + t;
  float grown = smoothstep(0.0, 1.0, stage) * (1.0 - smoothstep(4.0, 5.6, stage));
  vec2 place = local * 2.2 + seed * 97.0 + t;
  float billow = noise(place);
  float ragged = length(local) + 0.9 * (billow - 0.5);
  float ball = 1.0 - smoothstep(0.3 * grown, 0.15 + 0.5 * grown, ragged);
  float thread = 1.0 - abs(2.0 * noise(place * 2.8 + 1.6 * billow) - 1.0);
  float bright = thread * thread;
  return vec2(0.35 + 0.45 * bright, ball * (0.3 + 0.35 * bright));
}

// BAR's smoke texture: a mottled ball, half opaque at its middle.
float smoke(vec2 local, float seed) {
  float r = length(local);
  float mottle = noise(local * 3.0 + seed * 97.0);
  return 0.47 * (1.0 - smoothstep(0.35, 0.95, r)) * (0.5 + mottle);
}

void main() {
  float kind = vLook.x;
  vec3 colour = vColour.rgb;
  float a = vColour.a;
  if (kind == EMBER) {
    float r2 = dot(vLocal, vLocal);
    float core = exp(-4.0 * r2);
    colour = mix(colour, vec3(1.0, 0.95, 0.7), core * 0.5);
    a *= core + 0.4 * exp(-1.6 * r2);
  } else if (kind == FLAME) {
    vec2 texel = flame(vLocal, vLook.y, vLook.z);
    a *= texel.y;
    colour *= texel.x * vec3(1.0, 0.93, 0.79) + 0.6 * texel.x * texel.x;
  } else {
    a *= smoke(vLocal, vLook.y);
    colour *= 0.56;
  }
  if (a < 0.004) discard;
  if (frame.mode.x == 1u) {
    if (kind == SMOKE || a < 0.25) discard;
    fragColour = vec4(float(CLASS_EFFECT) / 255.0, 0.0, 0.0, 1.0);
    return;
  }
  fragColour = vec4(colour * a, a);
}
