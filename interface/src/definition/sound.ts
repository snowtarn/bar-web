// Sound. The sound item table (every sound an event can name, with the file to
// fetch and how the engine's sound system would play it) and the Sound event
// (EventType::Sound in the event ring, pieces-and-shots.ts).
import {
  char,
  enumeration,
  f32,
  flags,
  type Item,
  i32,
  record,
  reserved,
  section,
  u32,
} from "../schema.ts";

export const sound: Item[] = [
  section("Sound"),
  enumeration(
    "SoundChannel",
    "SoundChannel",
    "u8",
    "A Sound event's `kind`: the engine's channel it plays on (each has its own volume).",
    [
      ["Battle", 1, "`Channels::Battle`: weapon fire, explosions, BAR's unit sound effects"],
      ["General", 2, "`Channels::General`: unit definition sounds, scripts"],
      ["UnitReply", 3, "`Channels::UnitReply`: one at a time"],
      ["Interface", 4, "`Channels::UserInterface`"],
    ],
  ),
  flags("SoundEventFlags", "SOUND_EVENT_", "u8", "A Sound event's `flags`.", [
    ["Positioned", 1, "`position` is where it plays; without it, it plays at the listener"],
    [
      "InView",
      2,
      "play it only when its position is in the camera's view (BAR's unit sound effects)",
    ],
  ]),
  flags("SoundItemFlags", "SOUND_ITEM_", "u32", "A sound item's `flags`.", [
    ["Present", 1, "the record describes a sound (id 0 does not)"],
    ["In3d", 2, "played at its position (the item's `in3d`); else at the listener"],
    ["Truncated", 0x80000000, "a string was cut"],
  ]),
  record(
    "SoundItemRecord",
    256,
    "A sound, by sound id (a table, written once): a sound item of `gamedata/sounds.lua` as the engine's sound system resolves a name (the item of that lower-case name, else the name as a file, else `sounds/<name>.wav`, with the `default` item's values). A Sound event names it by id. Gain and pitch are drawn per play: `gain · (1 + g · gainMod)`, `pitch · (1 + p · pitchMod)` with `g`, `p` uniform in [−1, 1].",
    [
      u32("flags", "", { flags: "SoundItemFlags" }),
      f32("gain", "the item's `gain` (1)"),
      f32("gainMod", "`gainmod`, 0..1 (0)"),
      f32("pitch", "`pitch` (1)"),
      f32("pitchMod", "`pitchmod`, 0..1 (0)"),
      f32(
        "rolloff",
        "`rolloff` (1): the distance model's rolloff factor is `5 · rolloff · min(1, 600 / camera height)`, reference distance 200 elmos (OpenAL's inverse distance, clamped)",
      ),
      f32("maxDist", "`maxdist`: not played beyond it, in elmos; 0: no limit"),
      i32("priority", "`priority` (0): a full set of voices gives way only to a higher one"),
      u32("maxConcurrent", "`maxconcurrent` (16): plays of this item at once"),
      reserved(7),
      char("name", 64, "the sound's name as the definitions use it (`flashemg`)"),
      char(
        "file",
        128,
        "the sound's file in the game's archives, lower case (`sounds/weapons/flashemg.wav`); ask for it as an asset",
      ),
    ],
  ),
];
