// Discs on the ground on WebGL2 (webgpu's passes/selection.ts and
// blob-shadows.ts's counterparts): a ring per selected unit and a blob shadow
// per mobile unit drawn as its model, from the frame's discs (discs.ts).
import { BLOB_FLOATS, type Discs, RING, RING_FLOATS } from "../../../scene/dist/index.js";
import { vec4Attributes } from "../backend/instances.ts";
import { STATES } from "../backend/state.ts";
import { BLOB_FRAGMENT, BLOB_VERTEX, RING_FRAGMENT, RING_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export class DiscsGl {
  private readonly rings: InstancedPass;
  private readonly blobs: InstancedPass;

  constructor(gl: WebGL2RenderingContext) {
    const spec = { attributes: vec4Attributes(0, 1) };
    this.rings = new InstancedPass(gl, {
      ...spec,
      sources: [RING_VERTEX, RING_FRAGMENT],
      samplers: ["heights", "teams"],
      floats: RING_FLOATS,
      vertices: RING.segments * 6,
      state: STATES.rings,
    });
    this.blobs = new InstancedPass(gl, {
      ...spec,
      sources: [BLOB_VERTEX, BLOB_FRAGMENT],
      samplers: ["heights"],
      floats: BLOB_FLOATS,
      vertices: 6,
      state: STATES.shadows,
    });
  }

  get instanceBytes(): number {
    return this.rings.bytes + this.blobs.bytes;
  }

  upload(rings: Discs, blobs: Discs): void {
    this.rings.upload(rings.data, rings.count);
    this.blobs.upload(blobs.data, blobs.count);
  }

  drawRings(heights: WebGLTexture, teams: WebGLTexture): void {
    this.rings.bind("heights", heights).bind("teams", teams).draw();
  }

  drawBlobs(heights: WebGLTexture): void {
    this.blobs.bind("heights", heights).draw();
  }
}
