// Unit and feature models for WebGL2 (webgpu's passes/models.ts's counterpart, the model
// loader's sink): one vertex array per definition and level of detail holding its mesh, textures
// shared by name, a material per three textures (tex1, tex2, the normal map)
// and a surface (feature-surface.ts, the uniform `surface`),
// and the programs for units and for features (FEATURES). WebGL2 has no base
// instance, so each instanced draw points the instance attributes at its first
// instance instead.
import {
  hasHoles,
  INSTANCE_FLOATS,
  type InstanceRanges,
  type LevelMesh,
  type LevelSink,
  MATTE_SURFACE,
  MESH_VERTEX_FLOATS,
  type ModelMesh,
  type ModelSink,
  type ModelStats,
  meshBytes,
  OWN_MODEL,
  Surface,
  solidTexture,
  type TextureData,
  textureBytes,
} from "../../../scene/dist/index.js";
import { mayDraw } from "../backend/first-draws.ts";
import { pointAttributes, vec4Attributes } from "../backend/instances.ts";
import { bindTexture, type Program, type ProgramSpec, uniformOf } from "../backend/program.ts";
import { applyState, STATES } from "../backend/state.ts";
import { type GlCaps, uploadTexture } from "../backend/textures.ts";
import { MODEL_SAMPLERS, type ModelKind, modelSources } from "../shaders/glsl.ts";
import type { GroundShadeGl } from "./ground-shade.ts";
import type { LightMapGl } from "./light-map.ts";
import { noiseTexture } from "./noise.ts";
import type { ShadowMapGl } from "./shadow-map.ts";

// The engine's stand-ins for a texture that cannot be loaded, and a flat normal map (webgpu's passes/models.ts).
const MISSING = [
  solidTexture([255, 0, 0, 255]),
  solidTexture([0, 0, 0, 255]),
  solidTexture([128, 128, 255, 255]),
];
// By Surface: emission, metalness, roughness, 1 if used in tex2's place.
const SURFACES = [Float32Array.of(0, 0, 0, 0), Float32Array.of(...MATTE_SURFACE, 1)];

const VERTEX_BYTES = MESH_VERTEX_FLOATS * 4;
const INSTANCE_BYTES = INSTANCE_FLOATS * 4;
/** place, turn, extra (shaders/model.vert, locations 4 to 6). */
const MODEL_INSTANCE = vec4Attributes(4, 3);

interface GlModel {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[]; // vertices, indices
  bytes: number;
  indexType: number;
  indexCount: number;
  material: number;
}

interface GlTexture {
  texture: WebGLTexture;
  bytes: number;
  holes: boolean;
}

interface GlMaterial {
  keys: (string | null)[]; // tex1, tex2, normal map: looked up when bound
  surface: Surface;
}

/** What a model draw reads besides the models: the tables and the instances. */
export interface ModelInputs {
  palette: WebGLTexture;
  teams: WebGLTexture;
  /** null: drawn into the shadow map, which is not read then. */
  shadowMap: ShadowMapGl | null;
  lightMap: LightMapGl;
  hills: GroundShadeGl;
  /** The map's own, from above. */
  mapPicture: WebGLTexture;
  mapSampler: WebGLSampler;
  sampler: WebGLSampler;
  instances: WebGLBuffer;
}

export const MODEL_PROGRAMS = {
  units: { sources: modelSources("units"), samplers: MODEL_SAMPLERS, looks: true },
  wholeUnits: { sources: modelSources("wholeUnits"), samplers: MODEL_SAMPLERS, looks: "only" },
  features: { sources: modelSources("features"), samplers: MODEL_SAMPLERS, looks: true },
  ghosts: { sources: modelSources("ghosts"), samplers: MODEL_SAMPLERS, looks: true },
  unitShadows: { sources: modelSources("unitShadows"), samplers: MODEL_SAMPLERS },
  wholeUnitShadows: {
    sources: modelSources("wholeUnitShadows"),
    samplers: MODEL_SAMPLERS,
    looks: "only",
  },
  wholeUnitDepths: {
    sources: modelSources("wholeUnitDepths"),
    samplers: MODEL_SAMPLERS,
    looks: "only",
  },
  featureShadows: { sources: modelSources("featureShadows"), samplers: MODEL_SAMPLERS },
} satisfies Record<ModelKind, ProgramSpec>;

/** What draws the whole models without holes of a kind, where there are the looks: much cheaper. */
const WHOLE: Partial<Record<ModelKind, ModelKind>> = {
  units: "wholeUnits",
  unitShadows: "wholeUnitShadows",
};

export class ModelsGl implements ModelSink, LevelSink {
  readonly stats: ModelStats & { triangles: number } = {
    triangles: 0,
    models: 0,
    textures: 0,
    materials: 0,
    textureBytes: 0,
    modelBytes: 0,
  };
  private readonly gl: WebGL2RenderingContext;
  private readonly caps: GlCaps;
  private readonly programs: Record<ModelKind, Program>;
  private readonly byDef: (GlModel | undefined)[] = [];
  private readonly levels: (GlModel | undefined)[][] = []; // by definition and level (from 1)
  private readonly textures = new Map<string, GlTexture>();
  private readonly materials: GlMaterial[] = [];
  private readonly materialIds = new Map<string, number>();
  private readonly missing: WebGLTexture[];
  private withDepths: InstanceRanges | null = null; // whose whole models have their depth there already
  private noise: WebGLTexture | null = null; // made for the first draw with looks

  constructor(gl: WebGL2RenderingContext, caps: GlCaps, programs: Record<ModelKind, Program>) {
    this.gl = gl;
    this.caps = caps;
    this.programs = programs;
    this.missing = MISSING.map((t) => uploadTexture(gl, caps, t));
  }

  // A texture set again (the file after its preview) replaces the one before; materials
  // look their textures up by key when bound.
  setTexture(key: string, texture: TextureData): void {
    const old = this.textures.get(key);
    const bytes = textureBytes(texture);
    this.stats.textureBytes += bytes - (old?.bytes ?? 0);
    this.textures.set(key, {
      texture: uploadTexture(this.gl, this.caps, texture),
      bytes,
      holes: hasHoles(texture),
    });
    if (old) this.gl.deleteTexture(old.texture);
    else this.stats.textures++;
  }

  // The material of three textures by key (null, or not set yet: the stand-in until it is)
  // and a surface.
  material(
    tex1: string | null,
    tex2: string | null,
    normals: string | null = null,
    surface: Surface = Surface.textured,
  ): number {
    const keys = [tex1, tex2, normals];
    const key = `${keys.join("\n")}\n${surface}`;
    const known = this.materialIds.get(key);
    if (known !== undefined) return known;
    this.materials.push({ keys, surface });
    this.materialIds.set(key, this.materials.length - 1);
    this.stats.materials++;
    return this.materials.length - 1;
  }

  setModel(def: number, mesh: ModelMesh, material: number): void {
    const known = this.byDef[def];
    if (known) {
      known.material = material;
      return;
    }
    this.byDef[def] = this.upload(mesh, material);
    this.stats.models++;
  }

  setLevel(def: number, level: number, mesh: LevelMesh, material: number): void {
    this.dropLevel(def, level);
    this.levels[def] ??= [];
    (this.levels[def] as GlModel[])[level] = this.upload(mesh, material);
  }

  dropLevel(def: number, level: number): void {
    const known = this.levels[def]?.[level];
    if (!known) return;
    this.gl.deleteVertexArray(known.vao);
    for (const buffer of known.buffers) this.gl.deleteBuffer(buffer);
    this.stats.modelBytes -= known.bytes;
    (this.levels[def] as (GlModel | undefined)[])[level] = undefined;
  }

  has(def: number): boolean {
    return this.byDef[def] !== undefined;
  }

  /**
   * Draws the depth alone of the whole ones of `units`, before anything else in the picture: then only
   * what is in front is shaded, of the ground and of them. Measured on Metal: without this the looks cost
   * much more than with WebGPU. The likely reason: the browser has every WebGL shader write the mask
   * of a multisampled picture's samples, which may keep the GPU from leaving out what is hidden.
   * null: of none in this frame.
   */
  drawDepths(inputs: ModelInputs, units: InstanceRanges | null): void {
    const { gl, programs } = this;
    const program = programs.wholeUnitDepths;
    this.withDepths = null;
    if (!units || !mayDraw(program) || !mayDraw(programs.units) || !this.wholeProgram("units"))
      return;
    this.withDepths = units;
    applyState(gl, STATES.models);
    gl.colorMask(false, false, false, false);
    gl.useProgram(program.program);
    bindTexture(gl, program, "palette", inputs.palette);
    for (let r = 0; r < units.rangeCount; r++) {
      const model = this.modelOf(units, r);
      if (model && this.isWhole(units, r, model)) this.drawRange(model, inputs, units, r);
    }
    gl.colorMask(true, true, true, true);
    gl.bindVertexArray(null);
  }

  /** Draws the instances of `drawn` as `kind`. */
  draw(kind: ModelKind, inputs: ModelInputs, drawn: InstanceRanges): void {
    const { rangeCount } = drawn;
    const any = this.programs[kind];
    if (rangeCount === 0 || !mayDraw(any)) return;
    const whole = this.wholeProgram(kind);
    const { gl } = this;
    applyState(gl, kind === "ghosts" ? STATES.ghosts : STATES.models);
    this.bindFrame(any, inputs);
    const depths = this.withDepths === drawn && kind === "units";
    let program: Program | null = null;
    let material = -1;
    for (let r = 0; r < rangeCount; r++) {
      const model = this.modelOf(drawn, r);
      if (!model) continue;
      const next = whole && this.isWhole(drawn, r, model) ? whole : any;
      if (next !== program || model.material !== material) {
        if (next !== program) gl.useProgram(next.program);
        if (next !== program && depths)
          applyState(gl, next === whole ? STATES.modelsInFront : STATES.models);
        program = next;
        material = model.material;
        this.bindMaterial(program, material, inputs.sampler);
      }
      this.drawRange(model, inputs, drawn, r);
    }
    gl.bindVertexArray(null);
  }

  // The model of range r, if there is anything of it to draw.
  private modelOf({ ranges, levels }: InstanceRanges, r: number): GlModel | null {
    const model = this.modelAt(ranges[r * 3] as number, levels?.[r] ?? OWN_MODEL);
    return model && model.indexCount > 0 ? model : null;
  }

  // Whether the units of range r are wholly shown and their model has no holes.
  private isWhole({ partly }: InstanceRanges, r: number, model: GlModel): boolean {
    return partly?.[r] === 0 && !this.hasHoles(model.material);
  }

  private drawRange(model: GlModel, inputs: ModelInputs, drawn: InstanceRanges, r: number): void {
    const { gl } = this;
    const first = drawn.ranges[r * 3 + 1] as number;
    const count = drawn.ranges[r * 3 + 2] as number;
    gl.bindVertexArray(model.vao);
    pointAttributes(gl, inputs.instances, MODEL_INSTANCE, INSTANCE_BYTES, first);
    gl.drawElementsInstanced(gl.TRIANGLES, model.indexCount, model.indexType, 0, count);
    this.stats.triangles += (count * model.indexCount) / 3;
  }

  // The program for the whole models of a kind, once it may be drawn with.
  private wholeProgram(kind: ModelKind): Program | null {
    const whole = WHOLE[kind];
    return whole && mayDraw(this.programs[whole]) ? this.programs[whole] : null;
  }

  // What a frame's draws share; every model program has its samplers at the same units.
  private bindFrame(program: Program, inputs: ModelInputs): void {
    const { gl } = this;
    bindTexture(gl, program, "palette", inputs.palette);
    bindTexture(gl, program, "teams", inputs.teams);
    inputs.shadowMap?.bind(program);
    inputs.lightMap.bind(program);
    inputs.hills.bind(program);
    if (!program.looks) return;
    this.noise ??= noiseTexture(gl);
    bindTexture(gl, program, "groundPicture", inputs.mapPicture, inputs.mapSampler);
    bindTexture(gl, program, "noiseVolume", this.noise, null, gl.TEXTURE_3D);
  }

  // Whether the second texture of a material has holes; the stand-in has none.
  private hasHoles(material: number): boolean {
    const [, tex2] = (this.materials[material] as GlMaterial).keys;
    return this.textures.get(tex2 ?? "")?.holes ?? false;
  }

  private bindMaterial(program: Program, material: number, sampler: WebGLSampler): void {
    const { keys, surface } = this.materials[material] as GlMaterial;
    const [tex1, tex2, normals] = keys.map(
      (k, i) => this.textures.get(k ?? "")?.texture ?? (this.missing[i] as WebGLTexture),
    );
    this.gl.uniform4fv(uniformOf(this.gl, program, "surface"), SURFACES[surface] as Float32Array);
    bindTexture(this.gl, program, "tex1", tex1 as WebGLTexture, sampler);
    bindTexture(this.gl, program, "tex2", tex2 as WebGLTexture, sampler);
    bindTexture(this.gl, program, "normalTex", normals as WebGLTexture, sampler);
  }

  private modelAt(def: number, level: number): GlModel | undefined {
    return level === OWN_MODEL ? this.byDef[def] : this.levels[def]?.[level];
  }

  private upload(mesh: LevelMesh, material: number): GlModel {
    const { gl } = this;
    const bytes = meshBytes(mesh);
    this.stats.modelBytes += bytes;
    const buffers = [gl.createBuffer(), gl.createBuffer()] as [WebGLBuffer, WebGLBuffer];
    return {
      vao: this.vertexArray(mesh, buffers),
      buffers,
      bytes,
      indexType: mesh.indices instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
      indexCount: mesh.indices.length,
      material,
    };
  }

  private vertexArray(
    mesh: LevelMesh,
    [vertices, indices]: [WebGLBuffer, WebGLBuffer],
  ): WebGLVertexArrayObject {
    const { gl } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, VERTEX_BYTES, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, VERTEX_BYTES, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, VERTEX_BYTES, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_INT, VERTEX_BYTES, 32); // the vertex's piece
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    for (const { location } of MODEL_INSTANCE) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribDivisor(location, 1);
    }
    gl.bindVertexArray(null);
    return vao;
  }
}
