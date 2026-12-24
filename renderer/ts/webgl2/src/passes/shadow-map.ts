// The shadow map on WebGL2 (webgpu's passes/shadow-map.ts): a depth texture read with a
// comparison, and the framebuffer it is drawn through. Soft shadows read its depths as they are
// besides, and what they are around each place (shadow-range.ts).
import { bindTexture, type Made, type Program } from "../backend/program.ts";
import { type SHADOW_RANGE_PROGRAMS, ShadowRangeGl } from "./shadow-range.ts";

export class ShadowMapGl {
  private texture: WebGLTexture; // bound while no shadow map is drawn, too (one texel)
  private readonly gl: WebGL2RenderingContext;
  private readonly framebuffer: WebGLFramebuffer;
  private readonly range: ShadowRangeGl;
  private readonly nearest: WebGLSampler;
  private side = 1;

  constructor(gl: WebGL2RenderingContext, programs: Made<typeof SHADOW_RANGE_PROGRAMS>) {
    this.gl = gl;
    this.framebuffer = gl.createFramebuffer();
    this.texture = this.make(1);
    this.range = new ShadowRangeGl(gl, programs);
    this.nearest = gl.createSampler();
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.samplerParameteri(this.nearest, filter, gl.NEAREST);
  }

  get bytes(): number {
    return this.side ** 2 * 2 + this.range.bytes;
  }

  /** Room for a map `size` texels a side (0: none), read with `soft` edges or not. */
  fit(size: number, soft: boolean): void {
    this.range.fit(soft ? size : 0);
    const side = Math.max(size, 1);
    if (side === this.side) return;
    this.gl.deleteTexture(this.texture);
    this.texture = this.make(side);
    this.side = side;
  }

  /** What is drawn from now on is drawn into the map, cleared first. */
  begin(): void {
    const { gl, side } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, side, side);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  /** What soft shadows read beside the map, once it is drawn. */
  drawRange(): void {
    this.range.draw(this.texture, this.nearest);
  }

  /** Binds it to the samplers of `program` (shaders/include/sunlight.glsl). */
  bind(program: Program): void {
    const { gl } = this;
    bindTexture(gl, program, "shadowMap", this.texture);
    if (!program.looks) return;
    bindTexture(gl, program, "shadowDepths", this.texture, this.nearest);
    bindTexture(gl, program, "shadowRange", this.range.texture);
  }

  dispose(): void {
    this.range.dispose();
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.texture);
  }

  private make(side: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindSampler(0, null);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, side, side);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return texture;
  }
}
