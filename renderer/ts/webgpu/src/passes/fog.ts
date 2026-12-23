// The fog of war's field: each new line-of-sight grid is folded into
// it on the GPU (shaders/fog-fold.wgsl, a compute pass),
// FOG_TEXELS_PER_CELL texels per cell, each a u32 of four 8-bit values: what
// the fog showed when the grid came in (line of sight, radar), then the new
// grid filtered smooth (line of sight, radar). Two storage buffers in turn
// (one read while the other is written). The terrain and the minimap read the
// four texels around a pixel and blend the shown towards the new by the
// frame's fog blend (fog-blend.ts). A storage buffer rather than a texture:
// on the Mac a texture and sampler more in the terrain's pass cost about
// 0.05 ms in the 8v8 overview; four reads of a storage buffer cost nothing.

import { type Frame, fogFieldSize } from "../../../scene/dist/index.js";
import { gpuBuffer } from "../backend/buffers.ts";
import { FOG_FOLD_SHADER } from "../shaders/wgsl.ts";
import type { ShaderModules } from "./pipeline.ts";

const WORKGROUP = 8;

export function fogFoldDescriptor(modules: ShaderModules): GPUComputePipelineDescriptor {
  return { layout: "auto", compute: { module: modules(FOG_FOLD_SHADER), entryPoint: "main" } };
}

export class FogGpu {
  /** The two fields; `current` is the one to draw with. */
  readonly buffers: readonly [GPUBuffer, GPUBuffer];
  current = 0;
  /** Bytes the fog takes on the GPU. */
  readonly bytes: number;
  private readonly device: GPUDevice;
  private readonly grid: GPUTexture;
  private readonly pipeline: GPUComputePipeline;
  private readonly groups: readonly [GPUBindGroup, GPUBindGroup]; // group i reads buffer i
  private readonly uniforms: GPUBuffer;
  private readonly params = new Float32Array(4);
  private readonly cells: { width: number; height: number };
  private folded = 0;

  /** A fog for a grid of width x height cells (0: none; a texel is made). */
  constructor(device: GPUDevice, pipeline: GPUComputePipeline, width: number, height: number) {
    this.device = device;
    this.cells = { width: Math.max(1, width), height: Math.max(1, height) };
    this.grid = device.createTexture({
      size: [this.cells.width, this.cells.height],
      format: "r8uint",
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const [fieldWidth, fieldHeight] = fogFieldSize(width, height);
    const texels = fieldWidth * fieldHeight;
    const field = () => device.createBuffer({ size: texels * 4, usage: GPUBufferUsage.STORAGE });
    this.buffers = [field(), field()];
    this.bytes = 2 * 4 * texels + this.cells.width * this.cells.height;
    this.uniforms = gpuBuffer(device, 16, GPUBufferUsage.UNIFORM);
    this.pipeline = pipeline;
    this.groups = [this.group(0), this.group(1)];
    this.params[1] = fieldWidth;
    this.params[2] = fieldHeight;
  }

  /** Folds the frame's newest grid in if it has one not folded yet; true if it did. */
  fold(frame: Frame): boolean {
    const { fog, view } = frame;
    if (fog.folds === this.folded) return false;
    this.folded = fog.folds;
    if (view.gridWidth !== this.cells.width || view.gridHeight !== this.cells.height) return false;
    this.device.queue.writeTexture(
      { texture: this.grid },
      view.grid,
      { bytesPerRow: view.gridWidth },
      [view.gridWidth, view.gridHeight],
    );
    this.params[0] = fog.carried;
    this.device.queue.writeBuffer(this.uniforms, 0, this.params);
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.groups[this.current] as GPUBindGroup);
    pass.dispatchWorkgroups(
      Math.ceil((this.params[1] as number) / WORKGROUP),
      Math.ceil((this.params[2] as number) / WORKGROUP),
    );
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    this.current = 1 - this.current;
    return true;
  }

  // Reads field `read` (and the grid), writes the other.
  private group(read: number): GPUBindGroup {
    return this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniforms } },
        { binding: 1, resource: this.grid.createView() },
        { binding: 2, resource: { buffer: this.buffers[read] as GPUBuffer } },
        { binding: 3, resource: { buffer: this.buffers[1 - read] as GPUBuffer } },
      ],
    });
  }
}
