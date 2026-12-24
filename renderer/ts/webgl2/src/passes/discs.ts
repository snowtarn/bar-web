// Shapes on the ground on WebGL2 (webgpu's passes/selection.ts and
// shadow-shapes.ts's counterparts): a ring per selected unit and, where no shadow
// map is drawn, a shadow per unit drawn as its model, from the frame's discs (discs.ts).
import {
  type Discs,
  RING,
  RING_FLOATS,
  SHADOW_SHAPE_CELLS,
  SHADOW_SHAPE_FLOATS,
} from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import type { Made, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import {
  RING_FRAGMENT,
  RING_VERTEX,
  SHADOW_SHAPE_FRAGMENT,
  SHADOW_SHAPE_VERTEX,
} from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const DISC_PROGRAMS = {
  rings: { sources: [RING_VERTEX, RING_FRAGMENT], samplers: ["heights", "teams"] },
  shadowShapes: {
    sources: [SHADOW_SHAPE_VERTEX, SHADOW_SHAPE_FRAGMENT],
    samplers: ["heights"],
    looks: true,
  },
} satisfies Record<string, ProgramSpec>;

export class DiscsGl {
  private readonly rings: InstancedPass;
  private readonly shadowShapes: InstancedPass;

  constructor(gl: WebGL2RenderingContext, programs: Made<typeof DISC_PROGRAMS>) {
    this.rings = new InstancedPass(gl, programs.rings, {
      attributes: vec4Attributes(0, 1),
      floats: RING_FLOATS,
      vertices: RING.segments * 6,
      state: STATES.rings,
    });
    this.shadowShapes = new InstancedPass(gl, programs.shadowShapes, {
      attributes: vec4Attributes(0, 2),
      floats: SHADOW_SHAPE_FLOATS,
      vertices: SHADOW_SHAPE_CELLS ** 2 * 6,
      state: STATES.shadows,
    });
  }

  get instanceBytes(): number {
    return this.rings.bytes + this.shadowShapes.bytes;
  }

  upload(rings: Discs, shadowShapes: Discs): void {
    this.rings.upload(rings.data, rings.count);
    this.shadowShapes.upload(shadowShapes.data, shadowShapes.count);
  }

  drawRings(heights: WebGLTexture, teams: WebGLTexture): void {
    this.rings.bind("heights", heights).bind("teams", teams).draw();
  }

  /** softShadows: the shapes are the shade of the looks, which their program alone can draw. */
  drawShadowShapes(heights: WebGLTexture, softShadows: boolean): void {
    if (softShadows && !this.shadowShapes.program.looks) return;
    this.shadowShapes.bind("heights", heights).draw();
  }
}
