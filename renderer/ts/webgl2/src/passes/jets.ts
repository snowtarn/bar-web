// The jet flames on WebGL2 (webgpu's passes/jets.ts's counterpart).
import { JET_FLOATS, type Jets } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { JET_FRAGMENT, JET_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const JET_PROGRAM: ProgramSpec = {
  sources: [JET_VERTEX, JET_FRAGMENT],
};

export class JetsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 3),
      floats: JET_FLOATS,
      vertices: 6,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(jets: Jets): void {
    this.pass.upload(jets.data, jets.count);
  }

  draw(): void {
    this.pass.draw();
  }
}
