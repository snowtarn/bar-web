// The fires (webgpu's fire.wgsl): each particle a square facing
// the camera, its place, size and opacity worked out from its age.
#include "include/vertex.glsl"
#include "include/view-grid.glsl"

layout(location = 0) in vec4 positionBorn;
layout(location = 1) in vec4 velocityLife;
layout(location = 2) in vec4 particle; // size, kind, seed, 1: drawn only where the shown team sees
layout(location = 3) in vec4 colour;
flat out vec4 vColour;
out vec2 vLocal;
flat out vec3 vLook; // kind, seed, age share

const float SMOKE = 0.0;
const float FLAME = 1.0;
const float EMBER = 2.0;
const float TRAIL = 3.0; // and above: behind a flying piece, its smoke then its flame
// How far from its middle the flame texture has anything: only that much is drawn.
const float FLAME_REACH = 0.45;

// Where the particle is `age` frames after it was made: slowed by drag, borne up, swaying.
vec3 placeAt(float age, float t) {
  vec3 at = positionBorn.xyz + velocityLife.xyz * (1.0 - exp(-0.1 * age)) * 10.0;
  float sway = 3.5 * t;
  float pace = 0.11;
  if (particle.y == FLAME) {
    at.y += 8.5 * t * t;
    sway = mix(0.5, 2.5, t);
  } else if (particle.y == SMOKE) {
    at.y += 0.02 * age * age;
  } else if (particle.y >= TRAIL) {
    at.y += 0.004 * age * age;
  } else {
    at.y += 0.004 * age * age;
    sway = 1.6;
    pace = 0.3;
  }
  float phase = particle.z * 6.283185;
  return at + sway * vec3(
    sin(age * pace + phase * 2.7),
    0.35 * sin(age * pace * 0.65 + phase * 1.7),
    cos(age * pace * 0.85 + phase * 3.8)
  );
}

float sizeAt(float t) {
  if (particle.y == EMBER) return particle.x * (1.0 - 0.45 * t);
  if (particle.y > TRAIL) return particle.x * FLAME_REACH;
  if (particle.y == TRAIL) return particle.x * (1.0 + 1.05 * t * (1.0 + t)) + 0.11 * t * velocityLife.w;
  float size = particle.x * (1.0 + 4.0 * t * (1.0 + 0.6 * t));
  return particle.y == FLAME ? size * FLAME_REACH : size;
}

float alphaAt(float age, float t) {
  if (particle.y >= TRAIL) return colour.a * (1.0 - smoothstep(0.0, 1.0, t));
  float a = colour.a * min(t * 8.0, 1.0) * (1.0 - smoothstep(0.6, 1.0, t));
  if (particle.y != EMBER) return a;
  return a * (0.55 + 0.45 * sin(age * 0.9 + particle.z * 31.4159));
}

// A flame behind a flying piece goes from yellow over orange to a dark red.
vec3 colourAt(float t) {
  if (particle.y <= TRAIL) return colour.rgb;
  float cooled = min(t * 4.0, 1.0);
  return colour.rgb * (1.0 - t) * (1.0 - t) * mix(vec3(1.0), vec3(1.0, 0.5, 0.6), cooled);
}

void main() {
  float age = frame.shots.x - positionBorn.w;
  float life = velocityLife.w;
  gl_Position = HIDDEN;
  vColour = vec4(0.0);
  vLocal = vec2(0.0);
  vLook = vec3(0.0);
  if (age < 0.0 || age >= life) return;
  if (particle.w == 1.0 && !inSight(positionBorn.xyz)) return;
  float t = age / life;
  vec3 at = placeAt(age, t);
  int i = gl_VertexID;
  float sx = i == 2 || i == 4 || i == 5 ? 1.0 : -1.0;
  float sy = i == 1 || i == 2 || i == 4 ? 1.0 : -1.0;
  vec3 toEye = normalize(frame.eye.xyz - at);
  vec3 right = cross(vec3(0.0, 1.0, 0.0), toEye);
  right = dot(right, right) > 1e-6 ? normalize(right) : vec3(1.0, 0.0, 0.0);
  vec3 up = cross(toEye, right);
  float turn = fract(particle.z * 61.7) * 6.283185 + age * (particle.z - 0.5) * 0.016;
  float c = cos(turn);
  float s = sin(turn);
  vec3 off = right * (sx * c - sy * s) + up * (sx * s + sy * c);
  gl_Position = clipOf(at + off * sizeAt(t));
  vColour = vec4(colourAt(t), alphaAt(age, t));
  vLocal = vec2(sx, sy);
  vLook = vec3(particle.y >= TRAIL ? particle.y - TRAIL : particle.y, particle.z, t);
}
