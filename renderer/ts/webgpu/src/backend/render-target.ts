// What every pipeline draws into: the canvas's colour format, the depth
// format, and the samples per pixel (4 with multisampling, 1 without).
export const DEPTH_FORMAT: GPUTextureFormat = "depth24plus";

export interface RenderTarget {
  format: GPUTextureFormat;
  depthFormat: GPUTextureFormat;
  samples: number;
}
