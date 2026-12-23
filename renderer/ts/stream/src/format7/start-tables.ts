// What a recording says of its game and map before the first frame: the format's names, and where
// this player's render interface has each field (as tables.ts has for what happens in the game).
// What each name means is in docs/recorded-stream-7.md.
import {
  DefFlags,
  FeatureDefFlags,
  FeatureDefRecord,
  GroundFlags,
  GroundRecord,
  IconTypeFlags,
  IconTypeRecord,
  LightingRecord,
  MapFlags,
  MapInfoRecord,
  SoundItemFlags,
  SoundItemRecord,
  TeamFlags,
  TeamRecord,
  UnitDefRecord,
  WaterFlags,
  WaterRecord,
  WeaponDefRecord,
  WeaponFlags,
} from "../../../scene/dist/interface.js";
import type { RegionName } from "../block/new-block.ts";
import type { Field, FieldType, Table } from "./records.ts";

/** A table with a row for each kind of thing: its row's `id` is what other columns call it. */
export interface TypeTable extends Table {
  region: RegionName;
  idAt: number | null; // where a record repeats its id
  flagsAt: number; // where a record says that it is one
}

/** The present flag of every table's records. */
export const PRESENT = DefFlags.Present;

type Fields = Record<string, number>;

const ONE = 0x3f800000; // the bits of 1.0

const fields = (type: FieldType, at: Fields, missing?: number): Field[] =>
  Object.entries(at).map(([name, at]) => ({
    name,
    at,
    type,
    ...(missing === undefined ? {} : { missing }),
  }));

const yesOrNo = (at: number, bits: Fields): Field[] =>
  Object.entries(bits).map(([name, bit]) => ({ name, at, type: "u32", bit }));

const texts = (bytes: number, at: Fields): Field[] =>
  Object.entries(at).map(([name, at]) => ({ name, at, type: "u8", textBytes: bytes }));

/** Floats next to each other. */
const row = (at: number, ...names: string[]): Field[] =>
  names.map((name, k) => ({ name, at: at + 4 * k, type: "f32" }));

const colour = (name: string, at: number) => row(at, `${name}R`, `${name}G`, `${name}B`);

const U = UnitDefRecord;
const TEXTURE_BYTES = U.texturesBytes;
const textures = (at: number) =>
  texts(TEXTURE_BYTES, { texture0: at, texture1: at + TEXTURE_BYTES });

const UNIT_TYPES: TypeTable = {
  name: "unitType",
  region: "unitDefs",
  words: U.bytes / 4,
  idAt: U.id,
  flagsAt: U.flags,
  fields: [
    ...yesOrNo(U.flags, {
      modelKnown: DefFlags.ModelKnown,
      canFly: DefFlags.CanFly,
      building: DefFlags.Building,
      commander: DefFlags.Commander,
    }),
    ...fields("f32", {
      footprintX: U.footprintX,
      footprintZ: U.footprintZ,
      height: U.height,
      radius: U.radius,
    }),
    ...fields("u32", { icon: U.iconType, techLevel: U.techLevel }),
    ...texts(U.nameBytes, { name: U.name }),
    ...texts(U.modelBytes, { model: U.model }),
    ...textures(U.textures),
  ],
};

const TEAMS: TypeTable = {
  name: "teamInfo",
  region: "teams",
  words: TeamRecord.bytes / 4,
  idAt: TeamRecord.id,
  flagsAt: TeamRecord.flags,
  fields: [
    ...yesOrNo(TeamRecord.flags, { gaia: TeamFlags.Gaia, ai: TeamFlags.Ai }),
    ...fields("u32", { side: TeamRecord.allyTeam, colour: TeamRecord.colour }),
    ...texts(TeamRecord.nameBytes, { name: TeamRecord.name }),
  ],
};

const W = WeaponDefRecord;
const WEAPON_TYPES: TypeTable = {
  name: "weaponType",
  region: "weaponDefs",
  words: W.bytes / 4,
  idAt: W.id,
  flagsAt: W.flags,
  fields: [
    ...yesOrNo(W.flags, {
      harmless: WeaponFlags.Harmless,
      nuclear: WeaponFlags.Nuclear,
      hasModel: WeaponFlags.Model,
      paralyser: WeaponFlags.Paralyser,
    }),
    ...fields("u32", { kind: W.kind, colour: W.colour }),
    ...fields("f32", {
      size: W.size,
      thickness: W.thickness,
      damageRadius: W.areaOfEffect,
      range: W.range,
      damage: WeaponDefRecord.damage,
    }),
    ...texts(W.nameBytes, { name: W.name }),
    ...texts(W.modelBytes, { model: W.model }),
  ],
};

const F = FeatureDefRecord;
const FEATURE_TYPES: TypeTable = {
  name: "featureType",
  region: "featureDefs",
  words: F.bytes / 4,
  idAt: F.id,
  flagsAt: F.flags,
  fields: [
    ...yesOrNo(F.flags, {
      modelKnown: FeatureDefFlags.ModelKnown,
      tree: FeatureDefFlags.Tree,
      notDrawn: FeatureDefFlags.NotDrawn,
    }),
    ...fields("f32", {
      footprintX: F.footprintX,
      footprintZ: F.footprintZ,
      height: F.height,
      radius: F.radius,
    }),
    ...fields("u32", { treeType: F.treeType }),
    ...texts(F.nameBytes, { name: F.name }),
    ...texts(F.modelBytes, { model: F.model }),
    ...textures(F.textures),
  ],
};

const I = IconTypeRecord;
const ICONS: TypeTable = {
  name: "icon",
  region: "iconTypes",
  words: I.bytes / 4,
  idAt: null,
  flagsAt: I.flags,
  fields: [
    ...yesOrNo(I.flags, { radiusAdjust: IconTypeFlags.RadiusAdjust }),
    ...fields("f32", { size: I.size, distance: I.distance }, ONE),
    ...fields("f32", { drawOrder: I.drawOrder }),
    ...row(I.texCoords, "u0", "v0", "u1", "v1"),
    ...texts(I.nameBytes, { name: I.name }),
    ...texts(I.bitmapBytes, { bitmap: I.bitmap }),
  ],
};

const S = SoundItemRecord;
const MOST_SOUNDS = 16; // at once of one kind, if nothing is said
const SOUND_TYPES: TypeTable = {
  name: "soundType",
  region: "soundItems",
  words: S.bytes / 4,
  idAt: null,
  flagsAt: S.flags,
  fields: [
    ...yesOrNo(S.flags, { placed: SoundItemFlags.In3d }),
    ...fields("f32", { gain: S.gain, pitch: S.pitch, rolloff: S.rolloff }, ONE),
    ...fields("f32", { gainMod: S.gainMod, pitchMod: S.pitchMod, farthest: S.maxDist }),
    ...fields("u32", { priority: S.priority }),
    ...fields("u32", { atOnce: S.maxConcurrent }, MOST_SOUNDS),
    ...texts(S.nameBytes, { name: S.name }),
    ...texts(S.fileBytes, { file: S.file }),
  ],
};

/** In the order of block-layout.ts TABLE_FIELDS. */
export const TYPE_TABLES: readonly TypeTable[] = [
  UNIT_TYPES,
  TEAMS,
  WEAPON_TYPES,
  FEATURE_TYPES,
  ICONS,
  SOUND_TYPES,
];

/** A table's rows as they become later: whole ones, by the frame. */
export const changesOf = (t: TypeTable): Table => ({
  name: `${t.name}.changed`,
  words: t.words,
  fields: t.fields,
});

/** A record there is one of. */
export interface OneRecord extends Table {
  region: RegionName;
}

const M = MapInfoRecord;
const MAP: OneRecord = {
  name: "map",
  region: "mapInfo",
  words: M.bytes / 4,
  fields: [
    ...yesOrNo(M.flags, { water: MapFlags.HasWater, void: MapFlags.VoidWater }),
    ...fields("f32", { lowest: M.minHeight, highest: M.maxHeight }),
    ...colour("surface", M.waterSurfaceColour),
    ...colour("plane", M.waterPlaneColour),
    ...texts(M.nameBytes, { name: M.name }),
    ...texts(M.fileNameBytes, { file: M.fileName }),
  ],
};

const L = LightingRecord;
const LIGHT: OneRecord = {
  name: "light",
  region: "lighting",
  words: L.bytes / 4,
  fields: [
    ...row(L.sunDirection, "sunX", "sunY", "sunZ"),
    ...fields("f32", { exponent: L.specularExponent }),
    ...colour("ambient", L.modelAmbient),
    ...colour("diffuse", L.modelDiffuse),
    ...colour("specular", L.modelSpecular),
  ],
};

const G = GroundRecord;
const SPLATS = [0, 1, 2, 3];
const splats = (name: string) => SPLATS.map((k) => `${name}${k}`);
const GROUND: OneRecord = {
  name: "groundLook",
  region: "ground",
  words: G.bytes / 4,
  fields: [
    ...yesOrNo(G.flags, { alphaIsColour: GroundFlags.DiffuseAlpha }),
    ...row(G.splatScales, ...splats("splatScale")),
    ...row(G.splatMults, ...splats("splatStrength")),
    ...colour("ambient", G.ambient),
    ...colour("diffuse", G.diffuse),
    ...colour("specular", G.specular),
    ...texts(G.detailTexBytes, {
      detail: G.detailTex,
      splatWeights: G.splatDistrTex,
      ...Object.fromEntries(
        SPLATS.map((k) => [
          `splatNormals${k}`,
          G.splatDetailNormalTex + k * G.splatDetailNormalTexBytes,
        ]),
      ),
      normals: G.blendNormalsTex,
      highlights: G.specularTex,
    }),
  ],
};

const A = WaterRecord;
const WATER: OneRecord = {
  name: "water",
  region: "water",
  words: A.bytes / 4,
  fields: [
    ...yesOrNo(A.flags, { known: WaterFlags.Present }),
    ...colour("absorb", A.absorb),
    ...colour("base", A.baseColour),
    ...colour("deepest", A.minColour),
    ...fields("f32", { surfaceAlpha: A.surfaceAlpha, ambientFactor: A.ambientFactor }),
    ...colour("specular", A.specularColour),
    ...fields("f32", {
      specularFactor: A.specularFactor,
      specularPower: A.specularPower,
      fresnelMin: A.fresnelMin,
      fresnelMax: A.fresnelMax,
      fresnelPower: A.fresnelPower,
    }),
  ],
};

export const ONE_RECORDS: readonly OneRecord[] = [MAP, LIGHT, GROUND, WATER];
