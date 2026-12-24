// The dirty soil at the walls of buildings on WebGL2 (webgpu's passes/ground-contacts.ts): the scene's
// contacts as instances, and as a table too, where each finds its neighbours.
import { CONTACT_FLOATS, type Discs, PLATE_CELLS } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import type { GlSamplers } from "../backend/samplers.ts";
import { STATES } from "../backend/state.ts";
import { TableTexture } from "../backend/tables.ts";
import { GROUND_CONTACT_FRAGMENT, GROUND_CONTACT_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const GROUND_CONTACT_PROGRAM: ProgramSpec = {
  sources: [GROUND_CONTACT_VERTEX, GROUND_CONTACT_FRAGMENT],
  samplers: ["heights", "contacts", "groundPicture"],
  looks: "only",
};

export class GroundContactsGl {
  private readonly pass: InstancedPass;
  private readonly table: TableTexture;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.table = new TableTexture(gl);
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 2),
      floats: CONTACT_FLOATS,
      vertices: PLATE_CELLS ** 2 * 6,
      state: STATES.scaled,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload({ data, count }: Discs): void {
    this.pass.upload(data, count);
    if (count > 0) this.table.set(data.subarray(0, count * CONTACT_FLOATS));
  }

  /** Draws them, the soil's colour taken from the map's `picture`. */
  draw(heights: WebGLTexture, picture: WebGLTexture, samplers: GlSamplers): void {
    this.pass
      .bind("heights", heights)
      .bind("contacts", this.table.texture)
      .bind("groundPicture", picture, samplers.map)
      .draw();
  }
}
