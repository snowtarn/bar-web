// Model instances drawn with one model pipeline: their buffer, which follows the
// frame's array, and group 0 (uniforms, instances, team colours, the piece palette),
// made again when the buffer or the palette is replaced.
import { INSTANCE_FLOATS, slotsOf } from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { SlotBuffer } from "../backend/slots.ts";
import type { UnitModels } from "./models.ts";
import type { PiecePalette } from "./palette.ts";

export interface ModelInputs {
  uniforms: GPUBuffer;
  teams: GPUBuffer;
  palette: PiecePalette;
}

export class ModelInstances {
  private readonly device: GPUDevice;
  private readonly pipeline: GPURenderPipeline;
  private readonly inputs: ModelInputs;
  private readonly instances: SlotBuffer;
  private group: GPUBindGroup;

  constructor(device: GPUDevice, pipeline: GPURenderPipeline, inputs: ModelInputs) {
    this.device = device;
    this.pipeline = pipeline;
    this.inputs = inputs;
    this.instances = new SlotBuffer(device, GPUBufferUsage.STORAGE, INSTANCE_FLOATS * 4);
    this.group = this.makeGroup();
  }

  get bytes(): number {
    return this.instances.bytes;
  }

  /** Room for the frame's instances in `models`. */
  reserve(models: Float32Array): void {
    if (this.instances.reserve(slotsOf(models, INSTANCE_FLOATS))) this.rebind();
  }

  /** Binds the palette again (it was replaced). */
  rebind(): void {
    this.group = this.makeGroup();
  }

  write(models: Float32Array, count: number): void {
    this.instances.write(models, count * INSTANCE_FLOATS);
  }

  /** Draws the instances by model, from `ranges` (def, first, count). */
  draw(pass: GPURenderPassEncoder, models: UnitModels, ranges: Uint32Array, rangeCount: number) {
    if (rangeCount === 0) return;
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    models.draw(pass, ranges, rangeCount);
  }

  private makeGroup(): GPUBindGroup {
    const { uniforms, teams, palette } = this.inputs;
    return bindGroup(this.device, this.pipeline, [
      uniforms,
      this.instances.buffer,
      teams,
      palette.buffer,
    ]);
  }
}
