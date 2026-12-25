// The scene: the render interface's reader, the frame builder and everything else
// both backends share (camera, effects, overlays, terrain, the viewer), without GPU code.

export { CAMERA_KEYS, type CameraSettings, PLAY_CAMERA_KEYS } from "./camera/camera-input.ts";
export { CameraTouch, groundPoint } from "./camera/camera-touch.ts";
export type { Terrain } from "./camera/ground-hit.ts";
export { FramePulse } from "./diagnostics/frame-pulse.ts";
export {
  census,
  classCentre,
  classExtent,
  colourMatch,
  colourVariety,
  highestMask,
  maskOverlap,
  meanDifference,
  PixelClass,
  type PixelImage,
  teamMaskedColour,
} from "./diagnostics/pixel-census.ts";
export { BEAM_FLOATS, BeamFloat, type BeamInstances } from "./effects/beams.ts";
export { BLAST_STYLES } from "./effects/blast-styles.ts";
export {
  type CloudInstances,
  GROUND_CAPACITY,
  GROUND_CELLS,
  type GroundParticles,
  PARTICLE_CAPACITY,
  SMALL_GROUND_CELLS,
} from "./effects/clouds.ts";
export {
  CRATER_FLOATS,
  type Craters,
  DECAL_ATLAS,
  DECAL_ATLAS_TABLE,
  DECAL_NORMALS,
} from "./effects/craters.ts";
export { FIRE_CAPACITY, FIRE_FLOATS } from "./effects/fire-particles.ts";
export type { Fires } from "./effects/fires.ts";
export { JET_FLOATS, type Jet, Jets, type JetTable } from "./effects/jets.ts";
export { LIGHT_FLOATS, type LightInstances } from "./effects/lights.ts";
export { ORB_FLOATS, ORB_RINGS, ORB_SIDES, type Orb, Orbs, type OrbTable } from "./effects/orbs.ts";
export { FLAT, PARTICLE_FLOATS, ParticleFloat, Shape } from "./effects/particle-systems.ts";
export { SHARD_FLOATS, SHARD_VERTICES, type ShardInstances } from "./effects/shards.ts";
export {
  EFFECT_CAPACITY,
  EFFECT_FLOATS,
  EffectFloat,
  type EffectInstances,
  PROJECTILE_FLOATS,
  ProjectileFloat,
  type ProjectileInstances,
} from "./effects/shot-instances.ts";
export { TRAIL_CAPACITY, TRAIL_FLOATS, type TrailInstances } from "./effects/smoke-trails.ts";
export { SNOW_FLAKES, SNOW_FLOATS, type Snow } from "./effects/snow.ts";
export { SPARK_FLOATS, SPARK_PIECES, SPARK_STREAKS, SparkInstances } from "./effects/sparks.ts";
export type { Beat, Wake, WakeTable } from "./effects/wakes.ts";
export { WATER_PARTICLE_FLOATS, type WaterParticles } from "./effects/water-particles.ts";
export type { WeaponTable } from "./effects/weapon-effects.ts";
export { WRECK_BEAM_FLOATS, type WreckBeams } from "./effects/wreck-beams.ts";
export { FOG_TEXELS_PER_CELL, fogFieldSize } from "./fog/fog-field.ts";
export type {
  Backend,
  BackendCaps,
  BackendFactory,
  DrawTarget,
  FrameSizes,
  FrameTimer,
  Lost,
} from "./frame/backend.ts";
export type { Colour, Frame } from "./frame/frame.ts";
export { type Heightmap, Mode, U, UNIFORM_FLOATS } from "./frame/frame-uniforms.ts";
export { grownSlots, MIN_SLOTS, slotsOf } from "./frame/growth.ts";
export { SHADER_CONSTANTS } from "./frame/shader-constants.ts";
export { SHADOW_TILE } from "./frame/shadow-view.ts";
export { type DrawTables, MAX_TEAMS, TableVersions, WEAPON_FLOATS } from "./frame/tables.ts";
export { MATTE_SURFACE, Surface } from "./models/feature-surface.ts";
export type { LevelIndex } from "./models/level-index.ts";
export type { LevelSink } from "./models/level-loader.ts";
export {
  type ModelSink,
  type ModelStats,
  modelPaths,
  texturePaths,
} from "./models/model-loader.ts";
export {
  type LevelMesh,
  MESH_VERTEX_FLOATS,
  type ModelMesh,
  meshBytes,
} from "./models/model-mesh.ts";
export { PALETTE_FLOATS, type PaletteStore } from "./models/palette-store.ts";
export {
  DEFAULT_SELECTION_ALPHA,
  type Discs,
  RING,
  RING_FLOATS,
} from "./overlays/discs.ts";
export {
  BUILDING_PLATE_CELLS,
  PLATE_ATLAS,
  PLATE_ATLAS_TABLE,
  PLATE_CELLS,
  PLATE_FLOATS,
  type PlateTable,
  plateRects,
} from "./overlays/ground-plates.ts";
export { DOT_FLOATS, MINIMAP_UNIFORM_FLOATS, type Minimap } from "./overlays/minimap.ts";
export {
  type MinimapShape,
  MinimapShapes,
  SHAPE_FLOATS,
  ShapeKind,
} from "./overlays/minimap-shapes.ts";
export { ORDER_SEGMENTS, type OrderLines, SEGMENT_FLOATS } from "./overlays/order-lines.ts";
export type { OrderPictures } from "./overlays/order-pictures.ts";
export { RANGE_RING, RANGE_RING_FLOATS, RangeRings } from "./overlays/range-rings.ts";
export { SHADOW_SHAPE_CELLS, SHADOW_SHAPE_FLOATS } from "./overlays/shadow-shapes.ts";
export { CONTACT_FLOATS } from "./overlays/unit-contacts.ts";
export type { UnitMark, UnitMarks } from "./overlays/unit-marks.ts";
export type { WreckPlate, WreckTable } from "./overlays/wreck-plates.ts";
export { type Answer, AnswerChannel, AnswerStatus } from "./reader/answer-channel.ts";
export { compactBlockCopy } from "./reader/block-copy.ts";
export {
  CommandChannel,
  CommandId,
  KeyEdge,
  optionsOf,
  SelectMode,
  TargetKind,
} from "./reader/command-channel.ts";
export {
  FrameCopy,
  InterfaceReader,
  locate,
  type MemorySource,
  newCameraEcho,
  PieceCopy,
  type Playback,
} from "./reader/interface-reader.ts";
export { GameEventKind, ShotKind } from "./reader/layout.ts";
export { headingQuaternion } from "./reader/orientation.ts";
export { readField, type Values, writeRecord } from "./reader/record-fields.ts";
export type { GroundRecord, MapInfoRecord } from "./reader/records.ts";
// The render interface's definition (generated).
export * as RenderInterface from "./reader/render-interface.generated.ts";
export { EventCopy, ProjectileCopy, projectileAt } from "./reader/shot-copies.ts";
export type { TeamStatistics } from "./reader/statistics-records.ts";
export { UiChannelReader } from "./reader/ui-channel.ts";
export type { ViewCopy } from "./reader/view-copy.ts";
export type { EdgeView } from "./terrain/edge-view.ts";
export {
  GROUND_UNIFORM_BYTES,
  GroundBlock,
  type GroundTextures,
  groundBytes,
  type TileArray,
  tileShape,
} from "./terrain/ground-data.ts";
export { type GroundForm, groundForm } from "./terrain/ground-form.ts";
export { groundLevelSetting, steppedDown } from "./terrain/ground-level.ts";
export { MATTER_SIZE, MATTERS, type Matter, matterTexture } from "./terrain/ground-matter.ts";
export { groundNormals, groundNormalsIn } from "./terrain/ground-normals.ts";
export { GroundShade } from "./terrain/ground-shade.ts";
export { matterMapSize, matterPart, type Part as MatterPart } from "./terrain/matter-parts.ts";
export { type TerrainPatches, TILE_LEVELS, TILE_WORDS, terrainPatches } from "./terrain/terrain.ts";
export {
  boundsOf,
  grownRect,
  TerrainCopy,
  type TerrainRect,
  uploadsOf,
} from "./terrain/terrain-copy.ts";
export { TerrainLod } from "./terrain/terrain-lod.ts";
export { patchVertex } from "./terrain/terrain-patch.ts";
export {
  blockOf,
  copyExtent,
  levelRegion,
  solidTexture,
  type TextureData,
  type TextureLevelData,
  textureBytes,
  textureSize,
} from "./terrain/texture-data.ts";
export { hasHoles } from "./terrain/texture-holes.ts";
export { parseWaterLook } from "./terrain/water-look.ts";
export { type BuildStreams, STREAM_FLOATS, STREAM_PARTICLES } from "./units/build-streams.ts";
export { type FeatureBatches, TREE_SHAPE } from "./units/feature-batches.ts";
export {
  ATLAS_CELLS,
  ATLAS_LEVELS,
  ATLAS_SIZE,
  CELL,
  cellLevels,
  cellOrigin,
} from "./units/icon-atlas.ts";
export type { InstanceRanges } from "./units/instance-ranges.ts";
export { OWN_MODEL } from "./units/level-choice.ts";
export { NOISE_SIDE, noiseVolume } from "./units/noise-volume.ts";
export type { UnitBar } from "./units/unit-bars.ts";
export {
  BAR_FLOATS,
  BAR_VERTICES,
  ICON_FLOATS,
  INSTANCE_FLOATS,
  type UnitBatches,
} from "./units/unit-batches.ts";
export type { UnitState } from "./units/unit-states.ts";
export { Seen } from "./units/unit-visibility.ts";
export type { WreckBar } from "./units/wreck-bars.ts";
export {
  type Measured,
  ProfileWatch,
  profileFor,
  profileSetting,
  startingProfile,
} from "./viewer/device-profile.ts";
export {
  DEFAULT_PRESET,
  Effect,
  isPreset,
  MATTER_LOOKS,
  PRESETS,
  preset,
  type Quality,
  type ShadowKind,
} from "./viewer/quality.ts";
export { renderScaleFor, scaleSetting } from "./viewer/render-scale.ts";
export {
  type Choice,
  chooseRenderer,
  lostMessage,
  type Renderer,
  rendererSetting,
  type WebGpuStatus,
} from "./viewer/renderer-choice.ts";
export { type Capture, Viewer } from "./viewer/viewer.ts";
export type { Drawn, Point } from "./viewer/viewer-state.ts";
export { waveTexture } from "./water/wave-texture.ts";
