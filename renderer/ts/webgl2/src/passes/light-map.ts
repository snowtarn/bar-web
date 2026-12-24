// The light map on WebGL2 (webgpu's passes/light-map.ts): the lights of shots, beams and
// explosions added up in the two layers of a half-float texture, which the ground and the models read. A context
// that cannot draw into such textures has no lights: the map stays one empty texel.
import { type Frame, LIGHT_FLOATS } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import { bindTexture, type Program, type ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { LIGHT_FRAGMENT, LIGHT_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

const TEXEL_BYTES = 2 * 8;

export const LIGHT_PROGRAM: ProgramSpec = {
  sources: [LIGHT_VERTEX, LIGHT_FRAGMENT],
  looks: true,
};

export class LightMapGl {
  private readonly gl: WebGL2RenderingContext;
  private readonly lights: InstancedPass;
  private readonly framebuffer: WebGLFramebuffer;
  private readonly drawable: boolean;
  private texture: WebGLTexture; // the layers: colours, places
  private side = 1;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.gl = gl;
    this.drawable =
      gl.getExtension("EXT_color_buffer_float") !== null ||
      gl.getExtension("EXT_color_buffer_half_float") !== null;
    this.lights = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 3),
      floats: LIGHT_FLOATS,
      vertices: 6,
      state: STATES.lights,
    });
    this.framebuffer = gl.createFramebuffer();
    this.texture = this.make(1);
  }

  get instanceBytes(): number {
    return this.lights.bytes;
  }

  get bytes(): number {
    return this.side ** 2 * TEXEL_BYTES;
  }

  upload({ lights }: Frame): void {
    if (this.drawable) this.lights.upload(lights.data, lights.count);
  }

  /** Draws the frame's lights into the map, `side` texels a side, cleared first. */
  draw(side: number): void {
    if (!this.drawable) return;
    const { gl } = this;
    if (side !== this.side) this.resize(side);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, side, side);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.lights.draw();
  }

  /** Binds the map to the samplers of `program` (shaders/include/lights-at.glsl). */
  bind(program: Program): void {
    const { gl } = this;
    bindTexture(gl, program, "lightMap", this.texture, null, gl.TEXTURE_2D_ARRAY);
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.texture);
  }

  private resize(side: number): void {
    const { gl } = this;
    gl.deleteTexture(this.texture);
    this.texture = this.make(side);
    this.side = side;
    const targets = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    targets.forEach((target, layer) => {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, target, this.texture, 0, layer);
    });
    gl.drawBuffers(targets);
  }

  private make(side: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA16F, side, side, 2);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, filter, gl.LINEAR);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, wrap, gl.CLAMP_TO_EDGE);
    return texture;
  }
}
