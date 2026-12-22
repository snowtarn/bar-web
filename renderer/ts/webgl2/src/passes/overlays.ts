// Health bars and unit icons on WebGL2 (webgpu's passes/frame-passes.ts's bar pipeline and
// webgpu's passes/icons.ts's counterparts): instances from UnitBatches's bars and icons, the
// icons' atlas (icon-atlas.ts lays it out) an RGBA8 texture written cell by cell.
import {
  ATLAS_LEVELS,
  ATLAS_SIZE,
  BAR_FLOATS,
  BAR_VERTICES,
  CELL,
  cellLevels,
  cellOrigin,
  ICON_FLOATS,
  type OrderPictures,
  type UnitBatches,
  type UnitMarks,
} from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import type { GlSamplers } from "../backend/samplers.ts";
import { STATES } from "../backend/state.ts";
import { BAR_FRAGMENT, BAR_VERTEX, ICON_FRAGMENT, ICON_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass, type InstancedPassSpec } from "./instanced-pass.ts";

export const BAR_PROGRAM: ProgramSpec = {
  sources: [BAR_VERTEX, BAR_FRAGMENT],
};

export class BarsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 2),
      floats: BAR_FLOATS,
      vertices: BAR_VERTICES,
      state: STATES.overlay,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(units: UnitBatches): void {
    this.pass.upload(units.bars, units.barCount);
  }

  draw(): void {
    this.pass.draw();
  }
}

export const ICON_PROGRAM: ProgramSpec = {
  sources: [ICON_VERTEX, ICON_FRAGMENT],
  samplers: ["teams", "atlas"],
};

export class IconsGl {
  /** Bytes of the atlas (its mip levels a third more). */
  readonly bytes = Math.round((ATLAS_SIZE * ATLAS_SIZE * 4 * 4) / 3);
  private readonly gl: WebGL2RenderingContext;
  private readonly atlas: WebGLTexture;
  private readonly pass: InstancedPass;
  private readonly marks: InstancedPass; // the small pictures over units (unit-marks.ts)
  private readonly pictures: InstancedPass; // the orders' (order-pictures.ts)

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.gl = gl;
    this.atlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texStorage2D(gl.TEXTURE_2D, ATLAS_LEVELS, gl.RGBA8, ATLAS_SIZE, ATLAS_SIZE);
    const spec: InstancedPassSpec = {
      attributes: vec4Attributes(0, 2),
      floats: ICON_FLOATS,
      vertices: 6,
      state: STATES.overlayBlended,
    };
    this.pass = new InstancedPass(gl, program, spec);
    this.marks = new InstancedPass(gl, program, spec);
    this.pictures = new InstancedPass(gl, program, spec);
  }

  /** Writes one icon's pixels (CELL × CELL RGBA8) into its cell of the atlas, every mip level. */
  setCell(cell: number, pixels: Uint8Array): void {
    const { gl } = this;
    const [x, y] = cellOrigin(cell);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    cellLevels(pixels).forEach((level, i) => {
      const side = CELL >> i;
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        i,
        x >> i,
        y >> i,
        side,
        side,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        level,
      );
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes + this.marks.bytes + this.pictures.bytes;
  }

  upload(units: UnitBatches, marks: UnitMarks, pictures: OrderPictures): void {
    this.pass.upload(units.icons, units.iconCount);
    this.marks.upload(marks.data, marks.count);
    this.pictures.upload(pictures.data, pictures.count);
  }

  draw(teams: WebGLTexture, samplers: GlSamplers): void {
    for (const pass of [this.pass, this.marks]) this.drawPass(pass, teams, samplers);
  }

  drawPictures(teams: WebGLTexture, samplers: GlSamplers): void {
    this.drawPass(this.pictures, teams, samplers);
  }

  private drawPass(pass: InstancedPass, teams: WebGLTexture, samplers: GlSamplers): void {
    pass.bind("teams", teams).bind("atlas", this.atlas, samplers.icon).draw();
  }
}
