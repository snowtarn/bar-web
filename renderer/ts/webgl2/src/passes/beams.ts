// Laser beams on WebGL2 (webgpu's passes/beams.ts's counterpart): the beams the
// scene's beams.ts writes each frame, as instance attributes, added to what is behind.
import { BEAM_FLOATS, type BeamInstances } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { BEAM_FRAGMENT, BEAM_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const BEAM_PROGRAM: ProgramSpec = {
  sources: [BEAM_VERTEX, BEAM_FRAGMENT],
  looks: true,
};

export class BeamsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 4),
      floats: BEAM_FLOATS,
      vertices: 18,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(beams: BeamInstances): void {
    this.pass.upload(beams.data, beams.count);
  }

  draw(): void {
    this.pass.draw();
  }
}
