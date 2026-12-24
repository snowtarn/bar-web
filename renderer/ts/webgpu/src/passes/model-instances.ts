// Model instances drawn with one model pipeline, with one that blends some of them over the
// picture, and with one that draws them into the shadow map if they cast shadows: their buffer, which follows the
// frame's array, and group 0 (uniforms, instances, team colours, the piece palette, the shadow map, the light map,
// the hills' shade),
// made again when one of them is replaced.
import { INSTANCE_FLOATS, slotsOf } from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { SlotBuffer } from "../backend/slots.ts";
import type { GroundShadeGpu } from "./ground-shade.ts";
import type { LightMap } from "./light-map.ts";
import type { UnitModels } from "./models.ts";
import type { PiecePalette } from "./palette.ts";
import type { ShadowMap } from "./shadow-map.ts";

export interface ModelInputs {
  uniforms: GPUBuffer;
  teams: GPUBuffer;
  palette: PiecePalette;
  shadows: ShadowMap;
  lights: LightMap;
  hills: GroundShadeGpu;
  /** The map's picture from above. */
  mapPicture: () => GPUTextureView;
}

/** A pipeline and its group 0 for the instances. */
interface Drawn {
  pipeline: GPURenderPipeline;
  group: GPUBindGroup;
}

export class ModelInstances {
  private readonly device: GPUDevice;
  private readonly inputs: ModelInputs;
  private readonly instances: SlotBuffer;
  private readonly seen: Drawn;
  private readonly casting: Drawn | null;
  private readonly blending: Drawn | null;

  /**
   * shadowPipeline: draws them into the shadow map (absent: they cast no shadow).
   * blendPipeline: draws those that are see-through (absent: none are).
   */
  constructor(
    device: GPUDevice,
    pipeline: GPURenderPipeline,
    inputs: ModelInputs,
    shadowPipeline?: GPURenderPipeline,
    blendPipeline?: GPURenderPipeline,
  ) {
    this.device = device;
    this.inputs = inputs;
    this.instances = new SlotBuffer(device, GPUBufferUsage.STORAGE, INSTANCE_FLOATS * 4);
    this.seen = { pipeline, group: this.group(pipeline, true) };
    this.casting = shadowPipeline
      ? { pipeline: shadowPipeline, group: this.group(shadowPipeline, false) }
      : null;
    this.blending = blendPipeline
      ? { pipeline: blendPipeline, group: this.group(blendPipeline, true) }
      : null;
  }

  get bytes(): number {
    return this.instances.bytes;
  }

  /** Room for the frame's instances in `models`. */
  reserve(models: Float32Array): void {
    if (this.instances.reserve(slotsOf(models, INSTANCE_FLOATS))) this.rebind();
  }

  /** Binds the palette, the shadow map, the light map, the hills' shade and the map's picture again (one was replaced). */
  rebind(): void {
    this.seen.group = this.group(this.seen.pipeline, true);
    if (this.casting) this.casting.group = this.group(this.casting.pipeline, false);
    if (this.blending) this.blending.group = this.group(this.blending.pipeline, true);
  }

  write(models: Float32Array, count: number): void {
    this.instances.write(models, count * INSTANCE_FLOATS);
  }

  /** Draws the instances by model, from `ranges` (def, first, count). */
  draw(pass: GPURenderPassEncoder, models: UnitModels, ranges: Uint32Array, rangeCount: number) {
    this.drawWith(this.seen, pass, models, ranges, rangeCount);
  }

  /** Draws those that are see-through, over what is there. */
  drawBlended(
    pass: GPURenderPassEncoder,
    models: UnitModels,
    ranges: Uint32Array,
    rangeCount: number,
  ) {
    if (this.blending) this.drawWith(this.blending, pass, models, ranges, rangeCount);
  }

  /** Draws them into the shadow map. */
  drawShadows(
    pass: GPURenderPassEncoder,
    models: UnitModels,
    ranges: Uint32Array,
    rangeCount: number,
  ) {
    if (this.casting) this.drawWith(this.casting, pass, models, ranges, rangeCount);
  }

  private drawWith(
    { pipeline, group }: Drawn,
    pass: GPURenderPassEncoder,
    models: UnitModels,
    ranges: Uint32Array,
    rangeCount: number,
  ): void {
    if (rangeCount === 0) return;
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    models.draw(pass, ranges, rangeCount);
  }

  // The shadow map is not bound while it is drawn.
  private group(pipeline: GPURenderPipeline, readsShadows: boolean): GPUBindGroup {
    const { uniforms, teams, palette, shadows, lights, hills, mapPicture } = this.inputs;
    return bindGroup(this.device, pipeline, [
      uniforms,
      this.instances.buffer,
      teams,
      palette.buffer,
      ...(readsShadows
        ? [shadows.view, shadows.sampler, ...lights.resources, hills.view, mapPicture()]
        : []),
    ]);
  }
}
