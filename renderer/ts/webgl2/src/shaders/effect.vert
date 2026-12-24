// Effects (webgpu's effect.wgsl).
//
// Explosions as flashes growing to their damage radius, beams as lines that fade, muzzle flashes.
#include "include/vertex.glsl"
#include "include/shot-vertex.glsl"
#include "include/view-grid.glsl"
#include "include/nearer.glsl"

layout(location = 0) in vec4 positionFrame; // position, the event's frame
layout(location = 1) in vec4 endRadius;     // end point (beams), radius
layout(location = 2) in uvec3 typeKindWeapon;
layout(location = 3) in float duration;

const uint EXPLOSION = 1u;
const uint FIRED = 2u;
const uint BEAM = 3u;

float lifetime(uint type_, float radius) {
  if (type_ == EXPLOSION) return clamp(8.0 + radius / 12.0, 8.0, 30.0);
  if (type_ == BEAM) return duration + 6.0;
  return 3.0;
}

void flashCorner(vec3 p, float size, int c) {
  discCorner(p, size, c);
  vec2 corner = squareCorner(c);
  float nearer = clearOfGround(corner.y, size * 0.5, 0.0, normalize(frame.eye.xyz - p).y);
  gl_Position = clipNearer(facingCorner(p, size, corner), nearer);
}

void main() {
  uint type_ = typeKindWeapon.x;
  uint kind = typeKindWeapon.y;
  uint weapon = typeKindWeapon.z;
  float radius = endRadius.w;
  float age = frame.shots.x - positionFrame.w;
  float life = lifetime(type_, radius);
  vClass = CLASS_EFFECT;
  vRound = 0u;
  bool flash = type_ == EXPLOSION || type_ == FIRED;
  vec3 p = positionFrame.xyz;
  if (type_ == 0u || age < 0.0 || age > life || (flash && weaponHarmless(weapon)) || !inSight(p)) {
    hide();
    return;
  }
  float fade = 1.0 - age / life;
  if (type_ == BEAM && lookOn(LOOK_SHOT_SHAPES)) {
    lightningCorner(p, endRadius.xyz, gl_InstanceID, weaponColour(weapon, kind) * fade, gl_VertexID);
    return;
  }
  if (type_ == BEAM) {
    float width = visibleWidth(clamp(radius, 1.0, 8.0) * 2.0, p, 1.5);
    segmentCorner(p, endRadius.xyz, width, gl_VertexID);
    vColour = vec4(weaponColour(weapon, kind), fade);
    return;
  }
  float size = 6.0;
  vec3 colour = vec3(1.0, 0.9, 0.6);
  if (type_ == EXPLOSION) {
    size = max(radius, 6.0) * (0.35 + 0.65 * sqrt(age / life)) * 2.0;
    colour = mix(vec3(1.0, 0.5, 0.15), vec3(1.0, 0.95, 0.8), fade);
  }
  flashCorner(p, visibleWidth(size, p, type_ == EXPLOSION ? 5.0 : 3.0), gl_VertexID);
  vRound = type_ == EXPLOSION && effect(FX_EXPLOSION_SHAPES) ? SHAPED : ROUND;
  vColour = vec4(colour, fade);
}
