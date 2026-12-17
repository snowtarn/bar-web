// The uniform block, webgpu's include/frame.wgsl struct Frame member for member (glsl.test.ts checks the order).
layout(std140) uniform Frame {
  mat4 viewProjection;
  vec4 sun;
  uvec4 terrain;
  vec4 terrainScale;
  vec4 viewport;
  vec4 water;
  uvec4 mode;
  vec4 eye;
  vec4 modelAmbient;
  vec4 modelDiffuse;
  vec4 modelSpecular;
  vec4 pieces;
  vec4 shots;
  vec4 view;
  uvec4 quality;
  vec4 haze;
  vec4 fog;
  vec4 waterAbsorb;
  vec4 waterBase;
  vec4 waterMin;
  vec4 waterSpecular;
  vec4 waterFresnel;
  vec4 outside;
  vec4 ui;
  vec4 sky;
} frame;
