// Pieces (directory and pool) and shots (weapon definitions, the projectile
// table and the event ring).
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

const pieces: Item[] = [
  section(
    "Pieces",
    "A piece's place relative to its parent piece, as the unit's script set it: translation and rotation (Euler angles about x, y, z, which the engine turns into the piece's transform as CQuaternion::FromEulerYPRNeg), in 16 bytes. Read as words: translation x | y << 16, z | rotation x << 16, rotation y | z << 16, flags. All zero is the identity, visible.",
  ),
  constant("PIECE_TRANSLATION_STEP", "f32", 1 / 16, "elmos per translation unit (1/16)"),
  constant(
    "PIECE_ANGLE_STEP",
    "f32",
    Math.PI / 32768,
    "radians per rotation unit, π/32768 (a turn is 65536)",
  ),
  flags("PieceFlags", "PIECE_", "u32", "A piece record's `flags`.", [
    ["Hidden", 1, "the unit's script hid this piece"],
    ["Clamped", 2, "the translation was outside the record's range"],
  ]),
  record(
    "PieceRecord",
    16,
    "One piece of a unit, in the pool. Read as words: word 0 `tx | ty << 16`, word 1 `tz | rx << 16`, word 2 `ry | rz << 16` (signed halves), word 3 flags.",
    [
      i16(
        "translation",
        "x, y, z relative to the parent piece, in `PIECE_TRANSLATION_STEP` (1/16 elmo; range ±2048 elmos; outside it the value is clamped and `CLAMPED` set)",
        { count: 3 },
      ),
      i16(
        "rotation",
        "Euler angles x, y, z in `PIECE_ANGLE_STEP` (1/65536 of a turn), wrapped to one turn",
        { count: 3 },
      ),
      u32("flags", "", { flags: "PieceFlags" }),
    ],
  ),
  record(
    "PieceDirectoryEntry",
    16,
    "One per unit id. Read as words: word 3 is `pieceCount | unitDefId << 16`.",
    [
      u32(
        "sequence",
        "odd while the entry or the unit's records are being written; even otherwise; changes with every write; 0: never written",
      ),
      i32("frame", "the simulation frame the records are from"),
      u32("firstRecord", "index of the unit's first record in the pool"),
      u16(
        "pieceCount",
        "records (the model's pieces, depth first, root first; 0: none, e.g. the unit is gone or the pool was full)",
      ),
      u16("unitDefId", "the unit's definition, so that a reused id is told apart"),
    ],
  ),
];

const shots: Item[] = [
  section("Shots: weapon definitions, projectiles and events"),
  enumeration(
    "ShotKind",
    "ShotKind",
    "u8",
    "What kind of shot a weapon fires (from the weapon definition's type), for a renderer that draws kinds differently.",
    [
      ["None", 0],
      ["Cannon", 1, "Cannon: ballistic shell"],
      ["Bomb", 2, "AircraftBomb: falls"],
      ["Laser", 3, "LaserCannon: a bolt in a straight line"],
      ["Emg", 4, "EmgCannon: a pulse in a straight line"],
      ["Missile", 5, "MissileLauncher: guided"],
      ["Starburst", 6, "StarburstLauncher: rises, then guided"],
      ["Torpedo", 7, "TorpedoLauncher: guided, under water"],
      ["Flame", 8, "Flame: spreading puffs"],
      ["Fireball", 9, "DGun"],
      ["Beam", 10, "BeamLaser: an instantaneous line (an event, not a projectile)"],
      ["Lightning", 11, "LightningCannon: an instantaneous line (an event)"],
      ["Debris", 12, "a piece thrown off a dying unit (no weapon definition)"],
      ["Other", 13, "any other weapon type (Melee, Rifle, Shield...)"],
    ],
  ),
  flags("WeaponFlags", "WEAPON_", "u32", "A weapon definition's `flags`.", [
    ["Present", 1],
    [
      "Harmless",
      2,
      "its explosions damage nothing (every armour class 0), e.g. a walker's footstep that its script detonates: an effect, not a hit",
    ],
    [
      "Nuclear",
      4,
      "the definition's `customParams.nuclear` is `1` or `true` (BAR's nuclear and tactical nuclear missiles)",
    ],
    [
      "Model",
      8,
      "the definition names a model (`model`): its projectiles are drawn as that model, in its rest pose",
    ],
    ["Paralyser", 16, "it paralyses and does no other damage (the definition's `paralyzer`)"],
    ["Truncated", 0x80000000, "a string was cut"],
  ]),
  record(
    "WeaponDefRecord",
    192,
    "A weapon definition, by id: what its shots look like. Written once.",
    [
      u32("id", "the engine's weapon definition id"),
      u32("flags", "", { flags: "WeaponFlags" }),
      u32("kind", "`ShotKind`"),
      u32("colour", "the definition's `rgbColor`, `r | g << 8 | b << 16 | a << 24` (alpha 255)"),
      f32("size", "the definition's `size` (the engine's projectile sprite size)"),
      f32("thickness", "beams and lasers: the line's thickness"),
      f32(
        "areaOfEffect",
        "the damage radius of its explosion (the definition's `areaOfEffect` / 2)",
      ),
      f32("range", "the definition's range"),
      char("name", 32, "e.g. `armpw_emg`"),
      char(
        "model",
        96,
        "(`MODEL`) the model file name as the definition gives it (`cormissile.s3o`; the engine looks under `objects3d/` first). Its projectiles are drawn as it, oriented along their velocity (`CProjectile::GetTransformMatrix`: model z along the motion, missiles moved forward by 0.9 of the model's radius), with no spin",
      ),
      f32("damage", "the highest of its damages to the armour classes; a paralyser's paralysis"),
      reserved(7),
    ],
  ),
  record(
    "ProjectileTableHeader",
    32,
    "The projectile table: one slot per projectile in flight, written in place under the slot's own sequence. Readers look at slots below `slotsInUse`.",
    [
      u32(
        "slotsInUse",
        "1 + the highest slot holding a projectile (0: none). Written last each frame, with release order",
      ),
      u32("capacity", "slots (the engine side: 16,384)"),
      u32("recordBytes", "64"),
      u32("recordsOffset", "from the table's start (32)"),
      u32("liveCount", "projectiles in the table"),
      u32("noRoom", "projectiles never published because the table was full (cumulative)"),
      reserved(2),
    ],
  ),
  flags("ProjectileFlags", "PROJECTILE_", "u32", "A projectile record's `flags`.", [
    ["Live", 1, "the slot holds a projectile"],
    ["Corrected", 2, "this keyframe replaces an earlier one (the path left the prediction)"],
  ]),
  record(
    "ProjectileRecord",
    64,
    "A projectile's keyframe: where it was at the end of simulation frame `frame` and how it moves on. At time t (in frames, t >= frame), with k = t - frame, position(t) = position + k * velocity + acceleration * k * (k + 1) / 2, which is exact at whole k for a projectile whose speed changes by `acceleration` before every move (the engine's ballistic integration). The engine side writes a new keyframe whenever the projectile's real position leaves this prediction by more than `PROJECTILE_TOLERANCE` elmos. Read as words: word 3 is `kind | team << 8 | weaponDefId << 16`.",
    [
      u32("sequence", "odd while being written; changes with every write; 0: never written"),
      i32(
        "frame",
        "the keyframe's simulation frame: `position` is where the projectile was at the end of it",
      ),
      u32("id", "the engine's projectile id"),
      u8("kind", "`ShotKind`; 0 in an emptied slot"),
      u8("team", "`NO_TEAM` (255): none"),
      u16("weaponDefId", "`NO_WEAPON` (65535): none (debris)"),
      f32("position", "elmos", { count: 3 }),
      f32("velocity", "elmos per frame", { count: 3 }),
      f32("acceleration", "elmos per frame, per frame", { count: 3 }),
      u32("ownerId", "the unit that fired it; `NO_UNIT`: none"),
      i32("createdFrame", "the frame it was first published at (do not draw it before)"),
      u32("flags", "", { flags: "ProjectileFlags" }),
    ],
  ),
  constant("PROJECTILE_TOLERANCE", "f32", 0.5, "elmos"),
  record(
    "EventRingHeader",
    32,
    "The event ring: events of every frame, in order. `written` counts events ever published; event n is in record n mod capacity. The writer first raises `reserved` to the count it is about to reach, then writes the records, then raises `written` (release). A reader copies events [from, written) and then loads `reserved`: events below reserved - capacity may have been overwritten while it copied and are lost.",
    [
      u32(
        "written",
        "events published so far; event `n` is in record `n mod capacity`. Written last each frame, with release order",
      ),
      u32(
        "reserved",
        "events published or being written (`≥ written`): raised before any record is written",
      ),
      u32("capacity", "records in the ring (a power of two; the engine side: 65,536)"),
      u32("recordBytes", "48"),
      u32("recordsOffset", "from the ring's start (32)"),
      u32("lost", "events never written because one frame had more than `capacity` (cumulative)"),
      reserved(2, "reservedWords"),
    ],
  ),
  enumeration("EventType", "EventType", "u8", "An event record's `type`.", [
    ["None", 0],
    ["Explosion", 1, "position, radius (damage), weapon (0xffff: debris); unit: the owner"],
    ["WeaponFired", 2, "position (muzzle), vector: the shot's velocity; unit: the one firing"],
    [
      "Beam",
      3,
      "position (start), vector: the end point; duration in frames; unit: the one firing",
    ],
    [
      "Feature",
      4,
      "a feature's slot was written: unitId is the feature id, weaponDefId its definition, flags `FeatureEventFlags`",
    ],
    [
      "Sound",
      5,
      "a sound to play: weaponDefId is the sound id (`SoundItemRecord`), kind the `SoundChannel`, radius the volume, flags `SoundEventFlags`",
    ],
  ]),
  flags("FeatureEventFlags", "FEATURE_EVENT_", "u8", "A Feature event's `flags`.", [
    ["Created", 1, "the feature is new"],
    ["Removed", 2, "the feature is gone (its slot was emptied)"],
  ]),
  flags("ExplosionEventFlags", "EXPLOSION_EVENT_", "u8", "An Explosion event's `flags`.", [
    [
      "SeenByAll",
      1,
      "every player sees it, or a part of it, in sight or not (`alwaysVisible` of the weapon or of an effect its explosion makes there)",
    ],
  ]),
  constant("NO_UNIT", "u32", 0xffffffff, "no unit"),
  constant("NO_WEAPON", "u16", 0xffff, "no weapon definition"),
  constant("NO_TEAM", "u8", 0xff, "no team"),
  record(
    "EventRecord",
    48,
    "An event in the ring. Read as words: word 1 is `type | kind << 8 | weaponDefId << 16`, word 10 is `team | flags << 8 | duration << 16`.",
    [
      i32("frame", "the simulation frame it happened in"),
      u8("type", "`EventType`"),
      u8(
        "kind",
        "`ShotKind` of the weapon (debris: 12; beams 10 or 11); Sound: the `SoundChannel`",
      ),
      u16(
        "weaponDefId",
        "the weapon (`NO_WEAPON`: a piece's explosion); Feature: the feature's definition; Sound: the sound id",
      ),
      f32(
        "position",
        "Explosion: the centre; WeaponFired: where the shot left (the muzzle); Beam: the line's start; Feature: its position; Sound: where it plays (with `Positioned`)",
        { count: 3 },
      ),
      f32(
        "vector",
        "WeaponFired: the shot's velocity (elmos per frame); Beam: the line's end; else 0",
        { count: 3 },
      ),
      f32(
        "radius",
        "Explosion: the damage radius (the engine's `damageAreaOfEffect`); Beam: the weapon's thickness; Sound: the volume; else 0",
      ),
      u32(
        "unitId",
        "Explosion: the owner; WeaponFired, Beam: the unit firing; Feature: the feature id; Sound: its source; `NO_UNIT`: none",
      ),
      u8("team", "the unit's team (the feature's); `NO_TEAM`: none"),
      u8(
        "flags",
        "Explosion: `ExplosionEventFlags`; Feature: `FeatureEventFlags`; Sound: `SoundEventFlags`; else 0",
      ),
      u16(
        "duration",
        "Beam: frames the line is shown (the projectile's time to live, at least 1); else 0",
      ),
      u32("epoch", "the seek epoch it was published in (the playback status's `epoch` then)", {}),
    ],
  ),
];

export const piecesAndShots: Item[] = [...pieces, ...shots];
