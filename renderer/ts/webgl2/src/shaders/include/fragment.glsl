// What every fragment shader starts with: the shared declarations, the colour out, the pixel.
#include "shared.glsl"

out vec4 fragColour;

// The pixel's centre in WebGPU's window coordinates (y down), as its @builtin(position).xy.
vec2 pixel() {
  return vec2(gl_FragCoord.x, frame.viewport.y - gl_FragCoord.y);
}

// A 4x4 ordered-dither threshold in (0, 1) (webgpu's include/frame.wgsl dither).
float dither(vec2 p) {
  const int bayer[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  ivec2 c = ivec2(p) % 4;
  return (float(bayer[c.y * 4 + c.x]) + 0.5) / 16.0;
}
