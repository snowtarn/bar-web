// The piece palette on WebGL2 (webgpu's passes/palette.ts's counterpart): the palette
// store's pages as rows of an RGBA32F texture (palette-layout.ts), written as
// their pages change; a new texture when the store grew.
import type { PaletteStore } from "../../../scene/dist/index.js";
import { dataTexture, writeRows } from "../backend/textures.ts";
import { PALETTE_WIDTH, paletteRows, rowsOf } from "./palette-layout.ts";

export class PalettesGl {
  readonly uploads = { bytes: 0, calls: 0 };
  private readonly gl: WebGL2RenderingContext;
  private gpu: WebGLTexture;
  private rows: number;
  private store: PaletteStore | null = null;
  private readonly span: [number, number] = [0, 0];

  constructor(gl: WebGL2RenderingContext, palette: PaletteStore) {
    this.gl = gl;
    this.rows = paletteRows(palette.capacity);
    this.gpu = dataTexture(gl, 4, PALETTE_WIDTH, this.rows);
  }

  get texture(): WebGLTexture {
    return this.gpu;
  }

  get bytes(): number {
    return PALETTE_WIDTH * this.rows * 16;
  }

  /** The changed pages, as whole rows; everything into a new texture when the store grew. */
  upload(palette: PaletteStore): void {
    const { gl } = this;
    if (palette.grown) {
      gl.deleteTexture(this.gpu);
      this.rows = paletteRows(palette.capacity);
      this.gpu = dataTexture(gl, 4, PALETTE_WIDTH, this.rows);
      palette.grown = false;
      palette.touch(0, palette.used);
    }
    this.store = palette;
    palette.takeDirty(this.writePages);
  }

  // The rows holding pieces first .. first + count (kept: no closure made per frame).
  private readonly writePages = (first: number, count: number): void => {
    const data = this.store?.data;
    if (!data) return;
    const [row, rows] = rowsOf(first, count, this.span);
    writeRows(this.gl, this.gpu, 4, PALETTE_WIDTH, row, rows, data, row * PALETTE_WIDTH * 4);
    this.uploads.bytes += rows * PALETTE_WIDTH * 16;
    this.uploads.calls++;
  };
}
