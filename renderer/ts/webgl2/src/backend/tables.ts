// Tables WebGPU keeps in storage buffers (team colours, definition sizes,
// weapons) as RGBA32F data textures in rows of TABLE_WIDTH texels: texel t is
// at (t % TABLE_WIDTH, t / TABLE_WIDTH), as the shaders' tableTexel reads it.
// The texture is made again when a table outgrows it.
import { dataTexture, writeRows } from "./textures.ts";

/** Texels a row (shaders/include/shared.glsl TABLE_WIDTH; WebGL2 guarantees 2048 a side). */
export const TABLE_WIDTH = 1024;

/** The rows `texels` texels take: [full rows, texels in the last, partial row]. */
export function tableRows(texels: number): [number, number] {
  return [Math.floor(texels / TABLE_WIDTH), texels % TABLE_WIDTH];
}

export class TableTexture {
  /** Texels written by the last set (of 4 floats each). */
  texels = 0;
  private readonly gl: WebGL2RenderingContext;
  private rows = 0;
  private gpu: WebGLTexture;

  constructor(gl: WebGL2RenderingContext, texels = 1) {
    this.gl = gl;
    this.gpu = this.make(texels);
  }

  get texture(): WebGLTexture {
    return this.gpu;
  }

  /** Writes the table (4 floats a texel), growing the texture if it has to. */
  set(data: Float32Array): void {
    const texels = Math.floor(data.length / 4);
    if (Math.ceil(texels / TABLE_WIDTH) > this.rows) {
      this.gl.deleteTexture(this.gpu);
      this.gpu = this.make(texels);
    }
    const [full, rest] = tableRows(texels);
    if (full > 0) writeRows(this.gl, this.gpu, 4, TABLE_WIDTH, 0, full, data, 0);
    if (rest > 0) writeRows(this.gl, this.gpu, 4, rest, full, 1, data, full * TABLE_WIDTH * 4);
    this.texels = texels;
  }

  private make(texels: number): WebGLTexture {
    this.rows = Math.max(1, Math.ceil(texels / TABLE_WIDTH));
    return dataTexture(this.gl, 4, TABLE_WIDTH, this.rows);
  }
}
