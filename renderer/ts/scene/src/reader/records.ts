// Parsers for the render interface's descriptive records: the map, the unit
// definition and team tables. They read from a plain (not shared) copy of the
// bytes, which the reader makes under the record's sequence lock.
import {
  DefFlags,
  FeatureDef,
  FeatureDefFlags,
  Ground,
  GroundFlags,
  IconType,
  IconTypeFlags,
  Lighting,
  MapFlags,
  MapInfo,
  Table,
  Team,
  TeamFlags,
  UnitDef,
  WeaponDef,
  WeaponFlags,
} from "./layout.ts";

export interface MapInfoRecord {
  hasWater: boolean;
  voidWater: boolean;
  minHeight: number;
  maxHeight: number;
  waterSurfaceColour: [number, number, number];
  waterPlaneColour: [number, number, number];
  name: string;
  fileName: string;
}

// The map's light for models.
export interface LightingRecord {
  sunDirection: [number, number, number];
  specularExponent: number;
  modelAmbient: [number, number, number];
  modelDiffuse: [number, number, number];
  modelSpecular: [number, number, number];
}

/** What the map's ground is drawn with besides its tiles; empty names: none. */
export interface GroundRecord {
  diffuseAlpha: boolean; // the splat normals' alpha is a detail colour
  splatScales: [number, number, number, number]; // repeats per elmo
  splatMults: [number, number, number, number];
  ambient: [number, number, number];
  diffuse: [number, number, number];
  specular: [number, number, number];
  detailTex: string;
  splatDistrTex: string;
  splatDetailNormalTex: [string, string, string, string];
  blendNormalsTex: string;
  /** The sun's highlight over the map: colour (RGB) and exponent (A × 16); empty: none. */
  specularTex: string;
}

export interface UnitDefInfo {
  id: number;
  present: boolean;
  modelKnown: boolean;
  canFly: boolean;
  building: boolean;
  footprintX: number;
  footprintZ: number;
  height: number;
  radius: number;
  iconType: number; // its record in the icon type table
  techLevel: number; // customParams.techlevel (0: none given)
  commander: boolean; // customParams.iscommander
  name: string;
  model: string;
  textures: [string, string];
}

// How the game draws a unit far away (its icontypes.lua).
export interface IconTypeInfo {
  present: boolean;
  radiusAdjust: boolean; // the size scales with the unit's radius / 30
  size: number;
  distance: number;
  drawOrder: number;
  texCoords: [number, number, number, number];
  name: string;
  bitmap: string;
}

export interface TeamInfo {
  id: number;
  present: boolean;
  gaia: boolean;
  ai: boolean;
  allyTeam: number;
  colour: [number, number, number]; // 0..1
  name: string;
}

// A weapon definition: what its shots look like.
export interface WeaponDefInfo {
  id: number;
  present: boolean;
  harmless: boolean; // damages nothing: an effect such as a footstep, not a hit
  nuclear: boolean; // customParams.nuclear
  paralyser: boolean; // it only paralyses; known where its damage is
  damage: number; // the highest to an armour class; 0: not known (older recordings)
  kind: number; // ShotKind
  colour: [number, number, number]; // 0..1
  size: number;
  thickness: number;
  areaOfEffect: number; // damage radius
  range: number;
  name: string;
  model: string; // the model its projectiles are drawn as; "" for none
}

// A feature definition: wrecks, rocks, trees.
export interface FeatureDefInfo {
  id: number;
  present: boolean;
  modelKnown: boolean;
  tree: boolean; // drawn by the engine as one of its tree types (no model)
  notDrawn: boolean;
  treeType: number;
  footprintX: number;
  footprintZ: number;
  height: number;
  radius: number;
  name: string;
  model: string;
  textures: [string, string];
}

const decoder = new TextDecoder();

// A NUL-padded UTF-8 field.
export function fixedString(bytes: Uint8Array, offset: number, length: number): string {
  const field = bytes.subarray(offset, offset + length);
  const end = field.indexOf(0);
  return decoder.decode(end < 0 ? field : field.subarray(0, end));
}

function vec3(view: DataView, offset: number): [number, number, number] {
  return [0, 4, 8].map((d) => view.getFloat32(offset + d, true)) as [number, number, number];
}

function vec4(view: DataView, offset: number): [number, number, number, number] {
  return [0, 4, 8, 12].map((d) => view.getFloat32(offset + d, true)) as [
    number,
    number,
    number,
    number,
  ];
}

export function parseGround(bytes: Uint8Array): GroundRecord {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const name = (offset: number) => fixedString(bytes, offset, Ground.nameBytes);
  const normals = [0, 1, 2, 3].map((i) => name(Ground.splatDetailNormalTex + i * Ground.nameBytes));
  return {
    diffuseAlpha: (view.getUint32(Ground.flags, true) & GroundFlags.DiffuseAlpha) !== 0,
    splatScales: vec4(view, Ground.splatScales),
    splatMults: vec4(view, Ground.splatMults),
    ambient: vec3(view, Ground.ambient),
    diffuse: vec3(view, Ground.diffuse),
    specular: vec3(view, Ground.specular),
    detailTex: name(Ground.detailTex),
    splatDistrTex: name(Ground.splatDistrTex),
    splatDetailNormalTex: normals as [string, string, string, string],
    blendNormalsTex: name(Ground.blendNormalsTex),
    specularTex: name(Ground.specularTex),
  };
}

export function parseMapInfo(bytes: Uint8Array): MapInfoRecord {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flags = view.getUint32(MapInfo.flags, true);
  return {
    hasWater: (flags & MapFlags.HasWater) !== 0,
    voidWater: (flags & MapFlags.VoidWater) !== 0,
    minHeight: view.getFloat32(MapInfo.minHeight, true),
    maxHeight: view.getFloat32(MapInfo.maxHeight, true),
    waterSurfaceColour: vec3(view, MapInfo.waterSurfaceColour),
    waterPlaneColour: vec3(view, MapInfo.waterPlaneColour),
    name: fixedString(bytes, MapInfo.name, MapInfo.nameBytes),
    fileName: fixedString(bytes, MapInfo.fileName, MapInfo.fileNameBytes),
  };
}

export function parseLighting(bytes: Uint8Array): LightingRecord {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    sunDirection: vec3(view, Lighting.sunDirection),
    specularExponent: view.getFloat32(Lighting.specularExponent, true),
    modelAmbient: vec3(view, Lighting.modelAmbient),
    modelDiffuse: vec3(view, Lighting.modelDiffuse),
    modelSpecular: vec3(view, Lighting.modelSpecular),
  };
}

// The records of a table copy (its 16-byte header first), one per id.
export function tableRecords<T>(bytes: Uint8Array, parse: (record: Uint8Array) => T): T[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(Table.count, true);
  const size = view.getUint32(Table.recordBytes, true);
  const first = view.getUint32(Table.recordsOffset, true);
  return Array.from({ length: count }, (_, i) =>
    parse(bytes.subarray(first + i * size, first + (i + 1) * size)),
  );
}

function parseUnitDef(record: Uint8Array): UnitDefInfo {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const flags = view.getUint32(UnitDef.flags, true);
  const texture = (i: number) =>
    fixedString(record, UnitDef.textures + i * UnitDef.textureBytes, UnitDef.textureBytes);
  return {
    id: view.getUint32(UnitDef.id, true),
    present: (flags & DefFlags.Present) !== 0,
    modelKnown: (flags & DefFlags.ModelKnown) !== 0,
    canFly: (flags & DefFlags.CanFly) !== 0,
    building: (flags & DefFlags.Building) !== 0,
    footprintX: view.getFloat32(UnitDef.footprintX, true),
    footprintZ: view.getFloat32(UnitDef.footprintZ, true),
    height: view.getFloat32(UnitDef.height, true),
    radius: view.getFloat32(UnitDef.radius, true),
    iconType: view.getUint32(UnitDef.iconType, true),
    techLevel: view.getUint32(UnitDef.techLevel, true),
    commander: (flags & DefFlags.Commander) !== 0,
    name: fixedString(record, UnitDef.name, UnitDef.nameBytes),
    model: fixedString(record, UnitDef.model, UnitDef.modelBytes),
    textures: [texture(0), texture(1)],
  };
}

function parseTeam(record: Uint8Array): TeamInfo {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const flags = view.getUint32(Team.flags, true);
  const colour = view.getUint32(Team.colour, true);
  return {
    id: view.getUint32(Team.id, true),
    present: (flags & TeamFlags.Present) !== 0,
    gaia: (flags & TeamFlags.Gaia) !== 0,
    ai: (flags & TeamFlags.Ai) !== 0,
    allyTeam: view.getUint32(Team.allyTeam, true),
    colour: rgb(colour),
    name: fixedString(record, Team.name, Team.nameBytes),
  };
}

function rgb(packed: number): [number, number, number] {
  return [0, 8, 16].map((shift) => ((packed >>> shift) & 0xff) / 255) as [number, number, number];
}

function parseWeaponDef(record: Uint8Array): WeaponDefInfo {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const hasModel = (view.getUint32(WeaponDef.flags, true) & WeaponFlags.Model) !== 0;
  return {
    id: view.getUint32(WeaponDef.id, true),
    present: (view.getUint32(WeaponDef.flags, true) & WeaponFlags.Present) !== 0,
    harmless: (view.getUint32(WeaponDef.flags, true) & WeaponFlags.Harmless) !== 0,
    nuclear: (view.getUint32(WeaponDef.flags, true) & WeaponFlags.Nuclear) !== 0,
    paralyser: (view.getUint32(WeaponDef.flags, true) & WeaponFlags.Paralyser) !== 0,
    damage: view.getFloat32(WeaponDef.damage, true),
    kind: view.getUint32(WeaponDef.kind, true),
    colour: rgb(view.getUint32(WeaponDef.colour, true)),
    size: view.getFloat32(WeaponDef.size, true),
    thickness: view.getFloat32(WeaponDef.thickness, true),
    areaOfEffect: view.getFloat32(WeaponDef.areaOfEffect, true),
    range: view.getFloat32(WeaponDef.range, true),
    name: fixedString(record, WeaponDef.name, WeaponDef.nameBytes),
    model: hasModel ? fixedString(record, WeaponDef.model, WeaponDef.modelBytes) : "",
  };
}

export function parseWeaponDefs(table: Uint8Array): WeaponDefInfo[] {
  return tableRecords(table, parseWeaponDef);
}

export function parseUnitDefs(table: Uint8Array): UnitDefInfo[] {
  return tableRecords(table, parseUnitDef);
}

function parseIconType(record: Uint8Array): IconTypeInfo {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const flags = view.getUint32(IconType.flags, true);
  const uv = (i: number) => view.getFloat32(IconType.texCoords + 4 * i, true);
  return {
    present: (flags & IconTypeFlags.Present) !== 0,
    radiusAdjust: (flags & IconTypeFlags.RadiusAdjust) !== 0,
    size: view.getFloat32(IconType.size, true),
    distance: view.getFloat32(IconType.distance, true),
    drawOrder: view.getFloat32(IconType.drawOrder, true),
    texCoords: [uv(0), uv(1), uv(2), uv(3)],
    name: fixedString(record, IconType.name, IconType.nameBytes),
    bitmap: fixedString(record, IconType.bitmap, IconType.bitmapBytes),
  };
}

export function parseIconTypes(table: Uint8Array): IconTypeInfo[] {
  return tableRecords(table, parseIconType);
}

export function parseTeams(table: Uint8Array): TeamInfo[] {
  return tableRecords(table, parseTeam);
}

function parseFeatureDef(record: Uint8Array): FeatureDefInfo {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const flags = view.getUint32(FeatureDef.flags, true);
  const texture = (i: number) =>
    fixedString(record, FeatureDef.textures + i * FeatureDef.textureBytes, FeatureDef.textureBytes);
  return {
    id: view.getUint32(FeatureDef.id, true),
    present: (flags & FeatureDefFlags.Present) !== 0,
    modelKnown: (flags & FeatureDefFlags.ModelKnown) !== 0,
    tree: (flags & FeatureDefFlags.Tree) !== 0,
    notDrawn: (flags & FeatureDefFlags.NotDrawn) !== 0,
    treeType: view.getUint32(FeatureDef.treeType, true),
    footprintX: view.getFloat32(FeatureDef.footprintX, true),
    footprintZ: view.getFloat32(FeatureDef.footprintZ, true),
    height: view.getFloat32(FeatureDef.height, true),
    radius: view.getFloat32(FeatureDef.radius, true),
    name: fixedString(record, FeatureDef.name, FeatureDef.nameBytes),
    model: fixedString(record, FeatureDef.model, FeatureDef.modelBytes),
    textures: [texture(0), texture(1)],
  };
}

export function parseFeatureDefs(table: Uint8Array): FeatureDefInfo[] {
  return tableRecords(table, parseFeatureDef);
}
