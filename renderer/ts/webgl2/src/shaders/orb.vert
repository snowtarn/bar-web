// The orbs in reactors, junos and shield generators (webgpu's orb.wgsl vs), from three vec4
// attributes (scene's orbs.ts).
#include "include/vertex.glsl"

layout(location = 0) in vec4 centreRadius;
layout(location = 1) in vec4 rimDamage;
layout(location = 2) in vec4 heartPhase;
out vec3 vOut;       // from the ball's middle
out vec3 vToEye;
flat out vec3 vRim;
flat out vec3 vHeart;
flat out vec3 vState; // damage, seconds, the seed of its noise

const float PI = 3.14159265;

void main() {
  int c = gl_VertexID % 6;
  int cell = gl_VertexID / 6;
  float side = float(cell % SCENE_ORB_SIDES) + (c == 2 || c == 4 || c == 5 ? 1.0 : 0.0);
  float ring = float(cell / SCENE_ORB_SIDES) + (c == 1 || c == 2 || c == 4 ? 1.0 : 0.0);
  float seconds = mod(frame.waterFresnel.z / 30.0, 1024.0);
  float radius = centreRadius.w * 0.99 + sin(seconds) - 1.0;
  vec3 eye = frame.eye.xyz - centreRadius.xyz;
  float away = max(length(eye), radius);
  vec3 ahead = eye / away;
  vec3 right = normalize(cross(vec3(0.0, 1.0, 1e-3), ahead));
  vec3 up = cross(ahead, right);
  float turn = side / float(SCENE_ORB_SIDES) * 2.0 * PI;
  float tilt = ring / float(SCENE_ORB_RINGS) * acos(radius / away);
  vOut = ahead * cos(tilt) + (right * cos(turn) + up * sin(turn)) * sin(tilt);
  vec3 world = centreRadius.xyz + vOut * radius;
  gl_Position = clipOf(world);
  vToEye = frame.eye.xyz - world;
  vRim = rimDamage.rgb;
  vHeart = heartPhase.rgb;
  vState = vec3(rimDamage.w, seconds + heartPhase.w * 120.0, heartPhase.w * 5.2);
}
