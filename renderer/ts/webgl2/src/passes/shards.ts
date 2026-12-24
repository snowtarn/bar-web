// The pieces of metal that fly from units and buildings that die on WebGL2 (webgpu's passes/shards.ts's counterpart).
import { SHARD_FLOATS, SHARD_VERTICES, type ShardInstances } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { SHARDS_FRAGMENT, SHARDS_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const SHARD_PROGRAM: ProgramSpec = {
  sources: [SHARDS_VERTEX, SHARDS_FRAGMENT],
  looks: true,
};

export class ShardsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 2),
      floats: SHARD_FLOATS,
      vertices: SHARD_VERTICES,
      state: STATES.opaque,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(shards: ShardInstances): void {
    this.pass.upload(shards.data, shards.count);
  }

  draw(): void {
    this.pass.draw();
  }
}
