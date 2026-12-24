// Where each matter of the ground lies (webgpu's passes/ground-matter-map.ts), as a texture of two layers over
// the map: drawn once a quality wants it, again when the map's textures were replaced, and in part
// where the ground's shape changed.
import {
  type Heightmap,
  type MatterPart,
  matterMapSize,
  matterPart,
  type TerrainRect,
} from "../../../scene/dist/index.js";
import { mayDraw } from "../backend/first-draws.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { GROUND_MATTER_MAP_FRAGMENT, GROUND_MATTER_MAP_VERTEX } from "../shaders/glsl.ts";

export const GROUND_MATTER_MAP_PROGRAM: ProgramSpec = {
  sources: [GROUND_MATTER_MAP_VERTEX, GROUND_MATTER_MAP_FRAGMENT],
  samplers: ["mapTexture", "distribution", "splatNormals", "groundNormals"],
  looks: "only",
};

export class GroundMatterMapGl {
  texture: WebGLTexture;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: Program;
  private readonly map: Heightmap;
  private readonly framebuffer: WebGLFramebuffer;
  private size = { width: 1, height: 1 };
  private wanted = false;
  private stale = true;
  private readonly reshaped: TerrainRect[] = []; // where the ground's shape changed since it was drawn

  constructor(gl: WebGL2RenderingContext, program: Program, map: Heightmap) {
    this.gl = gl;
    this.program = program;
    this.map = map;
    this.framebuffer = gl.createFramebuffer();
    this.texture = this.make(); // bound until it is wanted
  }

  get bytes(): number {
    return this.wanted ? this.size.width * this.size.height * 8 : 0;
  }

  /** Makes room for the map's matters once `wanted`. */
  want(wanted: boolean): void {
    if (!wanted || this.wanted) return;
    this.wanted = true;
    this.size = matterMapSize(this.map);
    this.gl.deleteTexture(this.texture);
    this.texture = this.make();
  }

  /** What it is drawn from was replaced. */
  outdate(): void {
    this.stale = true;
  }

  /** The ground's shape changed in `rects`. */
  reshape(rects: readonly TerrainRect[]): void {
    if (this.wanted && !this.stale) this.reshaped.push(...rects);
  }

  /** Draws what is wanted and not current, with the textures that `bind` gives the program. */
  update(bind: (program: Program) => void): void {
    const { reshaped } = this;
    if (!this.wanted || !(this.stale || reshaped.length > 0) || !mayDraw(this.program)) return;
    const { width, height } = this.size;
    const parts: MatterPart[] = this.stale
      ? [[0, 0, width, height]]
      : reshaped.map((rect) => matterPart(rect, this.map, this.size));
    this.stale = false;
    reshaped.length = 0;
    this.draw(parts, bind);
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.texture);
  }

  private draw(parts: readonly MatterPart[], bind: (program: Program) => void): void {
    const { gl, program, size } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, size.width, size.height);
    for (const off of [gl.DEPTH_TEST, gl.BLEND, gl.CULL_FACE]) gl.disable(off);
    gl.useProgram(program.program);
    bind(program);
    gl.enable(gl.SCISSOR_TEST);
    for (const part of parts) {
      gl.scissor(...part);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // The texture at its size now, its two layers the framebuffer's targets.
  private make(): WebGLTexture {
    const { gl, size } = this;
    const texture = gl.createTexture();
    const array = gl.TEXTURE_2D_ARRAY;
    gl.bindTexture(array, texture);
    gl.texStorage3D(array, 1, gl.RGBA8, size.width, size.height, 2);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(array, filter, gl.LINEAR);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(array, wrap, gl.CLAMP_TO_EDGE);
    const targets = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    targets.forEach((target, layer) => {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, target, texture, 0, layer);
    });
    gl.drawBuffers(targets);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return texture;
  }
}
