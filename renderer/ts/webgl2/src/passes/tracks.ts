// The marks units leave on the ground on WebGL2 (webgpu's passes/tracks.ts).
import { type Discs, PLATE_CELLS, PLATE_FLOATS } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { GROUND_TRACK_FRAGMENT, GROUND_TRACK_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const TRACK_PROGRAM: ProgramSpec = {
  sources: [GROUND_TRACK_VERTEX, GROUND_TRACK_FRAGMENT],
  samplers: ["heights"],
  looks: "only",
};

export class TracksGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 3),
      floats: PLATE_FLOATS,
      vertices: PLATE_CELLS ** 2 * 6,
      state: STATES.scaled,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload({ data, count }: Discs): void {
    this.pass.upload(data, count);
  }

  draw(heights: WebGLTexture): void {
    this.pass.bind("heights", heights).draw();
  }
}
