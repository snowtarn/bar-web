// The columns of light on commanders' wrecks on WebGL2 (webgpu's passes/wreck-beams.ts's counterpart).
import { WRECK_BEAM_FLOATS, type WreckBeams } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { WRECK_BEAM_FRAGMENT, WRECK_BEAM_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const WRECK_BEAM_PROGRAM: ProgramSpec = {
  sources: [WRECK_BEAM_VERTEX, WRECK_BEAM_FRAGMENT],
};

export class WreckBeamsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 2),
      floats: WRECK_BEAM_FLOATS,
      vertices: 6,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(columns: WreckBeams): void {
    this.pass.upload(columns.data, columns.count);
  }

  draw(): void {
    this.pass.draw();
  }
}
