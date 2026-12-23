// The orbs on WebGL2 (webgpu's passes/orbs.ts's counterpart).
import { ORB_FLOATS, ORB_RINGS, ORB_SIDES, type Orbs } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { ORB_FRAGMENT, ORB_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const ORB_PROGRAM: ProgramSpec = {
  sources: [ORB_VERTEX, ORB_FRAGMENT],
};

export class OrbsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 3),
      floats: ORB_FLOATS,
      vertices: ORB_RINGS * ORB_SIDES * 6,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(orbs: Orbs): void {
    this.pass.upload(orbs.data, orbs.count);
  }

  draw(): void {
    this.pass.draw();
  }
}
