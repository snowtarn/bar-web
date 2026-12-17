// Loads the model of each unit definition in use, and its two textures, one file
// at a time (the render interface's asset channel answers one request at a
// time), in the order the definitions were first asked for. Files are found as
// the engine finds them, parsed by the functions it is given (the page wires
// renderer/ts/assets' readers) and handed to the GPU side. A definition whose
// model cannot be found or read is remembered as failed, with the reason; one
// whose texture fails gets the engine's stand-in texture.

import type { TextureData } from "../terrain/texture-data.ts";
import type { LoadBudget } from "../viewer/load-budget.ts";
import { Surface } from "./feature-surface.ts";
import { bakeMesh, type ModelMesh, type ModelSource } from "./model-mesh.ts";

export interface ParsedModel extends ModelSource {
  textures: readonly [string, string];
}

export interface ModelAssets {
  /** The file's bytes, or null if the engine's file system has no such file. */
  fetch(path: string): Promise<Uint8Array | null>;
  /** Throws on a file it cannot read. */
  parseModel(bytes: Uint8Array): ParsedModel;
  /** Throws on a file it cannot read. */
  parseTexture(bytes: Uint8Array, path: string): Promise<TextureData>;
}

/** What a backend holds of the models (counts and bytes uploaded). */
export interface ModelStats {
  models: number;
  textures: number;
  materials: number;
  modelBytes: number; // vertex and index buffers
  textureBytes: number;
}

/** The GPU side (UnitModels; the WebGL2 backend's ModelsGl). */
export interface ModelSink {
  hasTexture(key: string): boolean;
  addTexture(key: string, texture: TextureData): void;
  material(
    tex1: string | null,
    tex2: string | null,
    normals?: string | null,
    surface?: Surface,
  ): number;
  setModel(def: number, mesh: ModelMesh, material: number): void;
}

export interface Failure {
  def: number;
  file: string;
  reason: string;
}

export interface LoaderStats {
  wanted: number;
  models: number;
  failed: Failure[];
  textures: number;
  textureFailures: Failure[];
  files: number; // fetched, including misses
  bytes: number;
  fetchMs: number; // waiting for the asset channel
  parseMs: number; // parsing, baking and uploading
  busyMs: number; // while anything was waiting to load: the time loading took
  firstWantedAt: number | null; // performance.now()
  lastLoadedAt: number | null;
}

/** Where the engine looks for a model: the name as given, else under objects3d/. */
export function modelPaths(name: string): string[] {
  if (/^objects3d\//i.test(name)) return [name];
  // The engine tries the name as given first; BAR's names never resolve that way,
  // so asking under objects3d/ first saves one request per model.
  return [`objects3d/${name}`, name];
}

/** Where the engine looks for a model's texture: the name, else under unittextures/. */
export function texturePaths(name: string): string[] {
  if (/^unittextures\//i.test(name)) return [name];
  return [`unittextures/${name}`, name];
}

/**
 * Where a unit's normal map may be, by BAR's naming (its unit
 * definitions name it, which the interface does not carry): next to its colour
 * texture, `<x>_color.dds` -> `<x>_normal.dds`, else `<texture>_normal.dds`
 * (as BAR's wrecks name theirs).
 */
export function normalTextureNames(tex1: string): string[] {
  if (tex1 === "") return [];
  const stem = tex1.replace(/\.[^./]*$/, "");
  const names = [`${stem}_normal.dds`];
  if (/_color$/i.test(stem)) names.unshift(`${stem.replace(/_color$/i, "")}_normal.dds`);
  return names;
}

const now = () => performance.now();

export class ModelLoader {
  readonly stats: LoaderStats = {
    wanted: 0,
    models: 0,
    failed: [],
    textures: 0,
    textureFailures: [],
    files: 0,
    bytes: 0,
    fetchMs: 0,
    parseMs: 0,
    busyMs: 0,
    firstWantedAt: null,
    lastLoadedAt: null,
  };
  private readonly assets: ModelAssets;
  private readonly sink: ModelSink;
  private readonly loaded: (def: number, mesh: ModelMesh) => void;
  private readonly asked = new Set<number>();
  private readonly queue: { def: number; name: string; surface: Surface }[] = [];
  private readonly badTextures = new Set<string>();
  private readonly normalsOf = new Map<string, string | null>(); // by tex1
  private running: Promise<void> | null = null;
  private readonly budget: LoadBudget | null;
  /** Also load each model's normal map (normalTextureNames), when there is one. */
  normals = false;

  // loaded: called for each definition whose model is on the GPU.
  constructor(
    assets: ModelAssets,
    sink: ModelSink,
    loaded: (def: number, mesh: ModelMesh) => void,
    budget: LoadBudget | null = null,
  ) {
    this.budget = budget;
    this.assets = assets;
    this.sink = sink;
    this.loaded = loaded;
  }

  /** Asks for a definition's model (once; later calls are ignored), drawn with `surface`. */
  want(def: number, modelName: string, surface: Surface = Surface.textured): void {
    if (this.asked.has(def)) return;
    this.asked.add(def);
    this.stats.wanted++;
    this.stats.firstWantedAt ??= now();
    this.queue.push({ def, name: modelName, surface });
    this.running ??= this.drain();
  }

  get idle(): boolean {
    return this.running === null;
  }

  /** Resolves when everything asked for so far is loaded or failed. */
  async settled(): Promise<void> {
    while (this.running) await this.running;
  }

  private async drain(): Promise<void> {
    const started = now();
    for (let next = this.queue.shift(); next; next = this.queue.shift()) {
      await this.load(next.def, next.name, next.surface).catch((error: unknown) => {
        this.stats.failed.push({ def: next.def, file: next.name, reason: String(error) });
      });
    }
    this.stats.busyMs += now() - started;
    this.running = null;
  }

  private async load(def: number, name: string, surface: Surface): Promise<void> {
    if (name === "") throw new Error("the definition names no model");
    const found = await this.find(modelPaths(name));
    if (!found) throw new Error("not found");
    const started = now();
    const model = this.assets.parseModel(found.bytes);
    const mesh = bakeMesh(model);
    this.stats.parseMs += now() - started;
    // One after the other: the asset channel answers one request at a time.
    const tex1 = await this.texture(def, model.textures[0]);
    const tex2 = await this.texture(def, model.textures[1]);
    const normals = this.normals ? await this.normalTexture(model.textures[0]) : null;
    const at = now();
    this.sink.setModel(def, mesh, this.sink.material(tex1, tex2, normals, surface));
    this.stats.parseMs += now() - at;
    this.stats.models++;
    this.stats.lastLoadedAt = now();
    this.loaded(def, mesh);
  }

  // The key of a texture on the GPU, loading it first if needed; null if it fails.
  private async texture(def: number, name: string): Promise<string | null> {
    const key = name.toLowerCase();
    if (key === "" || this.badTextures.has(key)) return null;
    if (this.sink.hasTexture(key)) return key;
    try {
      const found = await this.find(texturePaths(name));
      if (!found) throw new Error("not found");
      return await this.upload(key, found);
    } catch (error) {
      this.badTextures.add(key);
      this.stats.textureFailures.push({ def, file: name, reason: String(error) });
      return null;
    }
  }

  private async upload(key: string, found: { path: string; bytes: Uint8Array }): Promise<string> {
    const started = now();
    this.sink.addTexture(key, await this.assets.parseTexture(found.bytes, found.path));
    this.stats.parseMs += now() - started;
    this.stats.textures++;
    return key;
  }

  // The key of the normal map that goes with this colour texture, or
  // null if there is none (not a failure: the model is drawn without).
  private async normalTexture(tex1: string): Promise<string | null> {
    const known = this.normalsOf.get(tex1.toLowerCase());
    if (known !== undefined) return known;
    let key: string | null = null;
    for (const name of normalTextureNames(tex1)) {
      key = await this.optionalTexture(name);
      if (key) break;
    }
    this.normalsOf.set(tex1.toLowerCase(), key);
    return key;
  }

  // A texture that may not exist: its key, or null (a missing one is not a
  // failure; one that cannot be read is, and the model is drawn without it).
  private async optionalTexture(name: string): Promise<string | null> {
    const key = name.toLowerCase();
    if (this.sink.hasTexture(key)) return key;
    const found = await this.find(texturePaths(name));
    if (!found) return null;
    return this.upload(key, found).catch((error: unknown) => {
      this.stats.textureFailures.push({ def: -1, file: name, reason: String(error) });
      return null;
    });
  }

  // The first of the paths the engine's file system has.
  private async find(paths: string[]): Promise<{ path: string; bytes: Uint8Array } | null> {
    for (const path of paths) {
      await this.budget?.ready(); // the frames' share of files to decode
      const started = now();
      const bytes = await this.assets.fetch(path);
      this.stats.fetchMs += now() - started;
      this.stats.files++;
      if (bytes) {
        this.budget?.spend(bytes.length);
        this.stats.bytes += bytes.length;
        return { path, bytes };
      }
    }
    return null;
  }
}
