// Scorch marks on WebGL2 (webgpu's passes/craters.ts): BAR's decal atlas once
// the page has read it, and the frame's craters as instances (five vec4s each),
// uploaded when they changed.
import { CRATER_FLOATS, type Craters, type TextureData } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import type { GlSamplers } from "../backend/samplers.ts";
import { STATES } from "../backend/state.ts";
import { type GlCaps, uploadTexture } from "../backend/textures.ts";
import { CRATER_FRAGMENT, CRATER_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

/** Vertices of a crater: GRID × GRID cells of two triangles (crater.vert). */
const VERTICES = 8 * 8 * 6;

export const CRATER_PROGRAM: ProgramSpec = {
  sources: [CRATER_VERTEX, CRATER_FRAGMENT],
  samplers: ["heights", "atlas", "normals"],
};

export class CratersGl {
  private readonly gl: WebGL2RenderingContext;
  private readonly pass: InstancedPass;
  private atlas: WebGLTexture[] = [];
  private builds = -1;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.gl = gl;
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 5),
      floats: CRATER_FLOATS,
      vertices: VERTICES,
      state: STATES.craters,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  /** Draws the craters with these atlases (colour, normals) from now on. */
  setAtlas(caps: GlCaps, colour: TextureData, normals: TextureData): void {
    for (const texture of this.atlas) this.gl.deleteTexture(texture);
    this.atlas = [uploadTexture(this.gl, caps, colour), uploadTexture(this.gl, caps, normals)];
  }

  upload(craters: Craters): void {
    if (craters.builds === this.builds) return;
    const first = craters.changedSince(this.builds);
    this.builds = craters.builds;
    this.pass.upload(craters.data, craters.count, first);
  }

  draw(heights: WebGLTexture, samplers: GlSamplers): void {
    const [colour, normals] = this.atlas;
    if (!colour || !normals) return;
    this.pass
      .bind("heights", heights)
      .bind("atlas", colour, samplers.map)
      .bind("normals", normals, samplers.map)
      .draw();
  }
}
