// Features (definitions and the feature table), icon types, the builder list
// and the ground record.
import {
  char,
  constant,
  enumeration,
  f32,
  flags,
  type Item,
  i16,
  i32,
  record,
  reserved,
  section,
  u8,
  u16,
  u32,
} from "../schema.ts";

const features: Item[] = [
  section("Features"),
  flags("FeatureDefFlags", "FEATURE_DEF_", "u32", "A feature definition's `flags`.", [
    ["Present", 1],
    ["ModelKnown", 2, "height, radius and textures are filled in (model loaded)"],
    [
      "Tree",
      4,
      "the engine draws it as one of its own tree types, without a model (`drawType ≥ 1`)",
    ],
    ["NotDrawn", 8, "the engine draws nothing for it (`drawType` −1)"],
    ["Truncated", 0x80000000, "a string was cut"],
  ]),
  record(
    "FeatureDefRecord",
    256,
    "A feature definition, by id (laid out like `UnitDefRecord`). Id 0 is not a definition.",
    [
      u32("id", "the engine's feature definition id"),
      u32("flags", "", { flags: "FeatureDefFlags" }),
      f32("footprintX", "world units along x"),
      f32("footprintZ", "world units along z"),
      f32("height", "the model's height (`MODEL_KNOWN`)"),
      f32("radius", "the model's radius (`MODEL_KNOWN`)"),
      u32("treeType", "`TREE`: the engine's tree type (`drawType − 1`)"),
      reserved(1),
      char("name", 32, "e.g. `armpw_dead`, `treetype3`"),
      char("model", 96, "the model file name as the definition gives it (empty for engine trees)"),
      char("textures", 48, "the model's two texture names (`MODEL_KNOWN`)", { count: 2 }),
    ],
  ),
  record(
    "FeatureTableHeader",
    32,
    "The feature table: one slot per feature id, written in place under the slot's own sequence when the feature appears, moves, turns or goes. Every write is also announced in the event ring (`EventType::Feature`).",
    [
      u32("capacity", "slots; feature ids are below it (the engine's `MAX_FEATURES`, 32,000)"),
      u32("recordBytes", "32"),
      u32("recordsOffset", "from the table's start (32)"),
      u32("liveCount", "features in the table"),
      u32(
        "writes",
        "slot writes so far: it changes whenever a slot does. Written last each frame, with release order",
      ),
      reserved(3),
    ],
  ),
  flags("FeatureFlags", "FEATURE_", "u8", "A feature record's `flags`.", [
    ["Live", 1, "the slot holds a feature"],
  ]),
  record(
    "FeatureRecord",
    32,
    "A feature's slot. Read as words: word 2 is `featureDefId | team << 16 | flags << 24`; words 6 and 7 the orientation.",
    [
      u32("sequence", "odd while being written; changes with every write; 0: never written"),
      i32("frame", "the simulation frame it was written in (0: before the first frame)"),
      u16("featureDefId", "its definition"),
      u8(
        "team",
        "the feature's team: a wreck's is the dead unit's, the map's features are Gaia's (255: none)",
      ),
      u8("flags", "", { flags: "FeatureFlags" }),
      f32("position", "its base, elmos", { count: 3 }),
      i16(
        "orientation",
        "quaternion, as in a unit record (wrecks lie on slopes; Lua can turn features)",
        { count: 4 },
      ),
    ],
  ),
];

const iconsBuildersGround: Item[] = [
  section("Icon types"),
  flags(
    "IconTypeFlags",
    "ICON_",
    "u32",
    "An icon type's `flags`. Icon types: how the game draws a unit far away (its gamedata/icontypes.lua, read as the engine's CIconHandler reads it). Written once; record 0 is the engine's `default` icon type.",
    [
      ["Present", 1],
      ["RadiusAdjust", 2, "the icon's size scales with the unit's radius / 30"],
      ["Truncated", 0x80000000, "a string was cut"],
    ],
  ),
  record("IconTypeRecord", 128, "An icon type, by index (a unit definition's `iconType`).", [
    u32("flags", "", { flags: "IconTypeFlags" }),
    f32("size", "`size` (relative to the base icon size)"),
    f32("distance", "`distance` (multiplier of the distance the icon appears at)"),
    f32(
      "drawOrder",
      "`drawOrder` as the file sets it explicitly (the exporter runs the file without file access: BAR's computes most draw orders by reading every unit file; the renderer does not use it)",
    ),
    f32("texCoords", "u0, v0, u1, v1 within the bitmap", { count: 4 }),
    char("name", 32, "the icon type's name"),
    char(
      "bitmap",
      64,
      "the image in the game's archives (e.g. `icons/ship_t2_aa_flak.png`); ask for it as an asset",
    ),
  ]),
  enumeration(
    "BuildAction",
    "BuildAction",
    "u8",
    "A builder record's `action`. Builders at work: every unit that is building, repairing, reclaiming, resurrecting, capturing or terraforming in a frame, written whole each frame under the list's sequence.",
    [
      ["Build", 1, "the target is under construction"],
      ["Repair", 2, "the target is finished and damaged"],
      ["Reclaim", 3],
      ["Resurrect", 4],
      ["Capture", 5],
      ["Terraform", 6, "the target is a place (targetId is `NO_TARGET`)"],
    ],
  ),
  flags("BuildTarget", "BUILD_TARGET_", "u8", "A builder record's `targetType`.", [
    ["Place", 0, "a place (terraforming)"],
    ["Unit", 1],
    ["Feature", 2],
  ]),
  section("Builders"),
  constant("NO_TARGET", "u32", 0xffffffff, "no target unit or feature"),
  constant("MAX_NANO_PIECES", "u32", 4, "nano pieces a builder record holds"),
  constant("NO_NANO_PIECE", "u8", 0xff, "an unused nano piece entry"),
  record(
    "BuilderListHeader",
    32,
    "The builder list: this header, then `capacity` records, rewritten whole every frame under its sequence.",
    [
      u32("sequence", "odd while being written"),
      i32("frame", "the frame the list describes (−1: never written)"),
      u32("count", "records in use"),
      u32("capacity", "records it can hold"),
      u32("recordBytes", "32"),
      u32("recordsOffset", "from the list's start (32)"),
      reserved(2),
    ],
  ),
  record(
    "BuilderRecord",
    32,
    "A unit at work. Read as words: word 1 is `action | targetType << 8 | nanoPieceCount << 16 | team << 24`.",
    [
      u32("builderId", "the unit at work"),
      u8("action", "`BuildAction`"),
      u8("targetType", "`BuildTarget`: 0 a place, 1 a unit, 2 a feature"),
      u8("nanoPieceCount", "entries used in nanoPieces"),
      u8("team", "the builder's team"),
      u8(
        "nanoPieces",
        "the builder's nano pieces (piece indices of its model) as the engine knows them so far; `NO_NANO_PIECE`: none",
        { count: "MAX_NANO_PIECES" },
      ),
      u32("targetId", "unit or feature id, or `NO_TARGET`"),
      f32("target", "where the stream goes: the target's middle (or the terraformed place)", {
        count: 3,
      }),
      f32("targetRadius", "the target's radius"),
    ],
  ),
  section("Ground"),
  flags("GroundFlags", "GROUND_", "u32", "The ground record's `flags`.", [
    [
      "DiffuseAlpha",
      1,
      "the splat detail normals' alpha is a detail colour (`splatDetailNormalDiffuseAlpha`)",
    ],
    ["Truncated", 0x80000000, "a string was cut"],
  ]),
  constant("GROUND_SPLATS", "size", 4, "splat textures"),
  constant("GROUND_NAME_BYTES", "size", 128, "a texture name's field"),
  record(
    "GroundRecord",
    1152,
    "What the map's ground is drawn with, besides its tiles (named in the SMF file): the map's mapinfo.lua `resources`, `splats` and ground `lighting`, as the engine read them (`CMapInfo::smf`, `::splats`, `::light`), file names resolved to paths in the engine's file system the way the engine looks them up (ask for them as assets). An empty name: the map sets none. Written once, with the map description.",
    [
      u32("flags", "", { flags: "GroundFlags" }),
      f32("splatScales", "`splats.texScales`: repeats per elmo of each splat texture", {
        count: "GROUND_SPLATS",
      }),
      f32("splatMults", "`splats.texMults`: each splat's strength", { count: "GROUND_SPLATS" }),
      f32("ambient", "`lighting.groundAmbientColor`", { count: 3 }),
      f32("diffuse", "`lighting.groundDiffuseColor`", { count: 3 }),
      f32("specular", "`lighting.groundSpecularColor`", { count: 3 }),
      reserved(14),
      char(
        "detailTex",
        "GROUND_NAME_BYTES",
        "`resources.detailTex` (drawn where the map has no splat normals)",
      ),
      char(
        "splatDistrTex",
        "GROUND_NAME_BYTES",
        "the splats' weights over the whole map, one channel per splat",
      ),
      char(
        "splatDetailNormalTex",
        "GROUND_NAME_BYTES",
        "per splat: a tangent-space normal (RGB) and, with `DIFFUSE_ALPHA`, a detail colour (A)",
        { count: "GROUND_SPLATS" },
      ),
      char(
        "blendNormalsTex",
        "GROUND_NAME_BYTES",
        "`resources.detailNormalTex`: a normal map over the whole map (RGB) with its strength (A)",
      ),
      char(
        "specularTex",
        "GROUND_NAME_BYTES",
        "`resources.specularTex`: the sun's highlight over the whole map, colour (RGB) and exponent (A × 16); without it the ground's highlight is `specular` with the lighting record's `specularExponent`",
      ),
    ],
  ),
];

export const featuresAndGround: Item[] = [...features, ...iconsBuildersGround];
