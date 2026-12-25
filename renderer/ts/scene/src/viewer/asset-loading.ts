// Loading what the frame needs as it appears: the model of every unit
// definition that has units and of every feature definition that has features
// (through the model loader into a backend's model sink), and the icon
// of every unit definition drawn. The frame builder tells it what was read
// (FrameListener); models and icons arrive in the background.

import { atlasRects, DECAL_ATLAS, DECAL_ATLAS_TABLE, DECAL_NORMALS } from "../effects/craters.ts";
import { PROJECTILE_FLOATS, ProjectileFloat } from "../effects/shot-instances.ts";
import type { FrameBuilder, FrameListener } from "../frame/frame-builder.ts";
import { featureSurface, Surface } from "../models/feature-surface.ts";
import {
  type LevelAssets,
  LevelLoader,
  type LevelSink,
  type LevelStats,
} from "../models/level-loader.ts";
import {
  type LoaderLimits,
  type LoaderStats,
  type ModelAssets,
  ModelLoader,
  type ModelSink,
  modelPaths,
} from "../models/model-loader.ts";
import { orUnread, Unread } from "../models/unread.ts";
import { digitImage } from "../overlays/digit-image.ts";
import {
  PLATE_ATLAS,
  PLATE_ATLAS_TABLE,
  type PlateTable,
  plateRects,
} from "../overlays/ground-plates.ts";
import { OrderPictures } from "../overlays/order-pictures.ts";
import { digitPicture, pictureOf, type UnitMark } from "../overlays/unit-marks.ts";
import type { TextureData } from "../terrain/texture-data.ts";
import type { IconImage } from "../units/icon-atlas.ts";
import { LoadBudget } from "./load-budget.ts";
import { LostLoads } from "./lost-loads.ts";

/**
 * How icon images are read: fetch(path) gives a file's bytes or null; decode makes RGBA8 of them. A
 * failure of fetch that says `missing` is final, any other is tried again (retryLost).
 */
export interface IconAssets {
  fetch(path: string): Promise<Uint8Array | null>;
  decode(bytes: Uint8Array, path: string): Promise<IconImage>;
}

/** How a decal atlas (the craters', the ground plates') is read: fetch as IconAssets'; parse makes a texture of the atlas. */
export interface CraterAssets {
  fetch(path: string): Promise<Uint8Array | null>;
  parseAtlas(bytes: Uint8Array): Promise<TextureData>;
}

/** Where loaded assets go on the backend. */
export interface AssetSinks {
  models: ModelSink;
  /** The models' levels of detail (null: the backend draws none). */
  levels: LevelSink | null;
  /** Writes one icon's pixels into its cell of the atlas. */
  setIconCell(cell: number, pixels: Uint8Array): void;
  /** The ground plates' atlas (ground-plates.ts). */
  setPlateAtlas(atlas: TextureData): void;
  /** The crater atlases (BAR's decal atlas and its normals, craters.ts). */
  setCraterAtlas(colour: TextureData, normals: TextureData): void;
}

/** `bytesPerFrame`: bytes of files let in per drawn frame (0: no limit), see load-budget.ts. */
export type LoadLimits = LoaderLimits & { bytesPerFrame?: number };

/** Bytes of files the loader may take per drawn frame: about 120 MB/s at 60 frames a second. */
export const DEFAULT_LOAD_BYTES_PER_FRAME = 2 << 20;

/**
 * `models` until `disposed()`; after that nothing reaches it, so that loads still
 * in flight when the backend was disposed make no GPU resource again.
 */
export function modelsUntil(models: ModelSink, disposed: () => boolean): ModelSink {
  return {
    ready: async () => models.ready?.(),
    setTexture: (key, texture) => {
      if (!disposed()) models.setTexture(key, texture);
    },
    material: (tex1, tex2, normals, surface) =>
      disposed() ? 0 : models.material(tex1, tex2, normals, surface),
    setModel: (def, mesh, material) => {
      if (!disposed()) models.setModel(def, mesh, material);
    },
  };
}

/** `levels` until `disposed()`, as modelsUntil. */
export function levelsUntil(levels: LevelSink, disposed: () => boolean): LevelSink {
  return {
    setLevel: (def, level, mesh, material) => {
      if (!disposed()) levels.setLevel(def, level, mesh, material);
    },
    dropLevel: (def, level) => {
      if (!disposed()) levels.dropLevel(def, level);
    },
  };
}

const fetchAll = (assets: CraterAssets, paths: readonly string[]) =>
  Promise.all(paths.map((path) => orUnread(() => assets.fetch(path))));

export class AssetLoading implements FrameListener {
  definitionsSeen = 0; // definitions with a unit seen so far
  private readonly builder: FrameBuilder;
  private readonly sinks: AssetSinks;
  private disposed = false;
  private loader: ModelLoader | null = null;
  private levels: LevelLoader | null = null;
  private levelAssets: LevelAssets | null = null;
  private readonly defsLoaded: number[] = []; // unit definitions whose own model is drawn
  private budget: LoadBudget | null = null;
  private withNormals = false; // see enableModels
  private normalMaps = false; // see setNormalMaps
  private readonly defsSeen: Uint8Array;
  private readonly featureDefsSeen: Uint8Array;
  private iconAssets: IconAssets | null = null;
  private readonly iconsAsked = new Set<string>();
  private readonly iconsLacking = new Set<string>(); // that could not be loaded
  private readonly lost = new LostLoads(); // of the icons and the atlases
  private iconLoads: Promise<void> = Promise.resolve();

  constructor(builder: FrameBuilder, sinks: AssetSinks) {
    this.builder = builder;
    const disposed = () => this.disposed;
    this.sinks = {
      ...sinks,
      models: modelsUntil(sinks.models, disposed),
      levels: sinks.levels && levelsUntil(sinks.levels, disposed),
    };
    this.defsSeen = new Uint8Array(builder.shapes.count);
    this.featureDefsSeen = new Uint8Array(builder.featureShapes.count);
  }

  /** Nothing loaded from now on reaches the backend. */
  dispose(): void {
    this.disposed = true;
  }

  // From now on, loads the model of every unit definition that has units (and,
  // with features, of every feature definition that has features) with these
  // readers. With normals, each model's normal map is loaded too where the quality draws them.
  // A frame lets `bytesPerFrame` bytes of files in (0: no limit): see load-budget.ts.
  // `concurrency` files are fetched at a time (model-loader.ts).
  enableModels(
    assets: ModelAssets,
    normals: boolean,
    { bytesPerFrame = DEFAULT_LOAD_BYTES_PER_FRAME, ...limits }: LoadLimits = {},
  ): void {
    this.budget = bytesPerFrame > 0 ? new LoadBudget(bytesPerFrame) : null;
    this.loader ??= new ModelLoader(
      assets,
      this.sinks.models,
      (key, mesh) => {
        this.builder.addModel(key, mesh);
        this.modelLoaded(key);
      },
      this.budget,
      limits,
    );
    this.withNormals = normals;
    this.setNormalMaps(this.normalMaps);
    if (assets.levels) this.enableLevels(assets.levels);
    else this.startLevels();
    this.askForModels(); // the units already seen (a dumped frame has no next one)
    this.askForProjectileModels(true);
    this.askForLiveFeatureModels();
  }

  /** Whether the quality draws normal maps: they are loaded only from then on. */
  setNormalMaps(drawn: boolean): void {
    this.normalMaps = drawn;
    if (this.loader) this.loader.normals = drawn && this.withNormals;
  }

  /** From now on, draws units at the levels of detail their models have in `assets`. */
  enableLevels(assets: LevelAssets): void {
    this.levelAssets ??= assets;
    this.startLevels();
  }

  // Once both the models and their levels can be read, in whichever order that comes.
  private startLevels(): void {
    const { levelAssets: assets, loader } = this;
    const { levels: sink } = this.sinks;
    if (this.levels || !assets || !loader || !sink) return;
    const dress = loader.dressed.bind(loader);
    this.levels = new LevelLoader(assets, sink, this.builder.units.detail, dress);
    for (const def of this.defsLoaded) this.addLevels(def);
  }

  /** Asks again for what could not be read for now (model-loader.ts, lost-loads.ts). */
  retryLost(): void {
    this.loader?.retryLost();
    this.levels?.retryLost();
    void this.lost.retry();
  }

  // Features and projectiles have keys beyond the unit definitions'.
  private modelLoaded(key: number): void {
    if (!this.builder.unitDefs[key]) return;
    this.defsLoaded.push(key);
    this.addLevels(key);
  }

  private addLevels(def: number): void {
    const { model } = this.builder.unitDefs[def] as { model: string };
    this.levels?.add(def, modelPaths(model)[0] as string);
  }

  // Loads the icon of each unit definition drawn, through `assets`.
  enableIcons(assets: IconAssets): void {
    this.iconAssets = assets;
    this.askForIcons();
  }

  /** Models asked for are still loading. */
  get busy(): boolean {
    return this.loader !== null && !this.loader.idle;
  }

  get loaderStats(): LoaderStats | null {
    return this.loader?.stats ?? null;
  }

  // Whether every model asked for so far is loaded (or failed).
  async modelsSettled(): Promise<void> {
    await this.loader?.settled();
  }

  /** Resolves once a frame lacks no level of detail (at once when none can be loaded). */
  async levelsSettled(): Promise<void> {
    await this.levels?.settled();
  }

  get levelStats(): LevelStats | null {
    return this.levels?.stats ?? null;
  }

  get iconsFailed(): number {
    return this.iconsLacking.size;
  }

  // Whether every icon image asked for so far is loaded (or failed).
  async iconsSettled(): Promise<void> {
    await this.iconLoads;
  }

  /**
   * Loads the crater atlas and its table through `assets`; the craters are drawn
   * once both are in. Resolves when they are (or could not be read: then none are drawn
   * before retryLost() loads them).
   */
  enableCraters(assets: CraterAssets): Promise<void> {
    return this.loadAtlas(() => this.loadCraters(assets));
  }

  private loadAtlas(load: () => Promise<void>): Promise<void> {
    return this.lost.run(load).catch((error) => {
      if (!(error instanceof Unread)) throw error;
    });
  }

  private async loadCraters(assets: CraterAssets): Promise<void> {
    const [table, atlas, normals] = await fetchAll(assets, [
      DECAL_ATLAS_TABLE,
      DECAL_ATLAS,
      DECAL_NORMALS,
    ]);
    if (!table || !atlas || !normals) return;
    const textures = await Promise.all([assets.parseAtlas(atlas), assets.parseAtlas(normals)]);
    if (this.disposed) return;
    this.sinks.setCraterAtlas(...textures);
    this.builder.frame.craters.setAtlas(atlasRects(new TextDecoder().decode(table)));
  }

  /**
   * Loads the ground plates' atlas and its table through `assets`; the buildings' plates (`table`)
   * are drawn once both are in. Resolves as enableCraters.
   */
  enableGroundPlates(assets: CraterAssets, table: PlateTable): Promise<void> {
    return this.loadAtlas(() => this.loadGroundPlates(assets, table));
  }

  private async loadGroundPlates(assets: CraterAssets, table: PlateTable): Promise<void> {
    const [rects, file] = await fetchAll(assets, [PLATE_ATLAS_TABLE, PLATE_ATLAS]);
    if (!rects || !file) return;
    const atlas = await assets.parseAtlas(file);
    if (this.disposed) return;
    this.sinks.setPlateAtlas(atlas);
    this.builder.frame.groundPlates.setPlates(table, plateRects(new TextDecoder().decode(rects)));
  }

  /** A frame was drawn: the loader may take its share of files. */
  frameDrawn(): void {
    this.budget?.frame();
    this.levels?.frameDrawn(performance.now());
    this.askForOrderPictures();
  }

  // The pictures of the kinds of order drawn for the first time. A recording's files may
  // lack them: then the orders keep their rings.
  private askForOrderPictures(): void {
    const { iconAssets: assets } = this;
    if (!assets) return;
    const { pictures } = this.builder.frame.orders;
    let kind = pictures.takeWanted();
    for (; kind !== undefined; kind = pictures.takeWanted())
      this.askForOrderPicture(assets, pictures, kind);
  }

  private askForOrderPicture(assets: IconAssets, pictures: OrderPictures, kind: number): void {
    const path = OrderPictures.path(kind);
    this.startIcon(async () => {
      await this.loadIcon(assets, path);
      pictures.setCell(kind, this.builder.icons.cellOf(path));
    });
  }

  frameRead(): void {
    this.askForModels();
    this.askForProjectileModels(false);
    this.askForIcons();
    this.askForQueuedBuildings();
  }

  // The models of the buildings the selected units have queued (shown as ghosts).
  private askForQueuedBuildings(): void {
    const { loader } = this;
    const { unitDefs, frame } = this.builder;
    if (!loader) return;
    for (let i = 0; i < frame.ghosts.queuedCount; i++) {
      const def = frame.ghosts.queuedDef(i);
      if (unitDefs[def]) loader.want(def, unitDefs[def].model);
    }
  }

  featuresChanged(ids: Uint32Array, count: number): void {
    this.askForFeatureModels(count, ids);
  }

  featureDefsRead(): void {
    this.askForLiveFeatureModels();
  }

  // Asks the loader for the model of each definition seen for the first time, those the last
  // picture shows as boxes first.
  private askForModels(): void {
    const { loader } = this;
    const { mirror, units } = this.builder;
    if (!loader) return;
    for (let i = 0; i < units.otherCount; i++) this.askForModel(loader, units.otherDef(i), true);
    for (let i = 0; i < mirror.count; i++)
      this.askForModel(loader, mirror.def[mirror.ids[i] as number] as number, false);
  }

  private askForModel(loader: ModelLoader, def: number, inView: boolean): void {
    if (def >= this.defsSeen.length) return;
    const seen = this.defsSeen[def] === 1;
    if (!seen || inView)
      loader.want(def, this.builder.unitDefs[def]?.model ?? "", Surface.textured, inView);
    if (seen) return;
    this.defsSeen[def] = 1;
    this.definitionsSeen++;
    this.expectShotModels(loader, this.builder.unitDefs[def]?.name ?? "");
  }

  // The models of what a unit seen may fire, so that its first rocket has a body. A recording
  // has only those that were fired.
  private expectShotModels(loader: ModelLoader, unit: string): void {
    const { projectileModels } = this.builder;
    for (const model of unit === "" ? [] : projectileModels.weapons.modelsOf(unit))
      loader.expect(projectileModels.keyOf(model), projectileModels.weapons.names[model] as string);
  }

  /** Loads the models of these unit definitions (buildings being placed), once each. */
  askForDefs(defs: readonly number[]): void {
    const { loader } = this;
    const { unitDefs } = this.builder;
    if (!loader) return;
    for (const def of defs) if (unitDefs[def]) loader.want(def, unitDefs[def].model);
  }

  // Asks for the model of each weapon whose projectiles appeared in the
  // latest read (all: every projectile in the table), once per model.
  private askForProjectileModels(all: boolean): void {
    const { loader } = this;
    const { projectiles, projectileModels, frame } = this.builder;
    if (!loader) return;
    const count = all ? frame.projectiles.slots : projectiles.changedCount;
    for (let i = 0; i < count; i++) {
      const slot = all ? i : (projectiles.changed[i] as number);
      const packed = frame.projectiles.words[
        slot * PROJECTILE_FLOATS + ProjectileFloat.kindWeapon
      ] as number;
      if ((packed & 0xffff) === 0) continue;
      const model = projectileModels.weapons.model(packed >>> 16);
      if (model < 0) continue;
      loader.want(projectileModels.keyOf(model), projectileModels.weapons.names[model] as string);
    }
  }

  private askForLiveFeatureModels(): void {
    const live = this.builder.liveFeatures;
    this.askForFeatureModels(live.count, live.ids);
  }

  // Asks the loader for the model of each feature definition seen for the first
  // time among ids[0 .. count).
  private askForFeatureModels(count: number, ids: Uint32Array): void {
    const { loader } = this;
    const { features, featureDefs, featureBatches } = this.builder;
    if (!loader) return;
    for (let i = 0; i < count; i++) {
      const id = ids[i] as number;
      if (!features.live(id)) continue;
      const def = features.def(id);
      const info = featureDefs[def];
      if (def >= this.featureDefsSeen.length || this.featureDefsSeen[def] === 1 || !info) continue;
      if (!info.modelKnown || info.tree || info.notDrawn || info.model === "") continue;
      this.featureDefsSeen[def] = 1;
      loader.want(featureBatches.keyBase + def, info.model, featureSurface(info.name));
    }
  }

  /** Asks for the pictures of these marks (unit-marks.ts), and for the digits of those that count. */
  askForMarks(marks: readonly UnitMark[]): void {
    const assets = this.iconAssets;
    if (!assets) return;
    for (const mark of marks) {
      this.askForIcon(assets, pictureOf(mark));
      if (mark.count !== undefined) this.addDigits();
    }
  }

  private addDigits(): void {
    if (this.iconsAsked.has(digitPicture(0))) return;
    for (let digit = 0; digit < 10; digit++) {
      this.iconsAsked.add(digitPicture(digit));
      this.place(digitPicture(digit), digitImage(digit));
    }
  }

  // Asks for the icon image of each definition among the units drawn
  // whose image is neither loaded nor asked for; one file at a time.
  private askForIcons(): void {
    const assets = this.iconAssets;
    if (!assets) return;
    const { icons, mirror } = this.builder;
    this.askForIcon(assets, icons.defaultBitmap); // radar contacts
    for (let i = 0; i < mirror.count; i++)
      this.askForIcon(assets, icons.bitmapOf(mirror.def[mirror.ids[i] as number] as number));
  }

  private askForIcon(assets: IconAssets, bitmap: string | null): void {
    if (bitmap === null || this.iconsAsked.has(bitmap)) return;
    this.iconsAsked.add(bitmap);
    this.startIcon(() => this.loadUnitIcon(assets, bitmap));
  }

  private startIcon(load: () => Promise<void>): void {
    const loaded = this.lost.run(load).catch(() => {});
    this.iconLoads = Promise.all([this.iconLoads, loaded]).then(() => undefined);
  }

  private async loadUnitIcon(assets: IconAssets, bitmap: string): Promise<void> {
    this.iconsLacking.delete(bitmap);
    try {
      await this.loadIcon(assets, bitmap);
    } catch (error) {
      this.iconsLacking.add(bitmap);
      throw error;
    }
  }

  private async loadIcon(assets: IconAssets, bitmap: string): Promise<void> {
    const bytes = await orUnread(() => assets.fetch(bitmap));
    if (!bytes) throw new Error(`icon ${bitmap}: not found`);
    this.place(bitmap, await assets.decode(bytes, bitmap));
  }

  private place(bitmap: string, image: IconImage): void {
    const placed = this.builder.icons.add(bitmap, image);
    if (placed && !this.disposed) this.sinks.setIconCell(placed.cell, placed.pixels);
  }
}
