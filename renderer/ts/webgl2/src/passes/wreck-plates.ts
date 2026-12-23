// The dark ground under wrecks on WebGL2 (webgpu's passes/wreck-plates.ts's counterpart).
import { type Discs, PLATE_CELLS, PLATE_FLOATS } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { GROUND_BLOB_FRAGMENT, GROUND_BLOB_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const WRECK_PLATE_PROGRAM: ProgramSpec = {
  sources: [GROUND_BLOB_VERTEX, GROUND_BLOB_FRAGMENT],
  samplers: ["heights"],
};

export class WreckPlatesGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 3),
      floats: PLATE_FLOATS,
      vertices: PLATE_CELLS ** 2 * 6,
      state: STATES.shadows,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(plates: Discs): void {
    this.pass.upload(plates.data, plates.count);
  }

  draw(heights: WebGLTexture): void {
    this.pass.bind("heights", heights).draw();
  }
}
