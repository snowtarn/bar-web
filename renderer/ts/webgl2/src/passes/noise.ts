// The noise that units differ by (scene's noise-volume.ts) as a texture, read by the models' shader
// (shaders/include/unit-variety.glsl; webgpu's passes/noise.ts).
import { NOISE_SIDE, noiseVolume } from "../../../scene/dist/index.js";

export function noiseTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const side = NOISE_SIDE;
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, side, side, side);
  const texels = noiseVolume();
  gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, side, side, side, gl.RGBA, gl.UNSIGNED_BYTE, texels);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_3D, filter, gl.LINEAR);
  for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R])
    gl.texParameteri(gl.TEXTURE_3D, wrap, gl.REPEAT);
  return texture;
}
