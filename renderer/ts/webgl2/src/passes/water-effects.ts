// The foam and spray at the water's surface on WebGL2 (webgpu's passes/water-effects.ts's counterpart).
import { WATER_PARTICLE_FLOATS, type WaterParticles } from "../../../scene/dist/index.js";
import type { Attribute } from "../backend/instances.ts";
import type { Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { WATER_PARTICLE_FRAGMENT, WATER_PARTICLE_VERTEX } from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

export const WATER_EFFECT_PROGRAM: ProgramSpec = {
  sources: [WATER_PARTICLE_VERTEX, WATER_PARTICLE_FRAGMENT],
};

/** water-particles.ts WATER_PARTICLE_FLOATS read as shaders/water-particle.vert's attributes. */
const ATTRIBUTES: readonly Attribute[] = [
  { location: 0, size: 4, offset: 0 }, // position, half width
  { location: 1, size: 4, offset: 16 }, // colour
  { location: 2, size: 1, offset: 32, integer: true }, // shape and how it lies
  { location: 3, size: 3, offset: 36 }, // seed, the axis' x and z
];

export class WaterEffectsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: ATTRIBUTES,
      floats: WATER_PARTICLE_FLOATS,
      vertices: 6,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(particles: WaterParticles): void {
    this.pass.upload(particles.data, particles.count);
  }

  draw(): void {
    this.pass.draw();
  }
}
