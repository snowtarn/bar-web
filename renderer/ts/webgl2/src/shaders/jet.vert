// The jet flames of aircraft (webgpu's jet.wgsl vs), from three vec4 attributes (scene's jets.ts).
#include "include/vertex.glsl"

layout(location = 0) in vec4 startWidth;      // where it starts, half its width
layout(location = 1) in vec4 directionLength; // where it points, its length
layout(location = 2) in vec4 colour;
out vec2 vPlace;       // across, -1..1, and along from the engine, 0..1
flat out vec3 vColour;
flat out float vFlow;  // how far the noise has moved out

void main() {
  int i = gl_VertexID;
  float across = i == 2 || i == 4 || i == 5 ? 1.0 : -1.0;
  float along = i == 1 || i == 2 || i == 4 ? 1.0 : 0.0;
  vec3 forward = normalize(directionLength.xyz);
  vec3 side = cross(forward, frame.eye.xyz - startWidth.xyz);
  vec3 right = dot(side, side) > 1e-6 ? normalize(side) : vec3(1.0, 0.0, 0.0);
  gl_Position = clipOf(startWidth.xyz + forward * along * directionLength.w + right * across * startWidth.w);
  vPlace = vec2(across, along);
  vColour = colour.rgb;
  vFlow = mod(frame.waterFresnel.z, 512.0) * 0.1;
}
