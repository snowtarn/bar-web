// The dirty soil at the walls of buildings (webgpu's ground-contact.wgsl): a factor of the ground's colour,
// 0.5 leaving it as it is. A contact is five texels of a table: its place, its sides, its shape, its neighbours.
#include "include/fragment.glsl"
#include "include/noise.glsl"

uniform sampler2D contacts;
uniform sampler2D groundPicture;
in vec2 vWorld;
flat in int vContact;
flat in float vStrength;

const int CONTACT_TEXELS = 5;
const vec3 EARTH = vec3(1.16, 0.98, 0.78);
const float EARTHY = 0.45;
const float SOILED = 0.78;
const float PICTURE_LEVEL = 2.0;

vec4 contactTexel(int contact, int texel) {
  return tableTexel(contacts, contact * CONTACT_TEXELS + texel);
}

// webgpu's ground-contact.wgsl soil.
vec3 soil(vec2 world) {
  vec3 ground = max(textureLod(groundPicture, world / mapSize(), PICTURE_LEVEL).rgb, vec3(0.02));
  return min(SOILED * mix(ground, dot(ground, LUMA) * EARTH, EARTHY) / ground, vec3(1.4));
}

// webgpu's ground-contact.wgsl dirt.
float dirt(int contact, vec2 world, float ragged) {
  vec4 place = contactTexel(contact, 0);
  vec2 side = contactTexel(contact, 1).xy;
  vec3 shape = contactTexel(contact, 2).xyz;
  vec2 off = world - place.xz;
  vec2 at = vec2(dot(off, side), dot(off, vec2(-side.y, side.x)));
  float round_ = min(min(shape.x, shape.y) * 0.6, 20.0);
  vec2 corner = max(abs(at) - shape.xy + round_, vec2(0.0));
  float beyond = max(length(corner) - round_, 0.0) / shape.z;
  return place.w * (1.0 - smoothstep(0.0, 0.85, beyond + 1.1 * (ragged - 0.45))) * (1.0 - smoothstep(0.8, 1.0, beyond));
}

// webgpu's ground-contact.wgsl covered: whether a neighbour's soil is the one to show here.
bool covered(float much, float ragged) {
  for (int i = 0; i < 8; i++) {
    float other = contactTexel(vContact, 3 + i / 4)[i % 4];
    if (other < 0.0) return false;
    float theirs = dirt(int(other), vWorld, ragged);
    if (theirs > much || (theirs == much && int(other) < vContact)) return true;
  }
  return false;
}

void main() {
  float ragged = 0.55 * noise(vWorld * 0.13) + 0.45 * noise(vWorld * 0.37);
  float much = dirt(vContact, vWorld, ragged);
  if (classMode() || much < 0.02 || covered(much, ragged)) discard;
  fragColour = vec4(0.5 * mix(vec3(1.0), soil(vWorld), much * vStrength), 1.0);
}
