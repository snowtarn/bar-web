// Model instances drawn with one model pipeline, with one that blends some of them over the
// picture, and with one that draws them into the shadow map if they cast shadows: their buffer, which follows the
// frame's array, and group 0 (uniforms, instances, team colours, the piece palette, the shadow map, the light map,
// the hills' shade),
// made again when one of them is replaced.
import { INSTANCE_FLOATS, type InstanceRanges, slotsOf } from "../../../scene/dist/index.js";
import { layoutGroup } from "../backend/bind-groups.ts";
import { SlotBuffer } from "../backend/slots.ts";
import type { GroundShadeGpu } from "./ground-shade.ts";
import type { LightMap } from "./light-map.ts";
import type { ModelLayouts, ModelPipelines, UnitModels } from "./models.ts";
import type { Noise } from "./noise.ts";
import type { PiecePalette } from "./palette.ts";
import type { LaterMade, LaterName } from "./pipelines.ts";
import type { ShadowMap } from "./shadow-map.ts";
import type { ShadowRange } from "./shadow-range.ts";

export interface ModelInputs {
  layouts: ModelLayouts;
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

/** The names of the pipelines that instances are drawn with, as ModelPipelines. */
export interface ModelPipelineNames {
  any: LaterName;
  whole?: LaterName;
}

/** What instances are drawn with: pipelines and their group 0. */
interface Drawn {
  names: ModelPipelineNames;
  group: GPUBindGroup;
}

export class ModelInstances {
  /** Whole models are drawn by their cheaper pipelines (off: by the same one as any other). */
  wholeApart = false;
  private readonly device: GPUDevice;
  private readonly made: LaterMade;
  private readonly inputs: ModelInputs;
  private readonly instances: SlotBuffer;
  private readonly seen: Drawn;
  private readonly casting: Drawn | null;
  private readonly blending: Drawn | null;

  /**
   * shadows: draw them into the shadow map (absent: they cast no shadow).
   * blended: draws those that are see-through (absent: none are).
   */
  constructor(
    device: GPUDevice,
    made: LaterMade,
    seen: ModelPipelineNames,
    inputs: ModelInputs,
    shadows?: ModelPipelineNames,
    blended?: LaterName,
  ) {
    this.device = device;
    this.made = made;
    this.inputs = inputs;
    this.instances = new SlotBuffer(device, GPUBufferUsage.STORAGE, INSTANCE_FLOATS * 4);
    this.seen = { names: seen, group: this.group(true) };
    this.casting = shadows ? { names: shadows, group: this.group(false) } : null;
    this.blending = blended ? { names: { any: blended }, group: this.seen.group } : null;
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
    this.seen.group = this.group(true);
    if (this.casting) this.casting.group = this.group(false);
    if (this.blending) this.blending.group = this.seen.group;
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
    { names, group }: Drawn,
    pass: GPURenderPassEncoder,
    models: UnitModels,
    ranges: InstanceRanges,
  ): void {
    const pipelines = this.pipelines(names);
    if (ranges.rangeCount === 0 || !pipelines) return;
    pass.setBindGroup(0, group);
    models.draw(pass, ranges, pipelines);
  }

  // null: not made yet.
  private pipelines(names: ModelPipelineNames): ModelPipelines | null {
    const any = this.made[names.any];
    const whole = this.wholeApart && names.whole ? this.made[names.whole] : null;
    return any && { any, whole };
  }

  // The shadow map is not bound while it is drawn.
  private group(readsShadows: boolean): GPUBindGroup {
    const { layouts } = this.inputs;
    const { uniforms, teams, palette, shadows, lights, hills, mapPicture, noise, shadowRange } =
      this.inputs;
    return layoutGroup(this.device, readsShadows ? layouts.seen : layouts.casting, [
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
