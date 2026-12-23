// The light map on WebGL2 (webgpu's passes/light-map.ts): the lights of shots, beams and
// explosions added up in two half-float textures, which the ground and the models read. A context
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
};

export class LightMapGl {
  private readonly gl: WebGL2RenderingContext;
  private readonly lights: InstancedPass;
  private readonly framebuffer: WebGLFramebuffer;
  private readonly drawable: boolean;
  private colours: WebGLTexture;
  private places: WebGLTexture;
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
    this.colours = this.texture(1);
    this.places = this.texture(1);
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
    bindTexture(this.gl, program, "lightColours", this.colours);
    bindTexture(this.gl, program, "lightPlaces", this.places);
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.colours);
    this.gl.deleteTexture(this.places);
  }

  private resize(side: number): void {
    const { gl } = this;
    gl.deleteTexture(this.colours);
    gl.deleteTexture(this.places);
    this.colours = this.texture(side);
    this.places = this.texture(side);
    this.side = side;
    const targets = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    [this.colours, this.places].forEach((texture, i) => {
      const target = targets[i] as number;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, target, gl.TEXTURE_2D, texture, 0);
    });
    gl.drawBuffers(targets);
  }

  private texture(side: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, side, side);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    return texture;
  }
}
