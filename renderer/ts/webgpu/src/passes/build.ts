// The nano streams' pass (shaders/build.wgsl) over the stream buffer
// build-streams.ts writes: STREAM_PARTICLES instances per stream, glowing
// (added to what is behind), depth tested, not written.
import { STREAM_FLOATS, STREAM_PARTICLES } from "../../../scene/dist/index.js";
import type { RenderTarget } from "../backend/render-target.ts";
import { BUILD_SHADER } from "../shaders/wgsl.ts";
import { InstancedPass } from "./instanced-pass.ts";
import { PREMULTIPLIED_BLEND } from "./pipeline.ts";

export function buildPass(
  device: GPUDevice,
  target: RenderTarget,
  uniforms: GPUBuffer,
  teams: GPUBuffer,
): InstancedPass {
  return new InstancedPass(device, target, {
    code: BUILD_SHADER,
    blend: PREMULTIPLIED_BLEND,
    depthCompare: "less",
    floats: STREAM_FLOATS,
    vertices: 6,
    instancesPer: STREAM_PARTICLES,
    resources: (streams) => [uniforms, null, streams, teams],
  });
}
