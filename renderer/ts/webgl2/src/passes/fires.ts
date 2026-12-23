// The fires on WebGL2 (webgpu's passes/fires.ts's counterpart): the
// scene's rings of particles as instance attributes, written in runs.
import { FIRE_CAPACITY, FIRE_FLOATS, type Fires } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { FIRE_FRAGMENT, FIRE_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const FIRE_PROGRAM: ProgramSpec = {
  sources: [FIRE_VERTEX, FIRE_FRAGMENT],
  samplers: ["viewGrid"],
};

export class FiresGl {
  private readonly pass: InstancedPass;
  private drawn = 0;
  private reads = 0;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 4),
      floats: FIRE_FLOATS,
      vertices: 6,
      capacity: FIRE_CAPACITY,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(fires: Fires): void {
    this.drawn = fires.drawn;
    if (fires.reads === this.reads) return;
    this.reads = fires.reads;
    for (let r = 0; r < fires.runCount; r++) {
      const at = (fires.runs[r * 2] as number) * FIRE_FLOATS;
      const length = (fires.runs[r * 2 + 1] as number) * FIRE_FLOATS;
      this.pass.instances.writeRange(fires.data, at, length, at);
    }
  }

  /** `viewGrid`: the shown view's line of sight. */
  draw(viewGrid: WebGLTexture): void {
    this.pass.bind("viewGrid", viewGrid).draw(this.drawn);
  }
}
