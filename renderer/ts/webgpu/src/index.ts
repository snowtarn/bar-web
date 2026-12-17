// The WebGPU backend: the scene's frames (renderer/ts/scene) drawn through WebGPU,
// and the start of a page's renderer (WebGPU when it can, else WebGL2).

export { WebGpuBackend, type WebGpuOptions, webGpuBackend } from "./backend/backend.ts";
export {
  type GpuFailure,
  type GpuReason,
  OPTIONAL_FEATURES,
  type OpenedGpu,
  openGpu,
} from "./backend/open-device.ts";
export { type RendererStart, startRenderer } from "./backend/renderer-start.ts";
export { uploadTexture } from "./backend/textures.ts";
export type { MapTexture } from "./passes/frame-passes.ts";
export { GroundGpu } from "./passes/ground.ts";
