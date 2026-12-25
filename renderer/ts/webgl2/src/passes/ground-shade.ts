// The shade of the hills on WebGL2 (webgpu's passes/ground-shade.ts): a filtered half-float
// texture, which the ground and the models read.
import { type Frame, GroundShade, type TerrainRect, uploadsOf } from "../../../scene/dist/index.js";
import { bindTexture, type Program } from "../backend/program.ts";

const NO_SHADE = -65504;

export class GroundShadeGl {
  private readonly gl: WebGL2RenderingContext;
  private texture: WebGLTexture;
  private shade: GroundShade | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.texture = this.none();
  }

  get bytes(): number {
    return (this.shade?.tops.length ?? 1) * 2;
  }

  /** Follows the frame's terrain, sun and quality. */
  upload({ groundShaded, heightmap, terrain, uniforms }: Frame): void {
    const current = groundShaded ? this.shade?.sun === uniforms.shadowSun : this.shade === null;
    if (current) {
      for (const r of uploadsOf(this.shade?.update(terrain) ?? [])) this.write(r);
      return;
    }
    this.dispose();
    this.shade = groundShaded ? new GroundShade(heightmap, terrain, uniforms.shadowSun) : null;
    if (this.shade) {
      this.texture = this.make(this.shade.width, this.shade.height);
      this.write(this.shade.all);
    } else this.texture = this.none();
  }

  /** Binds it to the sampler of `program` (shaders/include/ground-shade.glsl). */
  bind(program: Program): void {
    bindTexture(this.gl, program, "groundShade", this.texture);
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
  }

  private write({ x1, z1, x2, z2 }: TerrainRect): void {
    const { gl } = this;
    const { tops, width } = this.shade as GroundShade;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, width);
    this.put(tops, z1 * width + x1, [x1, z1], [x2 - x1 + 1, z2 - z1 + 1]);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
  }

  // Bound while the ground throws no shadow.
  private none(): WebGLTexture {
    const texture = this.make(1, 1);
    this.put(Float32Array.of(NO_SHADE), 0, [0, 0], [1, 1]);
    return texture;
  }

  private put(
    data: Float32Array,
    from: number,
    [x, z]: [number, number],
    [across, rows]: [number, number],
  ): void {
    const { gl } = this;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, z, across, rows, gl.RED, gl.FLOAT, data, from);
  }

  private make(width: number, height: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, width, height);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    return texture;
  }
}
