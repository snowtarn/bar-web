// Model instances drawn with one model pipeline, with one that blends some of them over the
// picture, and with one that draws them into the shadow map if they cast shadows: their buffer, which follows the
// frame's array, and group 0 (uniforms, instances, team colours, the piece palette, the shadow map, the light map,
// the hills' shade),
// made again when one of them is replaced.
import { INSTANCE_FLOATS, type InstanceRanges, slotsOf } from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { SlotBuffer } from "../backend/slots.ts";
import type { GroundShadeGpu } from "./ground-shade.ts";
import type { LightMap } from "./light-map.ts";
import type { ModelPipelines, UnitModels } from "./models.ts";
import type { Noise } from "./noise.ts";
import type { PiecePalette } from "./palette.ts";
import type { ShadowMap } from "./shadow-map.ts";
import type { ShadowRange } from "./shadow-range.ts";

export interface ModelInputs {
  uniforms: GPUBuffer;
  teams: GPUBuffer;
  palette: PiecePalette;
  shadows: ShadowMap;
  shadowRange: ShadowRange;
  lights: LightMap;
  hills: GroundShadeGpu;
  /** The map's picture from above. */
  mapPicture: () => GPUTextureView;
  noise: Noise;
}

/** Pipelines and their group 0 for the instances. */
interface Drawn {
  pipelines: ModelPipelines;
  group: GPUBindGroup;
}

export class ModelInstances {
  /** Whole models are drawn by their cheaper pipelines (off: by the same one as any other). */
  wholeApart = false;
  private readonly device: GPUDevice;
  private readonly inputs: ModelInputs;
  private readonly instances: SlotBuffer;
  private readonly seen: Drawn;
  private readonly casting: Drawn | null;
  private readonly blending: Drawn | null;

  /**
   * shadowPipelines: draw them into the shadow map (absent: they cast no shadow).
   * blendPipeline: draws those that are see-through (absent: none are).
   */
  constructor(
    device: GPUDevice,
    pipelines: ModelPipelines,
    inputs: ModelInputs,
    shadowPipelines?: ModelPipelines,
    blendPipeline?: GPURenderPipeline,
  ) {
    this.device = device;
    this.inputs = inputs;
    this.instances = new SlotBuffer(device, GPUBufferUsage.STORAGE, INSTANCE_FLOATS * 4);
    this.seen = { pipelines, group: this.group(pipelines, true) };
    this.casting = shadowPipelines
      ? { pipelines: shadowPipelines, group: this.group(shadowPipelines, false) }
      : null;
    const blending = blendPipeline && { any: blendPipeline };
    this.blending = blending ? { pipelines: blending, group: this.group(blending, true) } : null;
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
    this.seen.group = this.group(this.seen.pipelines, true);
    if (this.casting) this.casting.group = this.group(this.casting.pipelines, false);
    if (this.blending) this.blending.group = this.group(this.blending.pipelines, true);
  }

  write(models: Float32Array, count: number): void {
    this.instances.write(models, count * INSTANCE_FLOATS);
  }

  /** Draws the instances by model, from `ranges`. */
  draw(pass: GPURenderPassEncoder, models: UnitModels, ranges: InstanceRanges) {
    this.drawWith(this.seen, pass, models, ranges);
  }

  /** Draws those that are see-through, over what is there. */
  drawBlended(pass: GPURenderPassEncoder, models: UnitModels, ranges: InstanceRanges) {
    if (this.blending) this.drawWith(this.blending, pass, models, ranges);
  }

  /** Draws them into the shadow map. */
  drawShadows(pass: GPURenderPassEncoder, models: UnitModels, ranges: InstanceRanges) {
    if (this.casting) this.drawWith(this.casting, pass, models, ranges);
  }

  private drawWith(
    { pipelines, group }: Drawn,
    pass: GPURenderPassEncoder,
    models: UnitModels,
    ranges: InstanceRanges,
  ): void {
    if (ranges.rangeCount === 0) return;
    pass.setBindGroup(0, group);
    models.draw(pass, ranges, this.wholeApart ? pipelines : { any: pipelines.any });
  }

  // The shadow map is not bound while it is drawn.
  private group({ any }: ModelPipelines, readsShadows: boolean): GPUBindGroup {
    const { uniforms, teams, palette, shadows, lights, hills, mapPicture, noise, shadowRange } =
      this.inputs;
    return bindGroup(this.device, any, [
      uniforms,
      this.instances.buffer,
      teams,
      palette.buffer,
      ...(readsShadows
        ? [
            shadows.view,
            shadows.sampler,
            ...lights.resources,
            hills.view,
            mapPicture(),
            noise.view,
            noise.sampler,
            shadowRange.view,
          ]
        : []),
    ]);
  }
}
