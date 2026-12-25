// Loads the model of each unit definition in use and its two textures, in the
// order the definitions were first asked for. A model is drawn as soon as its
// own file is in: with the engine's stand-in textures (a full team colour mask)
// until its textures arrive, which then replace them. A texture with a preview
// (a smaller copy of it, ModelAssets.preview) is drawn with that first and
// fetched whole after every model and preview asked for so far. Models asked for as in view
// come before the others, and so do their textures' previews. `concurrency`
// files are in flight at a time (one by default: the engine's asset channel
// answers one request at a time). Files are found as the engine finds them,
// parsed by the functions it is given (the page wires renderer/ts/assets'
// readers) and handed to the GPU side. A definition whose model cannot be found
// or read is remembered as failed, with the reason; one whose texture fails
// keeps the stand-in. What could not be read for now (unread.ts) is kept, and loaded after all once
// retryLost() finds that files can be read again.

import type { TextureData } from "../terrain/texture-data.ts";
import type { LoadBudget } from "../viewer/load-budget.ts";
import { Surface } from "./feature-surface.ts";
import type { Dressed, LevelAssets } from "./level-loader.ts";
import { bakeMesh, type ModelMesh, type ModelSource } from "./model-mesh.ts";
import { orUnread, Unread } from "./unread.ts";

export interface ParsedModel extends ModelSource {
  textures: readonly [string, string];
}

export interface ModelAssets {
  /**
   * The file's bytes, or null if the engine's file system has no such file. A failure that says
   * `missing` is final, any other is tried again (retryLost).
   */
  fetch(path: string): Promise<Uint8Array | null>;
  /**
   * The texture file's preview, a smaller copy drawn until the file itself is in; null when
   * it has none (then nothing is asked for). Absent: no texture has one.
   */
  preview?(path: string): Promise<Uint8Array | null>;
  /**
   * The step between a texture's preview and the file, for the textures of levels of detail; null
   * or absent: it has none, the file itself is next.
   */
  half?(path: string): Promise<Uint8Array | null>;
  /** Throws on a file it cannot read. */
  parseModel(bytes: Uint8Array): ParsedModel;
  /** Throws on a file it cannot read. */
  parseTexture(bytes: Uint8Array, path: string): Promise<TextureData>;
  /** The levels of detail of the models that have some (absent: none has). */
  levels?: LevelAssets;
}

/** What a backend holds of the models (counts and bytes uploaded). */
export interface ModelStats {
  models: number;
  textures: number;
  materials: number;
  modelBytes: number; // vertex and index buffers
  textureBytes: number;
  /** Drawn so far, in all passes (absent: not counted). */
  triangles?: number;
}

/** The GPU side (UnitModels; the WebGL2 backend's ModelsGl). */
export interface ModelSink {
  /**
   * Resolves once models can be drawn: what draws them is made from the first call on. Rejects if
   * it cannot be. Absent: they can be at once.
   */
  ready?(): Promise<void>;
  /** The texture named `key` from now on, in every material that names it (made before too). */
  setTexture(key: string, texture: TextureData): void;
  material(
    tex1: string | null,
    tex2: string | null,
    normals?: string | null,
    surface?: Surface,
  ): number;
  /** The definition's mesh (the first call's; later calls keep it) and its material. */
  setModel(def: number, mesh: ModelMesh, material: number): void;
}

export interface LoaderLimits {
  /** Files fetched at a time. */
  concurrency?: number;
  /**
   * Whole textures whose previews are drawn, and normal maps, come one at a time, and none is
   * begun while a file that shows more is under way (for a page that shares a slow line).
   */
  largeAlone?: boolean;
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
  textures: number; // loaded whole
  previews: number; // drawn before their texture was loaded whole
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

// The loader's work: first the models in view and what draws them, then the other models and
// what draws those, then those that may be needed soon, then the textures drawn as previews, then
// the normal maps, which show least.
const IN_VIEW = 0;
const NOW = 1;
const SOON = 2;
const LATER = 3;
const LAST = 4;
type Task = () => Promise<void>;

// What is left to load of textures drawn as their previews, until someone needs it.
interface Held {
  half: Task[];
  whole: Task[];
}

// Something to load, and how its failure is told.
interface Job {
  def: number;
  file: string;
  failures: Failure[];
  load: Task;
  /** When its file could not be read for now. */
  lost(): void;
}

// What to load again, and where in the queue.
interface Lost {
  priority: number;
  task: Task;
}

// A model asked for that is not in view, and its place in the queue.
interface Waiting {
  task: Task;
  load(priority: number): Promise<void>;
}

interface Shown {
  def: number;
  mesh: ModelMesh;
  textures: [string | null, string | null];
  surface: Surface;
}

export class ModelLoader {
  readonly stats: LoaderStats = {
    wanted: 0,
    models: 0,
    failed: [],
    textures: 0,
    previews: 0,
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
  private readonly drawable: Promise<void>; // sink.ready
  private readonly loaded: (def: number, mesh: ModelMesh) => void;
  private readonly budget: LoadBudget | null;
  private readonly concurrency: number;
  private readonly largeAlone: boolean;
  private readonly asked = new Set<number>();
  private readonly waitingModels = new Map<number, Waiting>(); // by definition
  private readonly expected = new Set<number>(); // asked for ahead, not wanted yet
  // by key: whether it can be drawn, once it was read or failed
  private readonly texturesAsked = new Map<string, Promise<boolean>>();
  private readonly whole = new Set<string>(); // keys of the textures loaded whole
  private readonly normalsOf = new Map<string, Promise<string | null>>(); // by tex1's key
  private readonly unreadNormals = new Set<string>(); // tex1's keys: normalsOf them failed for now
  private readonly heldOf = new Map<number, Held>(); // by definition: of its levels' textures
  private lost: Lost[] = [];
  private probing = false; // the first of the lost is on its way
  private readonly tasks: [Task[], Task[], Task[], Task[], Task[]] = [[], [], [], [], []]; // IN_VIEW .. LAST
  private readonly running = [0, 0, 0, 0, 0]; // by priority
  private normalsWanted = false;
  private readonly bare: Task[] = []; // that load the normal maps of models drawn without
  private workers = 0;
  private busySince = 0;
  private waiting: (() => void)[] = [];

  // loaded: called for each definition whose model is on the GPU.
  constructor(
    assets: ModelAssets,
    sink: ModelSink,
    loaded: (def: number, mesh: ModelMesh) => void,
    budget: LoadBudget | null = null,
    { concurrency = 1, largeAlone = false }: LoaderLimits = {},
  ) {
    this.assets = assets;
    this.sink = sink;
    this.drawable = sink.ready?.() ?? Promise.resolve();
    this.drawable.catch(() => {}); // told to each model that waits for it
    this.loaded = loaded;
    this.budget = budget;
    this.concurrency = Math.max(1, concurrency);
    this.largeAlone = largeAlone;
  }

  /** Whether to load each model's normal map (normalTextureNames) too, when there is one. */
  set normals(wanted: boolean) {
    this.normalsWanted = wanted;
    if (wanted) for (const task of this.bare.splice(0)) this.push(LAST, task);
  }

  /**
   * Asks for a definition's model (once), drawn with `surface`; `inView`: before those that are
   * not, also when it was asked for already and still waits.
   */
  want(def: number, modelName: string, surface: Surface = Surface.textured, inView = false): void {
    if (this.asked.has(def)) {
      if (inView) this.hurry(def);
      return;
    }
    this.asked.add(def);
    this.stats.wanted++;
    this.stats.firstWantedAt ??= now();
    this.expected.delete(def);
    const load = (priority: number) => {
      this.waitingModels.delete(def);
      return this.wantedModel(def, modelName, surface, priority);
    };
    if (inView) this.push(IN_VIEW, () => load(IN_VIEW));
    else this.pushModel(def, load);
  }

  private async wantedModel(
    def: number,
    file: string,
    surface: Surface,
    priority: number,
  ): Promise<void> {
    await this.attempt({
      def,
      file,
      failures: this.stats.failed,
      load: () => this.loadModel(def, file, surface, priority),
      lost: () => this.lose(NOW, () => this.wantedModel(def, file, surface, NOW)),
    });
  }

  // Whether the job is done; its failure is told, in place of one told before.
  private async attempt({ def, file, failures, load, lost }: Job): Promise<boolean> {
    const told = failures.findIndex((f) => f.def === def && f.file === file);
    if (told >= 0) failures.splice(told, 1);
    try {
      await load();
      return true;
    } catch (error) {
      failures.push({ def, file, reason: String(error) });
      if (error instanceof Unread) lost();
      return false;
    }
  }

  private lose(priority: number, task: Task): void {
    this.lost.push({ priority, task });
  }

  /**
   * Asks again for what could not be read for now: for one file, and once the host has answered for
   * all the others, in their places in the queue. To be called now and then, and when the
   * connection is back.
   */
  retryLost(): void {
    if (this.probing) return;
    this.forgetUnreadNormals();
    const first = this.lost.shift();
    if (!first) return;
    this.probing = true;
    this.push(SOON, () => this.probe(first));
  }

  private async probe({ task }: Lost): Promise<void> {
    const others = this.lost;
    this.lost = [];
    await task();
    this.probing = false;
    const answered = this.lost.length === 0;
    if (answered) this.reload(others);
    else this.lost.unshift(...others);
  }

  private reload(lost: Lost[]): void {
    this.forgetUnreadNormals();
    for (const { priority, task } of lost) this.push(priority, task);
  }

  private forgetUnreadNormals(): void {
    for (const key of this.unreadNormals) this.normalsOf.delete(key);
    this.unreadNormals.clear();
  }

  private pushModel(def: number, load: Waiting["load"]): void {
    const task = () => load(NOW);
    this.waitingModels.set(def, { task, load });
    this.push(NOW, task);
  }

  // A model that waits among those not in view goes before them.
  private hurry(def: number): void {
    const waiting = this.waitingModels.get(def);
    if (!waiting) return;
    this.waitingModels.delete(def);
    const queue = this.tasks[NOW];
    queue.splice(queue.indexOf(waiting.task), 1);
    this.push(IN_VIEW, () => waiting.load(IN_VIEW));
  }

  /**
   * Loads a definition's model before it is wanted, after those that are. One that is not there
   * is no failure: it is looked for again when it is wanted.
   */
  expect(def: number, modelName: string): void {
    if (this.asked.has(def) || this.expected.has(def)) return;
    this.expected.add(def);
    this.push(SOON, async () => {
      if (!this.expected.delete(def)) return; // wanted by now
      this.asked.add(def);
      await this.loadModel(def, modelName, Surface.textured, SOON).then(
        () => this.stats.wanted++,
        () => this.asked.delete(def),
      );
    });
  }

  get idle(): boolean {
    return this.workers === 0;
  }

  /** Resolves when everything asked for so far is loaded or failed (textures whole). */
  settled(): Promise<void> {
    if (this.idle) return Promise.resolve();
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private push(priority: number, task: Task): void {
    (this.tasks[priority] as Task[]).push(task);
    while (this.workers < this.concurrency && this.hasTasks()) this.startWorker();
  }

  private hasTasks(): boolean {
    return this.nextPriority() >= 0;
  }

  private startWorker(): void {
    if (this.workers++ === 0) this.busySince = now();
    void this.work();
  }

  private async work(): Promise<void> {
    for (let task = this.next(); task; task = this.next()) await task();
    if (--this.workers > 0) return;
    this.stats.busyMs += now() - this.busySince;
    for (const resolve of this.waiting.splice(0)) resolve();
  }

  // The first priority with a task that may start now; -1: none.
  private nextPriority(): number {
    return this.tasks.findIndex((queue, priority) => queue.length > 0 && this.mayStart(priority));
  }

  private mayStart(priority: number): boolean {
    if (!this.largeAlone || priority < LATER) return true;
    return this.running.every((count, other) => other > priority || count === 0);
  }

  private next(): Task | undefined {
    const priority = this.nextPriority();
    const task = this.tasks[priority]?.shift();
    return task && (() => this.counted(priority, task));
  }

  private async counted(priority: number, task: Task): Promise<void> {
    this.running[priority] = (this.running[priority] as number) + 1;
    await task();
    this.running[priority] = (this.running[priority] as number) - 1;
  }

  private async loadModel(
    def: number,
    name: string,
    surface: Surface,
    priority: number,
  ): Promise<void> {
    if (name === "") throw new Error("the definition names no model");
    const found = await this.find(modelPaths(name));
    if (!found) throw new Error("not found");
    await this.drawable; // until then its units are drawn without it
    const started = now();
    const model = this.assets.parseModel(found.bytes);
    const mesh = bakeMesh(model);
    const textures: Shown["textures"] = [
      this.texture(def, model.textures[0], priority),
      this.texture(def, model.textures[1], priority),
    ];
    const shown = { def, mesh, textures, surface };
    this.show(shown, null);
    this.stats.parseMs += now() - started;
    this.stats.models++;
    this.stats.lastLoadedAt = now();
    this.loaded(def, mesh);
    if (textures[0]) this.dressWithNormals(() => this.withNormals(shown, model.textures[0]));
  }

  private dressWithNormals(task: Task): void {
    if (this.normalsWanted) this.push(LAST, task);
    else this.bare.push(task);
  }

  private show({ def, mesh, textures, surface }: Shown, normals: string | null): void {
    this.sink.setModel(def, mesh, this.sink.material(...textures, normals, surface));
  }

  // The key of a texture on the GPU, its loading asked for (once); null without one. Until it
  // is loaded, materials that name it draw with the stand-in.
  // `held`: see `later`.
  private texture(def: number, name: string, priority: number, held?: Held): string | null {
    const key = name.toLowerCase();
    if (key === "") return null;
    if (!this.texturesAsked.has(key)) {
      const drawable = this.askedTexture(key);
      this.push(priority, () => this.loadTexture(def, name, key, priority, drawable, held));
    }
    return key;
  }

  // To be told whether this texture, asked for from now on, can be drawn.
  private askedTexture(key: string): (yes: boolean) => void {
    let told: (yes: boolean) => void = () => {};
    const drawable = new Promise<boolean>((resolve) => {
      told = resolve;
    });
    this.texturesAsked.set(key, drawable);
    return told;
  }

  /**
   * These textures (of a model's levels of detail, level-loader.ts) once they can be drawn, if only
   * by their previews; null when one of them cannot be read (now: ask again later). The files of those with a preview
   * are loaded when asked to sharpen them, in two steps if there is one between.
   */
  async dressed(def: number, textures: readonly [string, string]): Promise<Dressed | null> {
    const held = this.heldFor(def);
    const keys = textures.map((name) => this.texture(def, name, NOW, held));
    const ready = await Promise.all(keys.map((key) => key && this.texturesAsked.get(key)));
    if (!ready.every(Boolean)) return null;
    const normals = await this.normalsFor(textures[0], held).catch(() => undefined);
    if (normals === undefined) return null;
    const [tex1, tex2] = keys as [string, string];
    return {
      material: this.sink.material(tex1, tex2, normals, Surface.textured),
      sharpen: (whole) => {
        const half = held.half.splice(0); // not needed any more when the files are
        for (const task of whole ? held.whole.splice(0) : half) this.push(LATER, task);
      },
    };
  }

  private heldFor(def: number): Held {
    const held = this.heldOf.get(def) ?? { half: [], whole: [] };
    this.heldOf.set(def, held);
    return held;
  }

  // Loads a texture's file, whose preview is drawn, after everything else, or when the holder of
  // `held` says so.
  private later(def: number, name: string, key: string, held?: Held): void {
    const task = async () => {
      if (!this.whole.has(key)) await this.loadWhole(def, name, key, () => this.lose(LATER, task));
    };
    if (!held) {
      this.push(LATER, task);
      return;
    }
    held.whole.push(task);
    held.half.push(async () => {
      if (!(await this.loadHalf(name, key))) await task();
    });
  }

  // A texture's middle step; whether it has one that can be drawn.
  private async loadHalf(name: string, key: string): Promise<boolean> {
    const half = await this.findSmaller(texturePaths(name), this.assets.half);
    return half !== null && (await this.upload(key, half).catch(() => false));
  }

  // Its preview now and the file later; without one the file, but no large file goes before a
  // model. `drawable`: told whether it can be drawn, once that is known.
  private async loadTexture(
    def: number,
    name: string,
    key: string,
    priority: number,
    drawable: (yes: boolean) => void,
    held?: Held,
  ): Promise<void> {
    const preview = await this.findPreview(texturePaths(name));
    if (preview && (await this.upload(key, preview).catch(() => false))) {
      this.stats.previews++;
      drawable(true);
      this.later(def, name, key, held);
      return;
    }
    // a level's textures are asked for again with it (level-loader.ts)
    const lost = held
      ? () => this.texturesAsked.delete(key)
      : () => this.lose(NOW, () => this.loadTexture(def, name, key, NOW, this.askedTexture(key)));
    const whole = () => this.loadWhole(def, name, key, lost).then(drawable);
    if (priority === IN_VIEW) this.push(NOW, whole);
    else await whole();
  }

  private loadWhole(def: number, file: string, key: string, lost: () => void): Promise<boolean> {
    const load = async () => {
      const found = await this.find(texturePaths(file));
      if (!found) throw new Error("not found");
      await this.upload(key, found, true);
      this.stats.textures++;
    };
    return this.attempt({ def, file, failures: this.stats.textureFailures, load, lost });
  }

  // `whole`: the texture's file. A smaller copy that comes after it is not drawn.
  private async upload(
    key: string,
    found: { path: string; bytes: Uint8Array },
    whole = false,
  ): Promise<true> {
    const started = now();
    const texture = await this.assets.parseTexture(found.bytes, found.path);
    if (whole) this.whole.add(key);
    if (whole || !this.whole.has(key)) this.sink.setTexture(key, texture);
    this.stats.parseMs += now() - started;
    return true;
  }

  // The model drawn with its normal map too, once that is loaded (none: as it is).
  private async withNormals(shown: Shown, tex1: string): Promise<void> {
    await this.normalsFor(tex1).then(
      (found) => found && this.show(shown, found),
      () => this.lose(LAST, () => this.withNormals(shown, tex1)),
    );
  }

  // Null: there is none, or it is no good. Fails when it could not be read for now.
  private normalsFor(tex1: string, held?: Held): Promise<string | null> {
    const key = tex1.toLowerCase();
    const normals = this.normalsOf.get(key) ?? this.readNormals(key, tex1, held);
    this.normalsOf.set(key, normals);
    return normals;
  }

  private async readNormals(key: string, tex1: string, held?: Held): Promise<string | null> {
    let found: string | null = null;
    let unread = false;
    await this.attempt({
      def: -1,
      file: tex1,
      failures: this.stats.textureFailures,
      load: async () => {
        found = await this.normalMap(tex1, held);
      },
      lost: () => {
        unread = true;
      },
    });
    if (!unread) return found;
    this.unreadNormals.add(key);
    throw new Unread(`the normal map of ${tex1}`);
  }

  // The key of the normal map that goes with this colour texture, or
  // null if there is none (not a failure: the model is drawn without).
  // Drawn as its preview until sharpened only for a holder of `held`.
  private async normalMap(tex1: string, held?: Held): Promise<string | null> {
    for (const name of normalTextureNames(tex1)) {
      if (held && (await this.normalPreview(name, held))) return name.toLowerCase();
      const found = await this.find(texturePaths(name));
      if (!found) continue;
      const key = name.toLowerCase();
      await this.upload(key, found, true);
      this.stats.textures++;
      return key;
    }
    return null;
  }

  private async normalPreview(name: string, held: Held): Promise<boolean> {
    const key = name.toLowerCase();
    const preview = await this.findPreview(texturePaths(name));
    if (!preview || !(await this.upload(key, preview).catch(() => false))) return false;
    this.stats.previews++;
    this.later(-1, name, key, held);
    return true;
  }

  // The preview of the first of the paths that has one.
  private findPreview(paths: string[]): Promise<{ path: string; bytes: Uint8Array } | null> {
    return this.findSmaller(paths, this.assets.preview);
  }

  // The first of the paths of which `read` (ModelAssets.preview or half) has a smaller copy. One
  // that cannot be read is as none: the file itself is next.
  private async findSmaller(
    paths: string[],
    read: ModelAssets["preview"],
  ): Promise<{ path: string; bytes: Uint8Array } | null> {
    if (!read) return null;
    for (const path of paths) {
      const found = await this.fetched(path, read.bind(this.assets), false).catch(() => null);
      if (found) return found;
    }
    return null;
  }

  // The first of the paths the engine's file system has.
  private async find(paths: string[]): Promise<{ path: string; bytes: Uint8Array } | null> {
    const fetch = this.assets.fetch.bind(this.assets);
    for (const path of paths) {
      const found = await this.fetched(path, fetch);
      if (found) return found;
    }
    return null;
  }

  // `read`'s file at `path`; `misses`: a miss counts as a file (as the engine's file system
  // answers it), else only a file found does (a missing preview is no request).
  private async fetched(
    path: string,
    read: (path: string) => Promise<Uint8Array | null>,
    misses = true,
  ): Promise<{ path: string; bytes: Uint8Array } | null> {
    await this.budget?.ready(); // the frames' share of files to decode
    const started = now();
    const bytes = await orUnread(() => read(path));
    this.stats.fetchMs += now() - started;
    if (bytes || misses) this.stats.files++;
    if (!bytes) return null;
    this.budget?.spend(bytes.length);
    this.stats.bytes += bytes.length;
    return { path, bytes };
  }
}
