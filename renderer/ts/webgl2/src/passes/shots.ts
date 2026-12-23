// Shots, effects and nano streams on WebGL2 (shots.ts and
// webgpu's passes/build.ts's counterparts). The projectile slots and the latest events
// come decoded from the frame builder (shot-instances.ts); a read writes only
// the slots that changed and its events into a ring of EFFECT_CAPACITY
// effects, as on WebGPU. The weapons' looks are a table texture; shots out
// of the view's sight are not drawn (the view's grid texture).
import {
  type BuildStreams,
  EFFECT_CAPACITY,
  EFFECT_FLOATS,
  type EffectInstances,
  PROJECTILE_FLOATS,
  type ProjectileInstances,
  STREAM_FLOATS,
  STREAM_PARTICLES,
  TRAIL_CAPACITY,
  TRAIL_FLOATS,
  type TrailInstances,
  WEAPON_FLOATS,
} from "../../../scene/dist/index.js";
import { type Attribute, vec4Attributes } from "../backend/instances.ts";
import type { Made, Program, ProgramSpec } from "../backend/program.ts";
import { STATES } from "../backend/state.ts";
import { TableTexture } from "../backend/tables.ts";
import {
  BUILD_VERTEX,
  EFFECT_VERTEX,
  GLOW_FRAGMENT,
  PROJECTILE_VERTEX,
  TRAIL_VERTEX,
} from "../shaders/glsl.ts";
import { InstancedPass } from "./instanced-pass.ts";

/** shot-instances.ts PROJECTILE_FLOATS read as shaders/projectile.vert's attributes. */
export const PROJECTILE_ATTRIBUTES: readonly Attribute[] = [
  { location: 0, size: 4, offset: 0 }, // position, frame
  { location: 1, size: 4, offset: 16 }, // velocity, born
  { location: 2, size: 3, offset: 32 }, // acceleration
  { location: 3, size: 1, offset: 44, integer: true }, // kind | weapon << 16
];

/** shot-instances.ts EFFECT_FLOATS read as shaders/effect.vert's attributes. */
export const EFFECT_ATTRIBUTES: readonly Attribute[] = [
  { location: 0, size: 4, offset: 0 }, // position, frame
  { location: 1, size: 4, offset: 16 }, // end, radius
  { location: 2, size: 3, offset: 32, integer: true }, // type, kind, weapon
  { location: 3, size: 1, offset: 44 }, // duration
];

/** smoke-trails.ts TRAIL_FLOATS read as shaders/trail.vert's attributes. */
const TRAIL_ATTRIBUTES: readonly Attribute[] = [
  { location: 0, size: 4, offset: 0 }, // from, frame laid
  { location: 1, size: 3, offset: 16 }, // to
  { location: 2, size: 1, offset: 28, integer: true }, // flags | weapon << 16
];

/** Weapons a table of `floats` floats holds, as WGSL's arrayLength(&weapons) / 4 (at least 1). */
export function weaponCount(floats: number): number {
  return Math.max(1, Math.floor(floats / WEAPON_FLOATS));
}

const SHOT_SAMPLERS = ["weapons", "viewGrid"];

export const SHOT_PROGRAMS = {
  projectiles: { sources: [PROJECTILE_VERTEX, GLOW_FRAGMENT], samplers: SHOT_SAMPLERS },
  effects: { sources: [EFFECT_VERTEX, GLOW_FRAGMENT], samplers: SHOT_SAMPLERS },
  trails: { sources: [TRAIL_VERTEX, GLOW_FRAGMENT], samplers: SHOT_SAMPLERS },
} satisfies Record<string, ProgramSpec>;

export class ShotsGl {
  private readonly gl: WebGL2RenderingContext;
  private readonly projectiles: InstancedPass;
  private readonly effects: InstancedPass;
  private readonly trails: InstancedPass;
  private readonly weapons: TableTexture;
  private readonly weaponCounts: (WebGLUniformLocation | null)[];
  private weaponsHeld = 1; // the most weapons the table has had (WebGPU's buffer only grows)
  private effectsDrawn = 0;
  private trailsDrawn = 0;
  private trailReads = 0;
  private slots = 0;
  private projectileReads = 0;
  private effectReads = 0;

  constructor(gl: WebGL2RenderingContext, programs: Made<typeof SHOT_PROGRAMS>) {
    this.gl = gl;
    this.projectiles = new InstancedPass(gl, programs.projectiles, {
      attributes: PROJECTILE_ATTRIBUTES,
      floats: PROJECTILE_FLOATS,
      vertices: 12,
      state: STATES.glow,
    });
    this.effects = new InstancedPass(gl, programs.effects, {
      attributes: EFFECT_ATTRIBUTES,
      floats: EFFECT_FLOATS,
      vertices: 6,
      capacity: EFFECT_CAPACITY,
      state: STATES.glow,
    });
    this.trails = new InstancedPass(gl, programs.trails, {
      attributes: TRAIL_ATTRIBUTES,
      floats: TRAIL_FLOATS,
      vertices: 6,
      capacity: TRAIL_CAPACITY,
      state: STATES.glow,
    });
    this.weapons = new TableTexture(gl, WEAPON_FLOATS / 4);
    const passes = [this.projectiles, this.effects, this.trails];
    this.weaponCounts = passes.map((p) => p.uniform("weaponCount"));
  }

  get instanceBytes(): number {
    return this.projectiles.bytes + this.effects.bytes + this.trails.bytes;
  }

  /** Colour and sizes per weapon definition (tables.ts weaponData). */
  setWeapons(data: Float32Array): void {
    this.weapons.set(data);
    this.weaponsHeld = Math.max(this.weaponsHeld, weaponCount(data.length));
  }

  /**
   * What a new read changed: the projectile slots, its events after the ones
   * uploaded, and the pieces of trail laid since the last upload.
   */
  upload(projectiles: ProjectileInstances, effects: EffectInstances, trails: TrailInstances): void {
    if (projectiles.reads !== this.projectileReads) this.uploadProjectiles(projectiles);
    if (effects.reads !== this.effectReads) this.uploadEffects(effects);
    if (trails.reads !== this.trailReads) this.uploadTrails(trails);
  }

  // Smoke first (it hides what is behind), then the flames and effects added over it.
  draw(viewGrid: WebGLTexture): void {
    if (this.trailsDrawn > 0) this.prepare(this.trails, 2, viewGrid).draw(this.trailsDrawn);
    this.prepare(this.projectiles, 0, viewGrid).draw(this.slots);
    this.prepare(this.effects, 1, viewGrid).draw(this.effectsDrawn);
  }

  // The pass (k: its weapon count's location) with the weapons and the grid bound.
  private prepare(pass: InstancedPass, k: number, viewGrid: WebGLTexture): InstancedPass {
    this.gl.useProgram(pass.program.program);
    this.gl.uniform1i(this.weaponCounts[k] ?? null, this.weaponsHeld);
    return pass.bind("weapons", this.weapons.texture).bind("viewGrid", viewGrid);
  }

  private uploadProjectiles(instances: ProjectileInstances): void {
    this.projectileReads = instances.reads;
    const first = instances.firstChanged * PROJECTILE_FLOATS;
    const end = instances.endChanged * PROJECTILE_FLOATS;
    this.projectiles.instances.writeRange(instances.data, first, end - first);
    this.slots = instances.slots;
  }

  private uploadEffects(effects: EffectInstances): void {
    this.effectReads = effects.reads;
    for (let r = 0; r < effects.runCount; r++) {
      const at = (effects.runs[r * 3 + 1] as number) * EFFECT_FLOATS;
      const length = (effects.runs[r * 3 + 2] as number) * EFFECT_FLOATS;
      this.effects.instances.writeRange(effects.data, at, length, at);
    }
    this.effectsDrawn = effects.drawn;
  }

  private uploadTrails(trails: TrailInstances): void {
    this.trailReads = trails.reads;
    for (let r = 0; r < trails.runCount; r++) {
      const at = (trails.runs[r * 2] as number) * TRAIL_FLOATS;
      const length = (trails.runs[r * 2 + 1] as number) * TRAIL_FLOATS;
      this.trails.instances.writeRange(trails.data, at, length, at);
    }
    this.trailsDrawn = trails.drawn;
  }
}

export const BUILD_PROGRAM: ProgramSpec = {
  sources: [BUILD_VERTEX, GLOW_FRAGMENT],
  samplers: ["teams"],
};

export class BuildsGl {
  private readonly pass: InstancedPass;

  constructor(gl: WebGL2RenderingContext, program: Program) {
    this.pass = new InstancedPass(gl, program, {
      attributes: vec4Attributes(0, 3),
      floats: STREAM_FLOATS,
      vertices: 6,
      divisor: STREAM_PARTICLES,
      state: STATES.glow,
    });
  }

  get instanceBytes(): number {
    return this.pass.bytes;
  }

  upload(streams: BuildStreams): void {
    this.pass.upload(streams.data, streams.count);
  }

  draw(teams: WebGLTexture): void {
    this.pass.bind("teams", teams).draw();
  }
}
