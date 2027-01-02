// The team states, players and unit details as plain values, parsed from
// copies of their bytes (InterfaceReader makes the copies under their locks).
import {
  COMMAND_RECORD_WORDS,
  Details,
  DetailsFlags,
  DetailsStatus,
  MAX_DETAIL_COMMANDS,
  PlayerFlags,
  PlayerRecord,
  RESOURCE_VALUES,
  TeamStateFlags,
  TeamStateRecord,
  TeamStates as TeamStatesLayout,
} from "./layout.ts";
import { fixedString, tableRecords } from "./records.ts";

/** One resource of a team, as Spring.GetTeamResources gives it (without sent and received). */
export type Resource = Record<(typeof RESOURCE_VALUES)[number], number>;

export interface TeamState {
  team: number;
  present: boolean;
  dead: boolean;
  unitCount: number;
  metal: Resource;
  energy: Resource;
}

export interface TeamStates {
  windSpeed: number;
  frame: number;
  teams: TeamState[];
}

export interface PlayerInfo {
  id: number;
  team: number;
  present: boolean;
  spectator: boolean;
  active: boolean;
  fromDemo: boolean;
  desynced: boolean;
  cpuUsage: number; // 0..1
  ping: number; // milliseconds
  rank: number;
  country: string;
  name: string;
}

export interface CommandInfo {
  id: number; // negative: builds unit definition -id
  options: number;
  paramCount: number;
  params: number[]; // the first five
}

export interface UnitDetails {
  requestSequence: number;
  unitId: number;
  frame: number;
  found: boolean; // false: the engine side has no such unit
  unitDefId: number;
  team: number;
  beingBuilt: boolean;
  stunned: boolean;
  cloaked: boolean;
  factory: boolean;
  builder: boolean;
  health: number;
  maxHealth: number;
  experience: number;
  buildProgress: number;
  paralyzeDamage: number;
  metalMake: number;
  metalUse: number;
  energyMake: number;
  energyUse: number;
  buildeeId: number | null;
  buildeeDefId: number;
  buildeeProgress: number;
  commandCount: number;
  commands: CommandInfo[];
  /** A factory's orders for the units it makes. */
  rallyCount: number;
  rally: CommandInfo[];
  humanName: string;
  tooltip: string;
  buildPic: string;
}

function resource(view: DataView, offset: number): Resource {
  return Object.fromEntries(
    RESOURCE_VALUES.map((name, i) => [name, view.getFloat32(offset + 4 * i, true)]),
  ) as Resource;
}

/** The team state table's bytes (header and records). */
export function parseTeamStates(bytes: Uint8Array): TeamStates {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(TeamStatesLayout.count, true);
  const size = view.getUint32(TeamStatesLayout.recordBytes, true);
  const first = view.getUint32(TeamStatesLayout.recordsOffset, true);
  const teams = Array.from({ length: count }, (_, team) => {
    const at = first + team * size;
    const flags = view.getUint32(at + TeamStateRecord.flags, true);
    return {
      team,
      present: (flags & TeamStateFlags.Present) !== 0,
      dead: (flags & TeamStateFlags.Dead) !== 0,
      unitCount: view.getUint32(at + TeamStateRecord.unitCount, true),
      metal: resource(view, at + TeamStateRecord.metal),
      energy: resource(view, at + TeamStateRecord.energy),
    };
  });
  // Spring.GetWind's first three components are direction times strength.
  const wind = TeamStatesLayout.wind;
  const windSpeed = Math.hypot(
    view.getFloat32(wind, true),
    view.getFloat32(wind + 4, true),
    view.getFloat32(wind + 8, true),
  );
  return { frame: view.getInt32(TeamStatesLayout.frame, true), teams, windSpeed };
}

function parsePlayer(record: Uint8Array): PlayerInfo {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const flags = view.getUint32(PlayerRecord.flags, true);
  const has = (bit: number) => (flags & bit) !== 0;
  return {
    id: view.getUint32(PlayerRecord.id, true),
    team: view.getInt32(PlayerRecord.team, true),
    present: has(PlayerFlags.Present),
    spectator: has(PlayerFlags.Spectator),
    active: has(PlayerFlags.Active),
    fromDemo: has(PlayerFlags.FromDemo),
    desynced: has(PlayerFlags.Desynced),
    cpuUsage: view.getFloat32(PlayerRecord.cpuUsage, true),
    ping: view.getInt32(PlayerRecord.ping, true),
    rank: view.getInt32(PlayerRecord.rank, true),
    country: fixedString(record, PlayerRecord.country, PlayerRecord.countryBytes),
    name: fixedString(record, PlayerRecord.name, PlayerRecord.nameBytes),
  };
}

/** The player table's bytes (a table like the teams'). */
export function parsePlayers(bytes: Uint8Array): PlayerInfo[] {
  return tableRecords(bytes, parsePlayer);
}

// `count` command records from record `from` of the answer's commands.
function parseCommands(view: DataView, from: number, count: number): CommandInfo[] {
  const first = view.getUint32(Details.commandsOffset, true);
  const size = view.getUint32(Details.commandBytes, true) || COMMAND_RECORD_WORDS * 4;
  return Array.from({ length: count }, (_, i) => {
    const at = first + (from + i) * size;
    return {
      id: view.getInt32(at, true),
      options: view.getUint32(at + 4, true),
      paramCount: view.getUint32(at + 8, true),
      params: [0, 1, 2, 3, 4].map((k) => view.getFloat32(at + 12 + 4 * k, true)),
    };
  });
}

/** The details answer's bytes. */
export function parseDetails(bytes: Uint8Array): UnitDetails {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const f32 = (offset: number) => view.getFloat32(offset, true);
  const packed = view.getUint32(Details.defTeamFlags, true);
  const flags = packed >>> 24;
  const has = (bit: number) => (flags & bit) !== 0;
  const buildee = view.getUint32(Details.buildeeId, true);
  const text = (offset: number, length: number) => fixedString(bytes, offset, length);
  const written = Math.min(view.getUint32(Details.commandsWritten, true), MAX_DETAIL_COMMANDS);
  const rally = Math.min(view.getUint32(Details.rallyWritten, true), MAX_DETAIL_COMMANDS - written);
  return {
    requestSequence: view.getUint32(Details.requestSequence, true),
    unitId: view.getUint32(Details.unitId, true),
    frame: view.getInt32(Details.frame, true),
    found: view.getUint32(Details.status, true) === DetailsStatus.Ok,
    unitDefId: packed & 0xffff,
    team: (packed >>> 16) & 0xff,
    beingBuilt: has(DetailsFlags.BeingBuilt),
    stunned: has(DetailsFlags.Stunned),
    cloaked: has(DetailsFlags.Cloaked),
    factory: has(DetailsFlags.Factory),
    builder: has(DetailsFlags.Builder),
    health: f32(Details.health),
    maxHealth: f32(Details.maxHealth),
    experience: f32(Details.experience),
    buildProgress: f32(Details.buildProgress),
    paralyzeDamage: f32(Details.paralyzeDamage),
    metalMake: f32(Details.resources),
    metalUse: f32(Details.resources + 4),
    energyMake: f32(Details.resources + 8),
    energyUse: f32(Details.resources + 12),
    buildeeId: buildee === 0xffffffff ? null : buildee,
    buildeeDefId: view.getUint32(Details.buildeeDef, true) & 0xffff,
    buildeeProgress: f32(Details.buildeeProgress),
    commandCount: view.getUint32(Details.commandCount, true),
    commands: parseCommands(view, 0, written),
    rallyCount: view.getUint32(Details.rallyCount, true),
    rally: parseCommands(view, written, rally),
    humanName: text(Details.humanName, Details.humanNameBytes),
    tooltip: text(Details.tooltip, Details.tooltipBytes),
    buildPic: text(Details.buildPic, Details.buildPicBytes),
  };
}
