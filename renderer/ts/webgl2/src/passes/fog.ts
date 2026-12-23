// The view's line-of-sight grid and the fog's field on WebGL2
// (webgpu's passes/view.ts and webgpu's passes/fog.ts's counterparts): the grid in an R8UI texture,
// written when a new one was copied (the shots read it, and the fold); the
// field in two RGBA8 textures of FOG_TEXELS_PER_CELL texels per cell, each a
// framebuffer in turn: a new grid is folded into the one not drawn with by a
// full-screen triangle (shaders/fog-fold.frag) reading the other.

import { type Frame, fogFieldSize } from "../../../scene/dist/index.js";
import { bindTexture, type Program, type ProgramSpec } from "../backend/program.ts";
import { byteTexture, writeBytes } from "../backend/textures.ts";
import { FOLD_FRAGMENT, FULL_SCREEN_VERTEX } from "../shaders/glsl.ts";

interface Field {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
}

export const FOG_PROGRAM: ProgramSpec = {
  sources: [FULL_SCREEN_VERTEX, FOLD_FRAGMENT],
  samplers: ["grid", "shown"],
};

export class FogGl {
  /** The grid (R8UI), as last copied. */
  readonly grid: WebGLTexture;
  /** Bytes the grid and the fields take. */
  readonly bytes: number;
  private readonly gl: WebGL2RenderingContext;
  private readonly fields: [Field, Field];
  private readonly program: Program;
  private readonly carried: WebGLUniformLocation | null;
  private readonly cells: { width: number; height: number };
  private readonly size: [number, number];
  private current = 0;
  private gridCopies = -1;
  private folded = 0;

  constructor(gl: WebGL2RenderingContext, program: Program, width: number, height: number) {
    this.gl = gl;
    this.cells = { width: Math.max(1, width), height: Math.max(1, height) };
    this.grid = byteTexture(gl, this.cells.width, this.cells.height);
    this.size = fogFieldSize(width, height);
    this.fields = [this.makeField(), this.makeField()];
    this.bytes = 2 * 4 * this.size[0] * this.size[1] + this.cells.width * this.cells.height;
    this.program = program;
    this.carried = gl.getUniformLocation(this.program.program, "carried");
  }

  /** The field to draw with. */
  get field(): WebGLTexture {
    return (this.fields[this.current] as Field).texture;
  }

  /** The grid when a new one was copied, and the fold when the blend took a new grid. */
  upload({ view, fog }: Frame): void {
    if (view.gridWidth !== this.cells.width || view.gridHeight !== this.cells.height) return;
    if (view.gridCopies !== this.gridCopies) {
      this.gridCopies = view.gridCopies;
      writeBytes(this.gl, this.grid, view.gridWidth, view.gridHeight, view.grid);
    }
    if (fog.folds !== this.folded) {
      this.folded = fog.folds;
      this.fold(fog.carried);
    }
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteTexture(this.grid);
    for (const f of this.fields) {
      gl.deleteTexture(f.texture);
      gl.deleteFramebuffer(f.framebuffer);
    }
  }

  // Reads the current field and the grid, writes the other; it is then current.
  private fold(carried: number): void {
    const { gl, program } = this;
    const next = this.fields[1 - this.current] as Field;
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.framebuffer);
    gl.viewport(0, 0, this.size[0], this.size[1]);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(program.program);
    gl.uniform1f(this.carried, carried);
    bindTexture(gl, program, "grid", this.grid);
    bindTexture(gl, program, "shown", this.field);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.current = 1 - this.current;
  }

  private makeField(): Field {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.size[0], this.size[1]);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { texture, framebuffer };
  }
}
