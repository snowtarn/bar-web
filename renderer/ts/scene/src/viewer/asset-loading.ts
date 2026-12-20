// Loading what the frame needs as it appears: the model of every unit
// definition that has units and of every feature definition that has features
// (through the model loader into a backend's model sink), and the icon
// of every unit definition drawn. The frame builder tells it what was read
// (FrameListener); models and icons arrive in the background.

import { atlasRects, DECAL_ATLAS, DECAL_ATLAS_TABLE, DECAL_NORMALS } from "../effects/craters.ts";
import { PROJECTILE_FLOATS, ProjectileFloat } from "../effects/shot-instances.ts";
import type { FrameBuilder, FrameListener } from "../frame/frame-builder.ts";
import { featureSurface } from "../models/feature-surface.ts";
import {
  type LoaderStats,
  type ModelAssets,
  ModelLoader,
  type ModelSink,
} from "../models/model-loader.ts";
import type { TextureData } from "../terrain/texture-data.ts";
import type { IconImage } from "../units/icon-atlas.ts";
import { LoadBudget } from "./load-budget.ts";

/** How icon images are read: fetch(path) gives a file's bytes or null; decode makes RGBA8 of them. */
export interface IconAssets {
  fetch(path: string): Promise<Uint8Array | null>;
  decode(bytes: Uint8Array, path: string): Promise<IconImage>;
}

/** How the crater atlas is read: fetch(path) gives a file's bytes or null; parse makes a texture of the atlas. */
export interface CraterAssets {
  fetch(path: string): Promise<Uint8Array | null>;
  parseAtlas(bytes: Uint8Array): Promise<TextureData>;
}

/** Where loaded assets go on the backend. */
export interface AssetSinks {
  models: ModelSink;
  /** Writes one icon's pixels into its cell of the atlas. */
  setIconCell(cell: number, pixels: Uint8Array): void;
  /** The crater atlases (BAR's decal atlas and its normals, craters.ts). */
  setCraterAtlas(colour: TextureData, normals: TextureData): void;
}

/** Bytes of files the loader may take per drawn frame: about 120 MB/s at 60 frames a second. */
export const DEFAULT_LOAD_BYTES_PER_FRAME = 2 << 20;

/**
 * `models` until `disposed()`; after that nothing reaches it, so that loads still
 * in flight when the backend was disposed make no GPU resource again.
 */
export function modelsUntil(models: ModelSink, disposed: () => boolean): ModelSink {
  return {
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

export class AssetLoading implements FrameListener {
  iconsFailed = 0;
  definitionsSeen = 0; // definitions with a unit seen so far
  private readonly builder: FrameBuilder;
  private readonly sinks: AssetSinks;
  private disposed = false;
  private loader: ModelLoader | null = null;
  private budget: LoadBudget | null = null;
  private readonly defsSeen: Uint8Array;
  private readonly featureDefsSeen: Uint8Array;
  private iconAssets: IconAssets | null = null;
  private readonly iconsAsked = new Set<string>();
  private iconLoads: Promise<void> = Promise.resolve();

  constructor(builder: FrameBuilder, sinks: AssetSinks) {
    this.builder = builder;
    this.sinks = { ...sinks, models: modelsUntil(sinks.models, () => this.disposed) };
    this.defsSeen = new Uint8Array(builder.shapes.count);
    this.featureDefsSeen = new Uint8Array(builder.featureShapes.count);
  }

  /** Nothing loaded from now on reaches the backend. */
  dispose(): void {
    this.disposed = true;
  }

  // From now on, loads the model of every unit definition that has units (and,
  // with features, of every feature definition that has features) with these
  // readers. With normals, each model's normal map is loaded too.
  // A frame lets `bytesPerFrame` bytes of files in (0: no limit): see load-budget.ts.
  // `concurrency` files are fetched at a time (model-loader.ts).
  enableModels(
    assets: ModelAssets,
    normals: boolean,
    { bytesPerFrame = DEFAULT_LOAD_BYTES_PER_FRAME, concurrency = 1 } = {},
  ): void {
    this.budget = bytesPerFrame > 0 ? new LoadBudget(bytesPerFrame) : null;
    this.loader ??= new ModelLoader(
      assets,
      this.sinks.models,
      (key, mesh) => this.builder.addModel(key, mesh),
      this.budget,
      { concurrency },
    );
    this.loader.normals = normals;
    this.askForModels(); // the units already seen (a dumped frame has no next one)
    this.askForProjectileModels(true);
    this.askForLiveFeatureModels();
  }

  // Loads the icon of each unit definition drawn, through `assets`.
  enableIcons(assets: IconAssets): void {
    this.iconAssets = assets;
    this.askForIcons();
  }

  get loaderStats(): LoaderStats | null {
    return this.loader?.stats ?? null;
  }

  // Whether every model asked for so far is loaded (or failed).
  async modelsSettled(): Promise<void> {
    await this.loader?.settled();
  }

  // Whether every icon image asked for so far is loaded (or failed).
  async iconsSettled(): Promise<void> {
    await this.iconLoads;
  }

  /**
   * Loads the crater atlas and its table through `assets`; the craters are drawn
   * once both are in. Resolves when they are (or failed: then none are drawn).
   */
  async enableCraters(assets: CraterAssets): Promise<void> {
    const [table, atlas, normals] = await Promise.all(
      [DECAL_ATLAS_TABLE, DECAL_ATLAS, DECAL_NORMALS].map((path) => assets.fetch(path)),
    );
    if (!table || !atlas || !normals) return;
    const textures = await Promise.all([assets.parseAtlas(atlas), assets.parseAtlas(normals)]);
    if (this.disposed) return;
    this.sinks.setCraterAtlas(...textures);
    this.builder.frame.craters.setAtlas(atlasRects(new TextDecoder().decode(table)));
  }

  /** A frame was drawn: the loader may take its share of files. */
  frameDrawn(): void {
    this.budget?.frame();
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

  // Asks the loader for the model of each definition seen for the first time.
  private askForModels(): void {
    const { loader } = this;
    const { mirror, unitDefs } = this.builder;
    if (!loader) return;
    for (let i = 0; i < mirror.count; i++) {
      const def = mirror.def[mirror.ids[i] as number] as number;
      if (def >= this.defsSeen.length || this.defsSeen[def] === 1) continue;
      this.defsSeen[def] = 1;
      this.definitionsSeen++;
      loader.want(def, unitDefs[def]?.model ?? "");
    }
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
    const load = this.loadIcon(assets, bitmap).catch(() => {
      this.iconsFailed++;
    });
    this.iconLoads = Promise.all([this.iconLoads, load]).then(() => undefined);
  }

  private async loadIcon(assets: IconAssets, bitmap: string): Promise<void> {
    const bytes = await assets.fetch(bitmap);
    if (!bytes) throw new Error(`icon ${bitmap}: not found`);
    const placed = this.builder.icons.add(bitmap, await assets.decode(bytes, bitmap));
    if (placed && !this.disposed) this.sinks.setIconCell(placed.cell, placed.pixels);
  }
}
