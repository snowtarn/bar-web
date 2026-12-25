// The ground and the water: the heightmap in an R32F texture (kept current
// with the frame's terrain: the rows of each rectangle changed, and the normals
// around it), the tiles drawn as instances of their level's patch (the
// patches' index buffer shared with the WebGPU renderer's: terrain.ts
// terrainPatches; the tiles an instance attribute, terrain-lod.ts), the map's
// minimap and its ground textures over it, the fog of war from the fog's
// field; the map beyond its edges (scene's map-edge.ts); then the water's plane.
import {
  type EdgeView,
  type Frame,
  groundNormalsIn,
  grownRect,
  type Heightmap,
  MATTER_LOOKS,
  type Quality,
  type TerrainCopy,
  type TerrainLod,
  type TerrainPatches,
  type TerrainRect,
  type TextureData,
  TILE_LEVELS,
  TILE_WORDS,
  terrainPatches,
  uploadsOf,
  waveTexture,
} from "../../../scene/dist/index.js";
import { mayDraw } from "../backend/first-draws.ts";
import { type Attribute, InstanceBuffer, pointAttributes } from "../backend/instances.ts";
import { bindTexture, type Made, type Program, type ProgramSpec } from "../backend/program.ts";
import type { GlSamplers } from "../backend/samplers.ts";
import { applyState, STATES } from "../backend/state.ts";
import {
  dataTexture,
  type GlCaps,
  signedPairTexture,
  uploadTexture,
  whiteTexture,
} from "../backend/textures.ts";
import {
  EDGE_FRAGMENT,
  EDGE_SAMPLERS,
  EDGE_VERTEX,
  SKY_FRAGMENT,
  SKY_VERTEX,
  TERRAIN_FRAGMENT,
  TERRAIN_SAMPLERS,
  TERRAIN_VERTEX,
  WATER_FRAGMENT,
  WATER_VERTEX,
} from "../shaders/glsl.ts";
import type { GroundGl } from "./ground.ts";
import { GroundMatterGl } from "./ground-matter.ts";
import { type GROUND_MATTER_MAP_PROGRAM, GroundMatterMapGl } from "./ground-matter-map.ts";
import type { GroundShadeGl } from "./ground-shade.ts";
import type { LightMapGl } from "./light-map.ts";
import type { ShadowMapGl } from "./shadow-map.ts";

const GROUND_BINDING = 1; // backend/program.ts BLOCK_BINDINGS
const TILE_BYTES = TILE_WORDS * 4;
const TILE: readonly Attribute[] = [{ location: 0, size: 4, offset: 0, integer: true }];
const WATER_SAMPLERS = ["heights", "waveTexture", "refraction"];

export const TERRAIN_PROGRAMS = {
  terrain: { sources: [TERRAIN_VERTEX, TERRAIN_FRAGMENT], samplers: TERRAIN_SAMPLERS, looks: true },
  water: { sources: [WATER_VERTEX, WATER_FRAGMENT], samplers: WATER_SAMPLERS, looks: true },
  edge: { sources: [EDGE_VERTEX, EDGE_FRAGMENT], samplers: EDGE_SAMPLERS, looks: true },
  sky: { sources: [SKY_VERTEX, SKY_FRAGMENT] },
} satisfies Record<string, ProgramSpec>;

export class TerrainGl {
  /** The heights (R32F), which the rings and shadows read too. */
  readonly heights: WebGLTexture;
  /** The heightmap's normals (ground-normals.ts), filtered. */
  private readonly normals: WebGLTexture;
  /** The water's wave normals (scene's wave-texture.ts), repeated. */
  private readonly waves: WebGLTexture;
  /** The map's colour (the minimap), which the minimap draws too. */
  mapTexture: WebGLTexture;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: Program;
  private readonly water: Program;
  private readonly edge: Program;
  private readonly sky: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly patches: TerrainPatches;
  private readonly tiles: InstanceBuffer; // the tiles drawn
  private readonly map: Heightmap;
  private readonly matter: GroundMatterGl;
  private readonly matterMap: GroundMatterMapGl;
  private revision: number; // the terrain's revision uploaded

  constructor(
    gl: WebGL2RenderingContext,
    caps: GlCaps,
    programs: Made<typeof TERRAIN_PROGRAMS & { groundMatterMap: typeof GROUND_MATTER_MAP_PROGRAM }>,
    frame: Frame,
  ) {
    const map = frame.heightmap;
    this.gl = gl;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (map.width > max || map.height > max)
      throw new Error(
        `heightmap ${map.width} x ${map.height} is larger than this GPU's ${max} texture side`,
      );
    this.program = programs.terrain;
    this.water = programs.water;
    this.edge = programs.edge;
    this.sky = programs.sky;
    this.map = map;
    this.matter = new GroundMatterGl(gl);
    this.matterMap = new GroundMatterMapGl(gl, programs.groundMatterMap, map);
    this.revision = frame.terrain.revision;
    this.heights = dataTexture(gl, 1, map.width, map.height, map.heights.slice());
    this.normals = signedPairTexture(gl, map.width, map.height, groundNormalsIn(map, this.whole()));
    this.waves = uploadTexture(gl, caps, waveTexture());
    this.mapTexture = whiteTexture(gl);
    this.patches = terrainPatches();
    this.tiles = new InstanceBuffer(gl, frame.terrainLod.words.byteLength);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.patches.indices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
  }

  /** Uploads the tiles drawn. */
  uploadTiles(lod: TerrainLod): void {
    this.tiles.write(lod.words, lod.count * TILE_WORDS);
  }

  /** Uploads the terrain's changes since the last upload (everything if it fell further behind). */
  update(terrain: TerrainCopy): void {
    if (terrain.revision === this.revision) return;
    const rects = terrain.since(this.revision) ?? [this.whole()];
    this.revision = terrain.revision;
    for (const r of uploadsOf(rects)) this.write(r);
    this.matterMap.reshape(rects);
  }

  private whole(): TerrainRect {
    return { x1: 0, z1: 0, x2: this.map.width - 1, z2: this.map.height - 1 };
  }

  // The heights of `r` (straight from the frame's copy, its rows a map's width apart) and the
  // normals of the vertices around it.
  private write(r: TerrainRect): void {
    const { gl, map } = this;
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, map.width);
    gl.bindTexture(gl.TEXTURE_2D, this.heights);
    const [across, rows] = [r.x2 - r.x1 + 1, r.z2 - r.z1 + 1];
    const from = r.z1 * map.width + r.x1;
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      r.x1,
      r.z1,
      across,
      rows,
      gl.RED,
      gl.FLOAT,
      map.heights,
      from,
    );
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    const n = grownRect(r, 1, map.width, map.height);
    gl.bindTexture(gl.TEXTURE_2D, this.normals);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const [nAcross, nRows] = [n.x2 - n.x1 + 1, n.z2 - n.z1 + 1];
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      n.x1,
      n.z1,
      nAcross,
      nRows,
      gl.RG,
      gl.BYTE,
      groundNormalsIn(map, n),
    );
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }

  /** Draws the ground with this texture (the minimap) from now on. */
  setMapTexture(caps: GlCaps, texture: TextureData): void {
    this.gl.deleteTexture(this.mapTexture);
    this.mapTexture = uploadTexture(this.gl, caps, texture);
    this.matterMap.outdate();
  }

  /** The textures that the looks of `quality` read. */
  setQuality({ look = 0 }: Quality): void {
    const matters = (look & MATTER_LOOKS) !== 0;
    this.matter.want(look !== 0, matters);
    this.matterMap.want(matters);
  }

  /** The ground's textures were replaced. */
  groundReplaced(): void {
    this.matterMap.outdate();
  }

  /** Draws where the ground's matters lie, if that is wanted and not current. */
  drawMatters(ground: GroundGl, samplers: GlSamplers): void {
    const { gl } = this;
    this.matterMap.update((p) => {
      gl.bindBufferBase(gl.UNIFORM_BUFFER, GROUND_BINDING, ground.uniforms);
      bindTexture(gl, p, "mapTexture", this.mapTexture, samplers.map);
      bindTexture(gl, p, "distribution", ground.distribution, samplers.map);
      bindTexture(gl, p, "splatNormals", ground.splatNormals, samplers.map, gl.TEXTURE_2D_ARRAY);
      bindTexture(gl, p, "groundNormals", this.normals);
    });
  }

  /** Bytes the matters and their picture take. */
  get matterBytes(): number {
    return this.matter.bytes + this.matterMap.bytes;
  }

  draw(
    lod: TerrainLod,
    ground: GroundGl,
    samplers: GlSamplers,
    fogField: WebGLTexture,
    shadowMap: ShadowMapGl,
    lightMap: LightMapGl,
    hills: GroundShadeGl,
  ): void {
    const { gl, program: p, matter, matterMap } = this;
    applyState(gl, STATES.opaque);
    gl.useProgram(p.program);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, GROUND_BINDING, ground.uniforms);
    bindTexture(gl, p, "heights", this.heights);
    bindTexture(gl, p, "groundNormals", this.normals);
    bindTexture(gl, p, "mapTexture", this.mapTexture, samplers.map);
    bindTexture(gl, p, "tiles", ground.tiles, samplers.map, gl.TEXTURE_2D_ARRAY);
    bindTexture(gl, p, "distribution", ground.distribution, samplers.map);
    bindTexture(gl, p, "splatNormals", ground.splatNormals, samplers.repeat, gl.TEXTURE_2D_ARRAY);
    bindTexture(gl, p, "blendNormals", ground.blendNormals, samplers.map);
    bindTexture(gl, p, "specularTex", ground.specular, samplers.map);
    bindTexture(gl, p, "fogField", fogField);
    bindTexture(gl, p, "waveTexture", this.waves, samplers.repeat);
    shadowMap.bind(p);
    bindTexture(gl, p, "matterTexture", matter.texture, samplers.repeat, gl.TEXTURE_2D_ARRAY);
    bindTexture(gl, p, "matterMap", matterMap.texture, null, gl.TEXTURE_2D_ARRAY);
    lightMap.bind(p);
    hills.bind(p);
    gl.bindVertexArray(this.vao);
    this.drawTiles(lod);
    gl.bindVertexArray(null);
  }

  // Each level's tiles: one instanced draw of its patch, the tile attribute
  // pointed at the level's first tile (WebGL2 has no base instance).
  private drawTiles(lod: TerrainLod): void {
    const { gl, patches } = this;
    for (let level = 0; level < TILE_LEVELS; level++) {
      const count = lod.counts[level] as number;
      if (count === 0) continue;
      pointAttributes(gl, this.tiles.buffer, TILE, TILE_BYTES, lod.first[level]);
      const offset = (patches.first[level] as number) * 4;
      gl.drawElementsInstanced(
        gl.TRIANGLES,
        patches.counts[level] as number,
        gl.UNSIGNED_INT,
        offset,
        count,
      );
    }
  }

  /** The map beyond its edges, the parts in view: mirrored copies and the seam between them and it. */
  drawEdge(samplers: GlSamplers, view: EdgeView): void {
    const { gl, edge } = this;
    if (view.count === 0 || !mayDraw(edge)) return;
    applyState(gl, STATES.opaque);
    gl.useProgram(edge.program);
    bindTexture(gl, edge, "heights", this.heights);
    bindTexture(gl, edge, "mapTexture", this.mapTexture, samplers.map);
    bindTexture(gl, edge, "groundNormals", this.normals);
    for (let i = 0; i < view.count; i++)
      gl.drawArrays(gl.TRIANGLES, view.first[i] as number, view.vertices[i] as number);
  }

  /** The sky below the horizon where nothing is drawn (on a map that sets a plane colour). */
  drawSky(): void {
    const { gl, sky } = this;
    if (!mayDraw(sky)) return;
    applyState(gl, STATES.sky);
    gl.useProgram(sky.program);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
  }

  /** The water's plane (when the map has water), over `below`, the picture before it (null: not refracted). */
  drawWater(samplers: GlSamplers, below: WebGLTexture | null): void {
    const { gl, water } = this;
    if (!mayDraw(water)) return;
    applyState(gl, STATES.water);
    gl.useProgram(water.program);
    bindTexture(gl, water, "heights", this.heights);
    bindTexture(gl, water, "waveTexture", this.waves, samplers.repeat);
    bindTexture(gl, water, "refraction", below ?? this.mapTexture, samplers.icon);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
