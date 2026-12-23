// The minimap on the GPU (shaders/minimap.wgsl), drawn
// at the end of the frame's pass, scissored to its rectangle: the map's
// picture with the water and the fog (two triangles), the page's shapes (coverage, boxes, pings), a square per unit (instanced), the
// camera's outline (four thin quads). Its dots and uniforms are uploaded each
// frame it is shown; nothing is drawn in class mode, so the page checks that
// count classes of pixels see the scene alone.

import {
  DOT_FLOATS,
  MINIMAP_UNIFORM_FLOATS,
  type Minimap,
  type MinimapShapes,
  SHAPE_FLOATS,
  slotsOf,
} from "../../../scene/dist/index.js";
import { bindGroup } from "../backend/bind-groups.ts";
import { gpuBuffer } from "../backend/buffers.ts";
import { SlotBuffer } from "../backend/slots.ts";
import { MINIMAP_SHADER } from "../shaders/wgsl.ts";
import { ALPHA_BLEND, type PipelineSpec } from "./pipeline.ts";

// The one group every pipeline of the minimap reads.
function minimapGroup(): GPUBindGroupLayoutDescriptor {
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const texture = (binding: number) => ({
    binding,
    visibility: GPUShaderStage.FRAGMENT,
    texture: { sampleType: "float" as const },
  });
  return {
    entries: [
      { binding: 0, visibility: both, buffer: { type: "uniform" } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
      { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      texture(4),
      { binding: 5, visibility: GPUShaderStage.FRAGMENT, sampler: { type: "filtering" } },
      { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "read-only-storage" } },
      { binding: 7, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      { binding: 8, visibility: GPUShaderStage.VERTEX, buffer: { type: "read-only-storage" } },
      { binding: 9, visibility: both, buffer: { type: "uniform" } },
    ],
  };
}

// Drawn over the scene: no depth test, nothing written to depth. The entry points are
// vs<name> and fs<name>.
const pipeline = (name: string, blend?: GPUBlendState): PipelineSpec => ({
  code: MINIMAP_SHADER,
  blend,
  depthCompare: "always",
  vertexEntry: `vs${name}`,
  fragmentEntry: `fs${name}`,
  groups: () => [minimapGroup()],
});

export const MINIMAP_PIPELINES = {
  minimapMap: pipeline("Map"),
  minimapDots: pipeline("Dot"),
  minimapOutline: pipeline("Line", ALPHA_BLEND),
  minimapOrders: pipeline("Order", ALPHA_BLEND),
  minimapShapes: pipeline("Shape", ALPHA_BLEND),
} satisfies Record<string, PipelineSpec>;

/** The buffers and textures the minimap reads. */
interface MinimapSources {
  uniforms: GPUBuffer; // the frame's
  heights: GPUBuffer; // the heightmap (passes/terrain-heights.ts)
  teams: GPUBuffer;
  mapTexture: GPUTexture;
  sampler: GPUSampler;
  fogFields: readonly [GPUBuffer, GPUBuffer];
  orders: GPUBuffer; // the order lines' segments (passes/orders.ts)
}

export class MinimapGpu {
  private readonly device: GPUDevice;
  private readonly map: GPURenderPipeline;
  private readonly dots: GPURenderPipeline;
  private readonly outline: GPURenderPipeline;
  private readonly orders: GPURenderPipeline;
  private readonly shapes: GPURenderPipeline;
  private readonly uniforms: GPUBuffer;
  private readonly dotBuffer: SlotBuffer;
  private readonly shapeBuffer: SlotBuffer;
  private sources: MinimapSources | null = null;
  private groups: [GPUBindGroup, GPUBindGroup] | null = null; // by the fog field drawn with
  private count = 0;
  private shapeCount = 0;
  private dotsVersion = -1; // of the dots uploaded

  constructor(
    device: GPUDevice,
    pipelines: Record<keyof typeof MINIMAP_PIPELINES, GPURenderPipeline>,
  ) {
    this.device = device;
    this.map = pipelines.minimapMap;
    this.dots = pipelines.minimapDots;
    this.outline = pipelines.minimapOutline;
    this.orders = pipelines.minimapOrders;
    this.shapes = pipelines.minimapShapes;
    this.uniforms = gpuBuffer(device, MINIMAP_UNIFORM_FLOATS * 4, GPUBufferUsage.UNIFORM);
    this.dotBuffer = new SlotBuffer(device, GPUBufferUsage.STORAGE, DOT_FLOATS * 4);
    this.shapeBuffer = new SlotBuffer(device, GPUBufferUsage.STORAGE, SHAPE_FLOATS * 4);
  }

  /** Binds what it reads (again when the map's texture is replaced). */
  bind(sources: MinimapSources): void {
    this.sources = sources;
    this.groups = this.makeGroups(sources);
  }

  private makeGroups(sources: MinimapSources): [GPUBindGroup, GPUBindGroup] {
    // Every pipeline has the one layout, so any of them makes the group.
    const group = (fog: GPUBuffer) =>
      bindGroup(this.device, this.map, [
        sources.uniforms,
        sources.heights,
        this.dotBuffer.buffer,
        sources.teams,
        sources.mapTexture.createView(),
        sources.sampler,
        fog,
        sources.orders,
        this.shapeBuffer.buffer,
        this.uniforms,
      ]);
    return [group(sources.fogFields[0]), group(sources.fogFields[1])];
  }

  get bytes(): number {
    return this.dotBuffer.bytes + this.shapeBuffer.bytes;
  }

  upload(minimap: Minimap, shapes: MinimapShapes): void {
    if (!minimap.visible) return;
    this.device.queue.writeBuffer(this.uniforms, 0, minimap.uniforms);
    const grown = [
      this.dotBuffer.reserve(slotsOf(minimap.dots, DOT_FLOATS)),
      this.shapeBuffer.reserve(slotsOf(shapes.data, SHAPE_FLOATS)),
    ];
    if (grown.includes(true) && this.sources) this.groups = this.makeGroups(this.sources);
    this.shapeCount = shapes.count;
    this.shapeBuffer.write(shapes.data, shapes.count * SHAPE_FLOATS);
    if (minimap.dotsVersion === this.dotsVersion) return;
    this.dotsVersion = minimap.dotsVersion;
    this.count = minimap.count;
    this.dotBuffer.write(minimap.dots, this.count * DOT_FLOATS);
  }

  /**
   * Draws the minimap (if shown) with fog field `fog` (0 or 1) and
   * the first `orders` order segments; it sets the pass's scissor.
   */
  draw(pass: GPURenderPassEncoder, minimap: Minimap, fog: number, orders = 0): void {
    if (!minimap.visible || !this.groups) return;
    const s = minimap.scissor;
    pass.setScissorRect(s[0] as number, s[1] as number, s[2] as number, s[3] as number);
    pass.setBindGroup(0, this.groups[fog] as GPUBindGroup);
    pass.setPipeline(this.map);
    pass.draw(6);
    if (this.shapeCount > 0) {
      pass.setPipeline(this.shapes);
      pass.draw(6, this.shapeCount);
    }
    if (this.count > 0) {
      pass.setPipeline(this.dots);
      pass.draw(6, this.count);
    }
    if (orders > 0) {
      pass.setPipeline(this.orders);
      pass.draw(6, orders);
    }
    pass.setPipeline(this.outline);
    pass.draw(6, 4);
  }
}
