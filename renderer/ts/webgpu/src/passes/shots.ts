// Shots, effects and trails on the GPU: the projectile slots, the latest
// events and the latest pieces of smoke trail (smoke-trails.ts), decoded on
// the CPU into the renderer's instances (shot-instances.ts), go to storage buffers; the vertex shaders (shaders/projectile.wgsl, effect.wgsl, trail.wgsl) work out where each
// projectile is at the time drawn and how far each effect has faded. Each read
// writes only the slots and the events that changed; the events go into a
// ring of EFFECT_CAPACITY effects kept on the GPU, a copy of the frame's
// (EffectInstances says where each read's effects went and how many to draw).

import {
  EFFECT_CAPACITY,
  EFFECT_FLOATS,
  type EffectInstances,
  PROJECTILE_FLOATS,
  type ProjectileInstances,
  slotsOf,
  TRAIL_CAPACITY,
  TRAIL_FLOATS,
  type TrailInstances,
  WEAPON_FLOATS,
} from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { gpuBuffer } from "../backend/buffers.ts";
import { SlotBuffer } from "../backend/slots.ts";
import { EFFECT_SHADER, PROJECTILE_SHADER, TRAIL_SHADER } from "../shaders/wgsl.ts";
import { type PipelineSpec, PREMULTIPLIED_BLEND } from "./pipeline.ts";

// Added to what is behind (alpha 0: a glow); class mode writes alpha 1 and so replaces it.
// Depth tested, not written.
const glowing = (code: string): PipelineSpec => ({
  code,
  blend: PREMULTIPLIED_BLEND,
  depthCompare: "less",
});

export const SHOT_PIPELINES = {
  projectiles: glowing(PROJECTILE_SHADER),
  effects: glowing(EFFECT_SHADER),
  trails: glowing(TRAIL_SHADER),
} satisfies Record<string, PipelineSpec>;

export class Shots {
  private readonly device: GPUDevice;
  private readonly projectileBuffer: SlotBuffer;
  private readonly effectBuffer: GPUBuffer;
  private readonly trailBuffer: GPUBuffer;
  private weaponBuffer: GPUBuffer;
  private readonly projectilePipeline: GPURenderPipeline;
  private readonly effectPipeline: GPURenderPipeline;
  private readonly trailPipeline: GPURenderPipeline;
  private readonly uniformBuffer: GPUBuffer;
  private readonly viewGrid: GPUBuffer; // shots out of the view's sight are not drawn
  private projectileGroup: GPUBindGroup;
  private effectGroup: GPUBindGroup;
  private trailGroup: GPUBindGroup;
  private effectsDrawn = 0;
  private trailsDrawn = 0;
  private trailReads = 0;
  private slots = 0;
  private projectileReads = 0; // the reads uploaded so far
  private effectReads = 0;

  constructor(
    device: GPUDevice,
    uniformBuffer: GPUBuffer,
    pipelines: Record<keyof typeof SHOT_PIPELINES, GPURenderPipeline>,
    viewGrid: GPUBuffer,
  ) {
    this.device = device;
    this.uniformBuffer = uniformBuffer;
    this.viewGrid = viewGrid;
    this.projectilePipeline = pipelines.projectiles;
    this.effectPipeline = pipelines.effects;
    this.trailPipeline = pipelines.trails;
    const storage = GPUBufferUsage.STORAGE;
    this.projectileBuffer = new SlotBuffer(device, storage, PROJECTILE_FLOATS * 4);
    this.effectBuffer = gpuBuffer(device, EFFECT_CAPACITY * EFFECT_FLOATS * 4, storage);
    this.trailBuffer = gpuBuffer(device, TRAIL_CAPACITY * TRAIL_FLOATS * 4, storage);
    this.weaponBuffer = gpuBuffer(device, WEAPON_FLOATS * 4, storage);
    this.projectileGroup = this.group(this.projectilePipeline, this.projectileBuffer.buffer);
    this.effectGroup = this.group(this.effectPipeline, this.effectBuffer);
    this.trailGroup = this.group(this.trailPipeline, this.trailBuffer);
  }

  /** Colour and sizes per weapon definition (tables.ts weaponData). */
  setWeapons(data: Float32Array): void {
    if (data.byteLength > this.weaponBuffer.size) {
      this.weaponBuffer.destroy();
      this.weaponBuffer = gpuBuffer(this.device, data.byteLength, GPUBufferUsage.STORAGE);
      this.projectileGroup = this.group(this.projectilePipeline, this.projectileBuffer.buffer);
      this.effectGroup = this.group(this.effectPipeline, this.effectBuffer);
      this.trailGroup = this.group(this.trailPipeline, this.trailBuffer);
    }
    this.device.queue.writeBuffer(this.weaponBuffer, 0, data);
  }

  get bytes(): number {
    return this.projectileBuffer.bytes;
  }

  /**
   * What a new read changed: the projectile slots, its events after the ones
   * on the GPU, and the pieces of trail laid since the last upload.
   */
  upload(projectiles: ProjectileInstances, effects: EffectInstances, trails: TrailInstances): void {
    if (this.projectileBuffer.reserve(slotsOf(projectiles.data, PROJECTILE_FLOATS)))
      this.projectileGroup = this.group(this.projectilePipeline, this.projectileBuffer.buffer);
    if (projectiles.reads !== this.projectileReads) this.uploadProjectiles(projectiles);
    if (effects.reads !== this.effectReads) this.uploadEffects(effects);
    if (trails.reads !== this.trailReads) this.uploadTrails(trails);
  }

  // Smoke first (it hides what is behind), then the flames and effects added over it.
  draw(pass: GPURenderPassEncoder): void {
    if (this.trailsDrawn > 0) {
      pass.setPipeline(this.trailPipeline);
      pass.setBindGroup(0, this.trailGroup);
      pass.draw(6, this.trailsDrawn);
    }
    if (this.slots > 0) {
      pass.setPipeline(this.projectilePipeline);
      pass.setBindGroup(0, this.projectileGroup);
      pass.draw(12, this.slots);
    }
    if (this.effectsDrawn > 0) {
      pass.setPipeline(this.effectPipeline);
      pass.setBindGroup(0, this.effectGroup);
      pass.draw(6, this.effectsDrawn);
    }
  }

  private uploadProjectiles(instances: ProjectileInstances): void {
    this.projectileReads = instances.reads;
    const first = instances.firstChanged * PROJECTILE_FLOATS;
    const end = instances.endChanged * PROJECTILE_FLOATS;
    if (end > first)
      this.device.queue.writeBuffer(
        this.projectileBuffer.buffer,
        first * 4,
        instances.data,
        first,
        end - first,
      );
    this.slots = instances.slots;
  }

  private uploadEffects(effects: EffectInstances): void {
    this.effectReads = effects.reads;
    for (let r = 0; r < effects.runCount; r++) {
      const at = (effects.runs[r * 3 + 1] as number) * EFFECT_FLOATS;
      const length = (effects.runs[r * 3 + 2] as number) * EFFECT_FLOATS;
      this.device.queue.writeBuffer(this.effectBuffer, at * 4, effects.data, at, length);
    }
    this.effectsDrawn = effects.drawn;
  }

  private uploadTrails(trails: TrailInstances): void {
    this.trailReads = trails.reads;
    for (let r = 0; r < trails.runCount; r++) {
      const at = (trails.runs[r * 2] as number) * TRAIL_FLOATS;
      const length = (trails.runs[r * 2 + 1] as number) * TRAIL_FLOATS;
      this.device.queue.writeBuffer(this.trailBuffer, at * 4, trails.data, at, length);
    }
    this.trailsDrawn = trails.drawn;
  }

  private group(pipeline: GPURenderPipeline, records: GPUBuffer): GPUBindGroup {
    const buffers = [this.uniformBuffer, this.weaponBuffer, records, this.viewGrid];
    return bindGroup(this.device, pipeline, buffers);
  }
}
