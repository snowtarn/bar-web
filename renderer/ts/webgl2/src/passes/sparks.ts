// The sparks where beams and EMP weapons hit on WebGL2 (webgpu's passes/sparks.ts's counterpart).
import {
  SPARK_FLOATS,
  SPARK_PIECES,
  SPARK_STREAKS,
  type SparkInstances,
} from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { SPARKS_FRAGMENT, SPARKS_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const SPARK_PROGRAM: ProgramSpec = {
  sources: [SPARKS_VERTEX, SPARKS_FRAGMENT],
};

export class SparksGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 2),
      floats: SPARK_FLOATS,
      vertices: SPARK_STREAKS * SPARK_PIECES * 6,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(sparks: SparkInstances): void {
    this.pass.upload(sparks.data, sparks.count);
  }

  draw(): void {
    this.pass.draw();
  }
}
