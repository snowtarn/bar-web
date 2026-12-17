// Large explosions and launch clouds on WebGL2 (webgpu's passes/clouds.ts's
// counterpart): the particles clouds.ts works out each frame, as instance
// attributes, premultiplied over what is behind; those on the ground follow
// the terrain (the heights texture).
import {
  type CloudInstances,
  GROUND_CAPACITY,
  GROUND_CELLS,
  PARTICLE_CAPACITY,
  PARTICLE_FLOATS,
} from "../../../scene/dist/index.js";
import type { Attribute } from "../backend/instances.ts";
import { STATES } from "../backend/state.ts";
import { CLOUD_FRAGMENT, CLOUD_GROUND_VERTEX, CLOUD_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

/** particle-systems.ts PARTICLE_FLOATS read as shaders/cloud.vert's attributes. */
export const CLOUD_ATTRIBUTES: readonly Attribute[] = [
  { location: 0, size: 4, offset: 0 }, // position, half width
  { location: 1, size: 4, offset: 16 }, // colour
  { location: 2, size: 1, offset: 32, integer: true }, // shape
  { location: 3, size: 1, offset: 36 }, // seed
];

export class CloudsGl {
  private readonly pass: InstancedPass;
  private readonly groundPass: InstancedPass;
  private builds = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.pass = new InstancedPass(gl, {
      sources: [CLOUD_VERTEX, CLOUD_FRAGMENT],
      attributes: CLOUD_ATTRIBUTES,
      floats: PARTICLE_FLOATS,
      vertices: 6,
      capacity: PARTICLE_CAPACITY,
      state: STATES.glow,
    });
    this.groundPass = new InstancedPass(gl, {
      sources: [CLOUD_GROUND_VERTEX, CLOUD_FRAGMENT],
      samplers: ["heights"],
      attributes: CLOUD_ATTRIBUTES,
      floats: PARTICLE_FLOATS,
      vertices: 6 * GROUND_CELLS * GROUND_CELLS,
      capacity: GROUND_CAPACITY,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes + this.groundPass.bytes;
  }

  upload(clouds: CloudInstances): void {
    if (clouds.builds === this.builds) return;
    this.builds = clouds.builds;
    this.pass.upload(clouds.data, clouds.count);
    this.groundPass.upload(clouds.ground, clouds.groundCount);
  }

  // The particles on the ground first (they lie under the others), then the rest.
  draw(heights: WebGLTexture): void {
    this.groundPass.bind("heights", heights).draw();
    this.pass.draw();
  }
}
