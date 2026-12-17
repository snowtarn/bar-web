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
  type UnitBatches,
} from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { GlSamplers } from "../backend/samplers.ts";
import { STATES } from "../backend/state.ts";
import { BAR_FRAGMENT, BAR_VERTEX, ICON_FRAGMENT, ICON_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export class BarsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext) {
    this.pass = new InstancedPass(gl, {
      sources: [BAR_VERTEX, BAR_FRAGMENT],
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

export class IconsGl {
  /** Bytes of the atlas (its mip levels a third more). */
  readonly bytes = Math.round((ATLAS_SIZE * ATLAS_SIZE * 4 * 4) / 3);
  private readonly gl: WebGL2RenderingContext;
  private readonly atlas: WebGLTexture;
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.atlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texStorage2D(gl.TEXTURE_2D, ATLAS_LEVELS, gl.RGBA8, ATLAS_SIZE, ATLAS_SIZE);
    this.pass = new InstancedPass(gl, {
      sources: [ICON_VERTEX, ICON_FRAGMENT],
      samplers: ["teams", "atlas"],
      attributes: vec4Attributes(0, 2),
      floats: ICON_FLOATS,
      vertices: 6,
      state: STATES.overlayBlended,
    });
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
    return this.pass.bytes;
  }

  upload(units: UnitBatches): void {
    this.pass.upload(units.icons, units.iconCount);
  }

  draw(teams: WebGLTexture, samplers: GlSamplers): void {
    this.pass.bind("teams", teams).bind("atlas", this.atlas, samplers.icon).draw();
  }
}
