// Ground plates on WebGL2 (webgpu's passes/ground-plates.ts): BAR's atlas once the page has read
// it, and the frame's plates as instances (three vec4s each).
import {
  BUILDING_PLATE_CELLS,
  type Discs,
  PLATE_FLOATS,
  type TextureData,
} from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import type { GlSamplers } from "../backend/samplers.ts";
import { STATES } from "../backend/state.ts";
import { type GlCaps, uploadTexture } from "../backend/textures.ts";
import { GROUND_PLATE_FRAGMENT, GROUND_PLATE_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const GROUND_PLATE_PROGRAM: ProgramSpec = {
  sources: [GROUND_PLATE_VERTEX, GROUND_PLATE_FRAGMENT],
  samplers: ["heights", "atlas"],
};

export class GroundPlatesGl {
  private readonly gl: WebGL2RenderingContext;
  private readonly pass: InstancedPass;
  private atlas: WebGLTexture | null = null;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.gl = gl;
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 3),
      floats: PLATE_FLOATS,
      vertices: BUILDING_PLATE_CELLS ** 2 * 6,
      state: STATES.shadows,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  /** Draws the plates with this atlas from now on. */
  setAtlas(caps: GlCaps, atlas: TextureData): void {
    this.gl.deleteTexture(this.atlas);
    this.atlas = uploadTexture(this.gl, caps, atlas);
  }

  upload(plates: Discs): void {
    this.pass.upload(plates.data, plates.count);
  }

  draw(heights: WebGLTexture, samplers: GlSamplers): void {
    if (!this.atlas) return;
    this.pass.bind("heights", heights).bind("atlas", this.atlas, samplers.map).draw();
  }
}
