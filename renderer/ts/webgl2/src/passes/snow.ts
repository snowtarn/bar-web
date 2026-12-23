// Snow on WebGL2 (webgpu's passes/snow.ts's counterpart).
import { SNOW_FLAKES, SNOW_FLOATS, type Snow } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { SNOW_FRAGMENT, SNOW_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const SNOW_PROGRAM: ProgramSpec = { sources: [SNOW_VERTEX, SNOW_FRAGMENT] };

export class SnowGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 2),
      floats: SNOW_FLOATS,
      vertices: SNOW_FLAKES * 6,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(snow: Snow): void {
    this.pass.upload(snow.data, snow.count);
  }

  draw(): void {
    this.pass.draw();
  }
}
