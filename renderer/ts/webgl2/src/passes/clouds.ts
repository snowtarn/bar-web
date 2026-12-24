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
  SMALL_GROUND_CELLS,
} from "../../../scene/dist/index.js";
import type { Attribute } from "../backend/instances.ts";
import type { Made, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { CLOUD_FRAGMENT, CLOUD_GROUND_VERTEX, CLOUD_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

/** particle-systems.ts PARTICLE_FLOATS read as shaders/cloud.vert's attributes. */
export const CLOUD_ATTRIBUTES: readonly Attribute[] = [
  { location: 0, size: 4, offset: 0 }, // position, half width
  { location: 1, size: 4, offset: 16 }, // colour
  { location: 2, size: 1, offset: 32, integer: true }, // shape
  { location: 3, size: 1, offset: 36 }, // seed
  { location: 4, size: 2, offset: 40 }, // streak (for the looks)
];

const CLOUD_SAMPLERS = ["heights", "mapTexture"];

export const CLOUD_PROGRAMS = {
  clouds: { sources: [CLOUD_VERTEX, CLOUD_FRAGMENT], samplers: CLOUD_SAMPLERS, looks: true },
  groundClouds: {
    sources: [CLOUD_GROUND_VERTEX, CLOUD_FRAGMENT],
    samplers: CLOUD_SAMPLERS,
    looks: true,
  },
} satisfies Record<string, ProgramSpec>;

export class CloudsGl {
  private readonly pass: InstancedPass;
  private readonly groundPass: InstancedPass;
  private readonly smallGroundPass: InstancedPass;
  private readonly inOrder: readonly InstancedPass[];
  private builds = 0;

  constructor(gl: WebGL2RenderingContext, programs: Made<typeof CLOUD_PROGRAMS>) {
    this.pass = new InstancedPass(gl, programs.clouds, {
      attributes: CLOUD_ATTRIBUTES,
      floats: PARTICLE_FLOATS,
      vertices: 6,
      capacity: PARTICLE_CAPACITY,
      state: STATES.glow,
    });
    const onGround = (cells: number) =>
      new InstancedPass(gl, programs.groundClouds, {
        attributes: CLOUD_ATTRIBUTES,
        floats: PARTICLE_FLOATS,
        vertices: 6 * cells * cells,
        capacity: GROUND_CAPACITY,
        state: STATES.glow,
      });
    this.groundPass = onGround(GROUND_CELLS);
    this.smallGroundPass = onGround(SMALL_GROUND_CELLS);
    // those on the ground first: they lie under the others
    this.inOrder = [this.groundPass, this.smallGroundPass, this.pass];
  }

  get instanceBytes(): number {
    return this.pass.bytes + this.groundPass.bytes + this.smallGroundPass.bytes;
  }

  upload(clouds: CloudInstances): void {
    if (clouds.builds === this.builds) return;
    this.builds = clouds.builds;
    this.pass.upload(clouds.data, clouds.count);
    const { ground, smallGround } = clouds;
    this.groundPass.upload(ground.data, ground.count);
    this.smallGroundPass.upload(smallGround.data, smallGround.count);
  }

  // map: the map's picture, whose colour the dust has.
  draw(heights: WebGLTexture, map: WebGLTexture, sampler: WebGLSampler): void {
    for (const pass of this.inOrder)
      pass.bind("heights", heights).bind("mapTexture", map, sampler).draw();
  }
}
