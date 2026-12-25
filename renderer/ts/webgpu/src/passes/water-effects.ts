// The foam and spray at the water's surface (shaders/water-particle.wgsl) over the particles the
// scene's water-particles.ts writes each frame: right after the water, depth tested, not written.
import { WATER_PARTICLE_FLOATS } from "../../../scene/dist/index.js";
import { WATER_PARTICLE_SHADER } from "../shaders/wgsl.ts";
import { LaterInstancedPass } from "./instanced-pass.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

export const WATER_EFFECT_PIPELINE: PipelineSpec = {
  code: WATER_PARTICLE_SHADER,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
};

export function waterEffectPass(
  device: GPUDevice,
  pipeline: () => GPURenderPipeline | null,
  uniforms: GPUBuffer,
): LaterInstancedPass {
  return new LaterInstancedPass(device, pipeline, {
    floats: WATER_PARTICLE_FLOATS,
    vertices: 6,
    resources: (particles) => [uniforms, particles],
  });
}
