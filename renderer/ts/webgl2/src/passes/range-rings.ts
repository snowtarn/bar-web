// Range rings on WebGL2 (webgpu's passes/range-rings.ts's counterpart): a thin ring per
// range ring the page asked for (range-rings.ts).
import { RANGE_RING, RANGE_RING_FLOATS, type RangeRings } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import { STATES } from "../backend/state.ts";
import { RANGE_RING_FRAGMENT, RANGE_RING_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export class RangeRingsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext) {
    this.pass = new InstancedPass(gl, {
      sources: [RANGE_RING_VERTEX, RANGE_RING_FRAGMENT],
      samplers: ["heights"],
      attributes: vec4Attributes(0, 3),
      floats: RANGE_RING_FLOATS,
      vertices: RANGE_RING.segments * 6,
      state: STATES.rings,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(rings: RangeRings): void {
    this.pass.upload(rings.data, rings.count);
  }

  draw(heights: WebGLTexture): void {
    this.pass.bind("heights", heights).draw();
  }
}
