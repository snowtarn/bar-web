// The copy of the picture drawn before the water that the water reads what is
// below it from (shaders/water.frag, FX_WATER_REFRACTION; webgpu's passes/refraction.ts):
// a texture of the picture's size, made when first needed and again when the size changes.

export class RefractionGl {
  private readonly gl: WebGL2RenderingContext;
  private readonly framebuffer: WebGLFramebuffer;
  private copy: WebGLTexture | null = null;
  private width = 0;
  private height = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.framebuffer = gl.createFramebuffer();
  }

  /** The last copy taken (null: none yet). */
  get texture(): WebGLTexture | null {
    return this.copy;
  }

  /** Bytes the copy takes. */
  get bytes(): number {
    return this.width * this.height * 4;
  }

  /** Copies what is drawn so far in `from` (null: the canvas; multisampled: resolved), which stays bound. */
  take(from: WebGLFramebuffer | null, width: number, height: number): void {
    const { gl } = this;
    this.fit(width, height);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, from);
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.copy);
  }

  private fit(width: number, height: number): void {
    if (this.width === width && this.height === height) return;
    const { gl } = this;
    gl.deleteTexture(this.copy);
    this.copy = gl.createTexture();
    this.width = width;
    this.height = height;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.copy);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.copy, 0);
  }
}
