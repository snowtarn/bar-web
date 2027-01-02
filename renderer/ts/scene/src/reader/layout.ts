// The renderer's view of the render interface's layout. Every offset, size and
// value comes from the generated module (render-interface.generated.ts, made
// from interface/src/definition); this file only names what the reader uses:
// short aliases of records, and word indices of the records it reads as 32-bit
// words (where several small fields share a word, the word is named for them).

import {
  BuilderListHeader,
  BuilderRecord,
  CameraRecord,
  CommandRecord,
  DetailsAnswer,
  EventRecord,
  EventRingHeader,
  FeatureDefRecord,
  FeatureRecord,
  FeatureTableHeader,
  FrameSlotHeader,
  GameEventRecord as GameEventFields,
  GameEventLogHeader,
  GROUND_NAME_BYTES,
  GroundRecord,
  IconTypeRecord,
  LightingRecord,
  MapInfoRecord,
  PieceDirectoryEntry,
  PieceRecord,
  ProjectileRecord,
  ProjectileTableHeader,
  RadarErrorRecord,
  SoundItemRecord,
  TableHeader,
  TeamRecord,
  TeamStateHeader,
  TeamStatisticsRecord as TeamStatisticsFields,
  TeamStatisticsHeader,
  TerrainChangeRecord,
  TerrainLogHeader,
  UnitDefRecord,
  UnitRecord,
  ViewPartHeader,
  WaterRecord,
  WeaponDefRecord,
} from "./render-interface.generated.ts";

export {
  AssetRequest,
  AssetResponse,
  AssetStatus,
  BuildAction,
  BuildTarget,
  DefFlags,
  DetailsFlags,
  DetailsRequest,
  DetailsStatus,
  EventType,
  ExplosionEventFlags,
  FeatureDefFlags,
  FeatureEventFlags,
  FeatureFlags,
  Flags,
  FRACTION_SCALE,
  GameEventKind,
  GridBits,
  GroundFlags,
  Header,
  IconTypeFlags,
  LAYOUT_VERSION,
  LIVE_VERSION,
  Locator,
  MAGIC,
  MAX_DETAIL_COMMANDS,
  MAX_NANO_PIECES,
  MAX_ORDER_UNITS,
  MapFlags,
  NO_ALLY_TEAM,
  NO_NANO_PIECE,
  NO_TEAM,
  NO_UNIT,
  NO_WEAPON,
  ORDER_POOL_RECORDS,
  ORIENTATION_SCALE,
  OrdersAnswer,
  OrdersEntry,
  OrdersRequest,
  OrdersStatus,
  PIECE_ANGLE_STEP,
  PIECE_TRANSLATION_STEP,
  PieceFlags,
  PlaybackRequest,
  PlaybackStatus,
  PlayerFlags,
  PlayerRecord,
  ProjectileFlags,
  ShotKind,
  SoundChannel,
  SoundEventFlags,
  SoundItemFlags,
  State,
  TeamFlags,
  TeamStateFlags,
  TeamStateRecord,
  ViewFlags,
  ViewRequest,
  ViewStatus,
  WaterFlags,
  WeaponFlags,
} from "./render-interface.generated.ts";

const word = (byteOffset: number) => byteOffset / 4;

export const FrameSlot = FrameSlotHeader;
export const Camera = CameraRecord;
export const MapInfo = MapInfoRecord;
export const Lighting = LightingRecord;
export const Table = TableHeader;
export const UnitDef = { ...UnitDefRecord, textureBytes: UnitDefRecord.texturesBytes } as const;
export const Team = TeamRecord;
export const WeaponDef = WeaponDefRecord;
export const ProjectileTable = ProjectileTableHeader;
export const EventRing = EventRingHeader;
export const TerrainLog = TerrainLogHeader;
export const TerrainChange = TerrainChangeRecord;
export const FeatureDef = {
  ...FeatureDefRecord,
  textureBytes: FeatureDefRecord.texturesBytes,
} as const;
export const FeatureTable = FeatureTableHeader;
export const IconType = IconTypeRecord;
export const BuilderList = BuilderListHeader;
export const Ground = { ...GroundRecord, nameBytes: GROUND_NAME_BYTES } as const;
export const TeamStates = TeamStateHeader;
export const ViewPart = ViewPartHeader;
export const TeamStatistics = TeamStatisticsHeader;
export const GameEvents = { ...GameEventLogHeader, headerBytes: GameEventLogHeader.bytes } as const;
export const SoundItem = SoundItemRecord;
export const Water = WaterRecord;

// A unit record read as words: word 1 packs unitDefId (bits 0-15), team (16-23)
// and flags (24-31); words 5 and 6 the orientation quaternion's x | y << 16 and
// z | w << 16 (signed, in 1/ORIENTATION_SCALE); word 7 health (bits 0-15) and
// build progress (16-31), in 1/FRACTION_SCALE.
export const UNIT_RECORD_WORDS = word(UnitRecord.bytes);
export const UnitWord = {
  id: word(UnitRecord.id),
  defTeamFlags: word(UnitRecord.unitDefId),
  x: word(UnitRecord.x),
  y: word(UnitRecord.y),
  z: word(UnitRecord.z),
  orientationXY: word(UnitRecord.orientation),
  orientationZW: word(UnitRecord.orientation) + 1,
  healthBuild: word(UnitRecord.health),
} as const;

const TEAM_SHIFT = 8 * (UnitRecord.team % 4);
const FLAGS_SHIFT = 8 * (UnitRecord.flags % 4);

/** The low and high signed 16-bit halves of a word. */
export function lowHalf(word: number): number {
  return (word << 16) >> 16;
}

export function highHalf(word: number): number {
  return word >> 16;
}

export function unitDefId(defTeamFlags: number): number {
  return defTeamFlags & 0xffff;
}

export function team(defTeamFlags: number): number {
  return (defTeamFlags >>> TEAM_SHIFT) & 0xff;
}

export function flags(defTeamFlags: number): number {
  return defTeamFlags >>> FLAGS_SHIFT;
}

// A unit's entry in the piece directory: word 3 packs pieceCount (bits 0-15)
// and unitDefId (16-31).
export const PieceEntry = {
  sequence: PieceDirectoryEntry.sequence,
  frame: PieceDirectoryEntry.frame,
  firstRecord: PieceDirectoryEntry.firstRecord,
  countDef: PieceDirectoryEntry.pieceCount,
  bytes: PieceDirectoryEntry.bytes,
} as const;

// A piece record as words: words 0-2 pack six signed 16-bit values
// (translation x, y, z, then the Euler angles x, y, z); word 3 is flags.
export const PIECE_RECORD_WORDS = word(PieceRecord.bytes);

// A projectile record as words: word 3 packs kind (bits 0-7), team (8-15) and
// weaponDefId (16-31). position(t) = position + k velocity + acceleration
// k (k + 1) / 2 with k = t - frame (frames).
export const PROJECTILE_RECORD_WORDS = word(ProjectileRecord.bytes);
export const ProjectileWord = {
  sequence: word(ProjectileRecord.sequence),
  frame: word(ProjectileRecord.frame),
  id: word(ProjectileRecord.id),
  kindTeamWeapon: word(ProjectileRecord.kind),
  position: word(ProjectileRecord.position),
  velocity: word(ProjectileRecord.velocity),
  acceleration: word(ProjectileRecord.acceleration),
  ownerId: word(ProjectileRecord.ownerId),
  createdFrame: word(ProjectileRecord.createdFrame),
  flags: word(ProjectileRecord.flags),
} as const;

// An event record as words: word 1 packs type (bits 0-7), kind (8-15) and
// weaponDefId (16-31); word 10 team (0-7), flags (8-15), duration (16-31).
export const EVENT_RECORD_WORDS = word(EventRecord.bytes);
export const EventWord = {
  frame: word(EventRecord.frame),
  typeKindWeapon: word(EventRecord.type),
  position: word(EventRecord.position),
  vector: word(EventRecord.vector),
  radius: word(EventRecord.radius),
  unitId: word(EventRecord.unitId),
  teamFlagsDuration: word(EventRecord.team),
  epoch: word(EventRecord.epoch),
} as const;

// A feature record as words: word 2 packs featureDefId (bits 0-15), team
// (16-23) and flags (24-31); words 6 and 7 the orientation as in a unit record.
export const FEATURE_RECORD_WORDS = word(FeatureRecord.bytes);
export const FeatureWord = {
  sequence: word(FeatureRecord.sequence),
  frame: word(FeatureRecord.frame),
  defTeamFlags: word(FeatureRecord.featureDefId),
  position: word(FeatureRecord.position),
  orientationXY: word(FeatureRecord.orientation),
  orientationZW: word(FeatureRecord.orientation) + 1,
} as const;

// A builder record as words: word 1 packs action (bits 0-7), targetType (8-15),
// nanoPieceCount (16-23), team (24-31); word 2 the four nano pieces' indices.
export const BUILDER_RECORD_WORDS = word(BuilderRecord.bytes);
export const BuilderWord = {
  builderId: word(BuilderRecord.builderId),
  actionTargetCountTeam: word(BuilderRecord.action),
  nanoPieces: word(BuilderRecord.nanoPieces),
  targetId: word(BuilderRecord.targetId),
  target: word(BuilderRecord.target),
  targetRadius: word(BuilderRecord.targetRadius),
} as const;

/** The values of each resource, in this order (Spring.GetTeamResources without sent and received). */
export const RESOURCE_VALUES = [
  "current",
  "storage",
  "pull",
  "income",
  "expense",
  "share",
  "excess",
] as const;

export const RADAR_ERROR_RECORD_WORDS = word(RadarErrorRecord.bytes); // id, then the error's x, y, z

// The details answer: word 5 packs unitDefId (bits 0-15), team (16-23), flags (24-31).
export const Details = {
  ...DetailsAnswer,
  defTeamFlags: DetailsAnswer.unitDefId,
  buildeeDef: DetailsAnswer.buildeeDefId,
} as const;
export const COMMAND_RECORD_WORDS = word(CommandRecord.bytes); // id, options, paramCount, params

// A team statistics record: its floats from `floats` on, then its whole
// numbers from `ints` on, in the orders below.
export const TeamStatisticsRecord = {
  flags: TeamStatisticsFields.flags,
  floats: TeamStatisticsFields.metalUsed,
  ints: TeamStatisticsFields.unitsProduced,
  bytes: TeamStatisticsFields.bytes,
} as const;
export const STATISTICS_FLOATS = [
  "metalUsed",
  "energyUsed",
  "metalProduced",
  "energyProduced",
  "metalExcess",
  "energyExcess",
  "metalReceived",
  "energyReceived",
  "metalSent",
  "energySent",
  "damageDealt",
  "damageReceived",
] as const;
export const STATISTICS_INTS = [
  "unitsProduced",
  "unitsDied",
  "unitsReceived",
  "unitsSent",
  "unitsCaptured",
  "unitsOutCaptured",
  "unitsKilled",
] as const;

// A game event record: word 1 packs kind | team << 8 | allyTeam << 16 (bytes).
export const GameEventRecord = { ...GameEventFields, kindTeamAlly: GameEventFields.kind } as const;
