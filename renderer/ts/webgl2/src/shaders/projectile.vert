// Projectiles (webgpu's projectile.wgsl).
//
// One instance per projectile slot: a streak from where it was a moment ago to where it is.
#include "include/vertex.glsl"
#include "include/shot-vertex.glsl"
#include "include/view-grid.glsl"

layout(location = 0) in vec4 positionFrame;     // position, keyframe's frame
layout(location = 1) in vec4 velocityBorn;      // velocity, frame made
layout(location = 2) in vec3 acceleration;
layout(location = 3) in uint kindWeapon;        // kind (0: not drawn, 12: by shards.vert) | weapon << 16

vec3 predicted(float k) {
  return positionFrame.xyz + k * velocityBorn.xyz + (k * (k + 1.0) * 0.5) * acceleration;
}

float trail(uint kind) {
  switch (kind) {
    case 3u: case 4u: return 2.5;
    case 7u: return 8.0;
    default: return 1.5;
  }
}

// How long a shot's tail is (frames) and how wide it is (webgpu's projectile.wgsl tailFrames, shotWidth, comet).
float tailFrames(uint kind, float speed) {
  return kind == 3u ? 1.4 + max(speed - 50.0, 0.0) * 0.035 : 2.0;
}

float shotWidth(uint weapon, uint kind) {
  float shell = weaponFlame(weapon).y;
  vec4 size = weaponSize(weapon);
  if (shell > 0.0) return 1.9 * shell;
  if (kind == 3u && size.y > 0.0) return 3.2 * size.y;
  return clamp(size.x, 1.5, 6.0) * 2.0;
}

const float MOST_TAIL = 8.0;
const float HIT_FRAMES = 2.0;
void comet(uint weapon, uint kind, vec3 head, float k, int corner) {
  vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
  float speed = length(motion);
  if (kind == 3u && speed < 1e-3 && k > HIT_FRAMES) {
    hide();
    return;
  }
  float width = visibleWidth(shotWidth(weapon, kind), head, 5.0);
  float most = (kind == 3u ? 1e4 : MOST_TAIL * width) / max(speed, 1e-3);
  float frames = min(min(tailFrames(kind, speed), frame.shots.x - velocityBorn.w), most);
  vRound = COMET;
  vColour.rgb = weaponColour(weapon, kind);
  cometCorner(head - motion * frames, head, width, corner);
}

// Missiles and starburst rockets: a flame and a glow of the weapon's look
// (webgpu's projectile.wgsl isRocket); six vertices draw the streak or flame, six more the glow.
bool isRocket(uint kind) {
  return kind == 5u || kind == 6u;
}

void main() {
  uint kind = kindWeapon & 0xffffu;
  uint weapon = kindWeapon >> 16u;
  float now = frame.shots.x;
  float k = now - positionFrame.w;
  int corner = gl_VertexID % 6;
  bool second = gl_VertexID >= 6;
  vClass = CLASS_SHOT;
  vRound = 0u;
  vec3 head = predicted(k);
  if (kind == 0u || kind == 12u || now < velocityBorn.w || !inSight(head)) {
    hide();
    return;
  }
  if (isRocket(kind)) {
    vec4 flame = weaponFlame(weapon);
    vec3 motion = velocityBorn.xyz + (k + 0.5) * acceleration;
    vec3 along = dot(motion, motion) > 1e-8 ? normalize(motion) : vec3(0.0, 1.0, 0.0);
    vColour = vec4(1.0);
    if (second) {
      if (flame.z <= 0.0) {
        hide();
        return;
      }
      discCorner(head - along * flame.x * 0.4, flame.z * 2.2, corner);
      vRound = GLOW;
      return;
    }
    segmentCorner(head - along * flame.x, head, visibleWidth(flame.y * 2.0, head, 2.0), corner);
    vRound = FLAME;
    return;
  }
  if (second) {
    hide();
    return;
  }
  if (lookOn(LOOK_SHOT_SHAPES) && kind != 7u) {
    comet(weapon, kind, head, k, corner);
    return;
  }
  vec4 size = weaponSize(weapon);
  float width = clamp(size.x, 1.5, 6.0) * 1.5;
  vec3 colour = weaponColour(weapon, kind);
  if (kind == 7u) { // BAR's torpedo trail: a thin pale blue wake (webgpu's projectile.wgsl TORPEDO_WAKE)
    width = 1.5;
    colour = vec3(0.35, 0.65, 0.9);
  }
  if (kind == 3u && size.y > 0.0) { // a laser bolt (webgpu's projectile.wgsl LASER)
    width = 2.0 * size.y;
    vRound = BOLT;
  }
  segmentCorner(predicted(k - trail(kind)), head, visibleWidth(width, head, 2.0), corner);
  vColour = vec4(colour, 1.0);
}
