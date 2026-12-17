// The block as a whole: the dimensions chosen when it is made and where each
// region lies. The header's offsets, the frame slots' size and the block's size
// follow from them; so do the regions a recording copies by their sequence.
import { constant, dimension, type Item, region, section } from "../schema.ts";

export const blockConstants: Item[] = [
  section("Regions"),
  constant("REGION_ALIGNMENT", "size", 64, "bytes a region's offset is a multiple of"),
  constant("FRAME_SLOTS", "u32", 2, "frame slots: one being written, one to read"),
  constant(
    "SLOT_RECORDS_PER_UNIT",
    "u32",
    2,
    "unit records a frame slot holds per unit: every unit, and as many removed in the frame",
  ),
];

export const dimensions = [
  dimension("maxUnits", "u32", "units at once (unit ids are below it)"),
  dimension("heightmapWidth", "u32", "heights per row"),
  dimension("heightmapHeight", "u32", "rows of heights"),
  dimension("squareSize", "f32", "elmos between heights"),
  dimension("unitDefCount", "u32", "records in the unit definition table (highest id + 1)"),
  dimension("teamCount", "u32", "records in the team, team state and team statistics tables"),
  dimension("pieceCapacity", "u32", "piece records in the pool"),
  dimension("weaponDefCount", "u32", "records in the weapon definition table"),
  dimension("projectileCapacity", "u32", "projectile slots"),
  dimension("eventCapacity", "u32", "event records in the ring (a power of two, or 0)"),
  dimension("featureDefCount", "u32", "records in the feature definition table"),
  dimension("featureCapacity", "u32", "feature slots (feature ids are below it)"),
  dimension("iconTypeCount", "u32", "records in the icon type table"),
  dimension("builderCapacity", "u32", "records the builder list holds"),
  dimension("playerCount", "u32", "records in the player table"),
  dimension("gridWidth", "u32", "the view's line-of-sight grid, in cells"),
  dimension("gridHeight", "u32", "the view's line-of-sight grid, in cells"),
  dimension("gridCellSize", "f32", "elmos per cell of the grid"),
  dimension("statisticsHistoryFrames", "u32", "the engine's team statistics history interval"),
  dimension("gameEventCapacity", "u32", "records the game event log holds"),
  dimension("soundItemCount", "u32", "records in the sound item table (with record 0)"),
  dimension("terrainChangeCapacity", "u32", "records the terrain log holds (a power of two)"),
];

const table = (record: string, count: string) => ({
  head: "TableHeader",
  element: record,
  count: [count],
  recording: "table" as const,
});

export const regions = [
  region("cameraIn", "the renderer's camera", { head: "CameraRecord", packed: true }),
  region("cameraEcho", "the last camera the engine side read", {
    head: "CameraRecord",
    packed: true,
  }),
  region("playbackIn", "the renderer's playback request", {
    head: "PlaybackRequest",
    packed: true,
  }),
  region("playbackStatus", "the playback status", { head: "PlaybackStatus", packed: true }),
  region("assetRequest", "the renderer's asset request", { head: "AssetRequest", packed: true }),
  region("assetResponse", "the asset response", { head: "AssetResponse", packed: true }),
  region("mapInfo", "the map description", { head: "MapInfoRecord", recording: "once" }),
  region("lighting", "the lighting record", { head: "LightingRecord", recording: "once" }),
  region("heightmap", "the current heights, row by row (the terrain log names rewrites)", {
    element: "f32",
    count: ["heightmapWidth", "heightmapHeight"],
  }),
  region("unitDefs", "the unit definition table", table("UnitDefRecord", "unitDefCount")),
  region("teams", "the team table", table("TeamRecord", "teamCount")),
  region("frameSlot", "the frame slots", {
    head: "FrameSlotHeader",
    element: "UnitRecord",
    count: ["SLOT_RECORDS_PER_UNIT", "maxUnits"],
    copies: "FRAME_SLOTS",
  }),
  region("pieceDirectory", "the piece directory: an entry per unit id", {
    element: "PieceDirectoryEntry",
    count: ["maxUnits"],
  }),
  region("piecePool", "the piece pool", { element: "PieceRecord", count: ["pieceCapacity"] }),
  region("weaponDefs", "the weapon definition table", table("WeaponDefRecord", "weaponDefCount")),
  region("projectiles", "the projectile table", {
    head: "ProjectileTableHeader",
    element: "ProjectileRecord",
    count: ["projectileCapacity"],
  }),
  region("events", "the event ring", {
    head: "EventRingHeader",
    element: "EventRecord",
    count: ["eventCapacity"],
  }),
  region(
    "featureDefs",
    "the feature definition table",
    table("FeatureDefRecord", "featureDefCount"),
  ),
  region("features", "the feature table", {
    head: "FeatureTableHeader",
    element: "FeatureRecord",
    count: ["featureCapacity"],
  }),
  region("iconTypes", "the icon type table", table("IconTypeRecord", "iconTypeCount")),
  region("builders", "the builder list", {
    head: "BuilderListHeader",
    element: "BuilderRecord",
    count: ["builderCapacity"],
    recording: "sequence",
  }),
  region("ground", "the ground record", { head: "GroundRecord", recording: "once" }),
  region("teamStates", "the team state table", {
    head: "TeamStateHeader",
    element: "TeamStateRecord",
    count: ["teamCount"],
    recording: "sequence",
  }),
  region("players", "the player table", {
    head: "TableHeader",
    element: "PlayerRecord",
    count: ["playerCount"],
    recording: "sequence",
  }),
  region("viewRequest", "the renderer's view request", { head: "ViewRequest" }),
  region("view", "the view's status (where its parts are)", {
    head: "ViewStatus",
    recording: "once",
  }),
  region("viewUnitFlags", "the view's unit flags: a byte per unit id", {
    head: "ViewPartHeader",
    element: "u8",
    count: ["maxUnits"],
    packed: true,
  }),
  region("viewGrid", "the view's grid: a byte per cell", {
    head: "ViewPartHeader",
    element: "u8",
    count: ["gridWidth", "gridHeight"],
  }),
  region("viewRadar", "the view's radar errors", {
    head: "ViewPartHeader",
    element: "RadarErrorRecord",
    count: ["maxUnits"],
  }),
  region("detailsRequest", "the renderer's details request", { head: "DetailsRequest" }),
  region("details", "the details answer", { head: "DetailsAnswer" }),
  region("teamStatistics", "the team statistics table", {
    head: "TeamStatisticsHeader",
    element: "TeamStatisticsRecord",
    count: ["teamCount"],
    recording: "sequence",
  }),
  region("gameEvents", "the game event log", {
    head: "GameEventLogHeader",
    element: "GameEventRecord",
    count: ["gameEventCapacity"],
    recording: "sequence",
  }),
  region("soundItems", "the sound item table", table("SoundItemRecord", "soundItemCount")),
  region("water", "the water record", { head: "WaterRecord", recording: "once" }),
  region("ordersRequest", "the renderer's orders request", { head: "OrdersRequest" }),
  region("orders", "the orders answer", { head: "OrdersAnswer" }),
  region("terrain", "the terrain log: the heightmap's rectangles rewritten", {
    head: "TerrainLogHeader",
    element: "TerrainChangeRecord",
    count: ["terrainChangeCapacity"],
  }),
];
