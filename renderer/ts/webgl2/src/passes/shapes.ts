// Units without a model drawn (boxes, or markers when small or dissolving into
// their model) and features without one (a tree a cone, else a box): 36
// vertices made in the shader per instance, the instances from UnitBatches's
// or FeatureBatches's "others", the sizes per definition from a table texture.
import { INSTANCE_FLOATS } from "../../../scene/dist/index.js";
import { mayDraw } from "../backend/first-draws.ts";
import { instanceArray, vec4Attributes } from "../backend/instances.ts";
import { bindTexture, type Program, type ProgramSpec } from "../backend/program.ts";
import { applyState, STATES } from "../backend/state.ts";
import { TableTexture } from "../backend/tables.ts";
import { SHAPE_SAMPLERS, shapeSources } from "../shaders/glsl.ts";

const INSTANCE_BYTES = INSTANCE_FLOATS * 4;

export const SHAPE_PROGRAMS = {
  unitShapes: { sources: shapeSources(false), samplers: SHAPE_SAMPLERS, looks: true },
  featureShapes: { sources: shapeSources(true), samplers: SHAPE_SAMPLERS, looks: true },
} satisfies Record<string, ProgramSpec>;

export class ShapesGl {
  /** Sizes by definition (tables.ts unitSizes, feature-batches.ts shapeSizes). */
  readonly defs: TableTexture;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: Program;
  private readonly vao: WebGLVertexArrayObject;

  // instances: the buffer of their instances.
  constructor(gl: WebGL2RenderingContext, program: Program, instances: WebGLBuffer) {
    this.gl = gl;
    this.program = program;
    this.defs = new TableTexture(gl);
    this.vao = instanceArray(gl, instances, vec4Attributes(0, 3), INSTANCE_BYTES);
  }

  draw(count: number, teams: WebGLTexture): void {
    if (count === 0 || !mayDraw(this.program)) return;
    const { gl, program } = this;
    applyState(gl, STATES.opaque);
    gl.useProgram(program.program);
    bindTexture(gl, program, "defs", this.defs.texture);
    bindTexture(gl, program, "teams", teams);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, count);
    gl.bindVertexArray(null);
  }
}
