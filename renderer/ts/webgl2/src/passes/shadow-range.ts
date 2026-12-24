// The least and greatest depth around each place of the shadow map (webgpu's passes/shadow-range.ts),
// which soft shadows read before the map itself, and the two passes that find them. The map's depths
// are of 16 bits, so whole numbers of 16 bits hold them exactly, and any context can draw into those.
import { SHADOW_TILE } from "../../../scene/dist/index.js";
import { mayDraw } from "../backend/first-draws.ts";
import { bindTexture, type Made, type Program, type ProgramSpec } from "../backend/program.ts";
import { applyState, STATES } from "../backend/state.ts";
import {
  FULL_SCREEN_VERTEX,
  SHADOW_AROUND_FRAGMENT,
  SHADOW_TILE_FRAGMENT,
} from "../shaders/glsl.ts";

const TEXEL_BYTES = 4;
/** What makes every place be looked at closely. */
const ANY = new Uint32Array([0, 0xffff, 0, 0]);

export const SHADOW_RANGE_PROGRAMS = {
  shadowTiles: {
    sources: [FULL_SCREEN_VERTEX, SHADOW_TILE_FRAGMENT],
    samplers: ["shadowDepths"],
    looks: "only",
  },
  shadowRange: {
    sources: [FULL_SCREEN_VERTEX, SHADOW_AROUND_FRAGMENT],
    samplers: ["tiles"],
    looks: "only",
  },
} satisfies Record<string, ProgramSpec>;

export class ShadowRangeGl {
  /** Bound while it is not drawn, too (one texel). */
  texture: WebGLTexture;
  private readonly gl: WebGL2RenderingContext;
  private readonly programs: Made<typeof SHADOW_RANGE_PROGRAMS>;
  private readonly framebuffer: WebGLFramebuffer;
  private tiles: WebGLTexture;
  private side = 1;

  constructor(gl: WebGL2RenderingContext, programs: Made<typeof SHADOW_RANGE_PROGRAMS>) {
    this.gl = gl;
    this.programs = programs;
    this.framebuffer = gl.createFramebuffer();
    this.tiles = this.make(1);
    this.texture = this.make(1);
  }

  get bytes(): number {
    return 2 * this.side ** 2 * TEXEL_BYTES;
  }

  /** Room for that of a map `size` texels a side (0: none is drawn). */
  fit(size: number): void {
    const side = Math.max(size / SHADOW_TILE, 1);
    if (side === this.side) return;
    this.deleteTextures();
    this.tiles = this.make(side);
    this.texture = this.make(side);
    this.side = side;
  }

  /** Finds it for the map drawn, whose depths `nearest` reads as they are. */
  draw(map: WebGLTexture, nearest: WebGLSampler): void {
    const { shadowTiles, shadowRange } = this.programs;
    const both = [mayDraw(shadowTiles), mayDraw(shadowRange)]; // both ask for their turn
    if (both.includes(false)) return;
    this.fill(this.tiles, shadowTiles, "shadowDepths", map, nearest);
    this.fill(this.texture, shadowRange, "tiles", this.tiles, null);
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.deleteTextures();
  }

  private deleteTextures(): void {
    this.gl.deleteTexture(this.tiles);
    this.gl.deleteTexture(this.texture);
  }

  private fill(
    into: WebGLTexture,
    program: Program,
    sampler: string,
    from: WebGLTexture,
    through: WebGLSampler | null,
  ): void {
    const { gl } = this;
    this.target(into);
    gl.viewport(0, 0, this.side, this.side);
    gl.disable(gl.SCISSOR_TEST);
    applyState(gl, STATES.overlay);
    gl.useProgram(program.program);
    bindTexture(gl, program, sampler, from, through);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private target(texture: WebGLTexture): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  }

  private make(side: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG16UI, side, side);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.NEAREST);
    this.target(texture);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearBufferuiv(gl.COLOR, 0, ANY);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return texture;
  }
}
