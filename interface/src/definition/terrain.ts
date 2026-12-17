// Terrain changes: the heightmap region holds the current heights, and the
// terrain log names the rectangles of it rewritten since the start, so that a
// reader copies only those.
import { constant, type Item, i32, record, reserved, section, u16, u32 } from "../schema.ts";

export const terrain: Item[] = [
  section("Terrain changes"),
  constant(
    "TERRAIN_CHANGES_PER_FRAME",
    "u32",
    256,
    "rectangles the engine side logs for one frame at most: more are logged as their bounding rectangle",
  ),
  record(
    "TerrainLogHeader",
    32,
    "The terrain log: the rectangles of the heightmap the engine side rewrote, in order. The heightmap region always holds the current heights; `written` counts rectangles ever logged, and rectangle `n` is in record `n mod capacity`. The writer raises `sequence` to odd, writes the heights and the records, raises `written`, then raises `sequence` to even (release). A reader that last read `r` copies the heights of rectangles [r, written) (all of the heightmap when `written − r > capacity`) while `sequence` is even and unchanged, and otherwise copies again later.",
    [
      u32("sequence", "odd while the engine side writes heights or records, even when complete"),
      u32(
        "written",
        "rectangles logged so far; rectangle `n` is in record `n mod capacity`. Written before `sequence` becomes even",
      ),
      u32("capacity", "records in the log (a power of two; the engine side: 4,096)"),
      u32("recordBytes", "16"),
      u32("recordsOffset", "from the log's start (32)"),
      i32("frame", "the frame of the last rectangle logged (-1: none)"),
      reserved(2, "reservedWords"),
    ],
  ),
  record(
    "TerrainChangeRecord",
    16,
    "One rectangle of the heightmap rewritten in a frame: vertices `x1..x2` by `z1..z2`, both ends included. The engine side logs the rectangles of its own heightmap updates (`CReadMap::UpdateHeightMapSynced`: craters, ground levelled for a building, terraforming, Lua), clamped to the map.",
    [
      i32("frame", "the simulation frame whose heights these are"),
      u16("x1, z1", "first vertex (column, row)"),
      u16("x2, z2", "last vertex (column, row), included"),
      reserved(1),
    ],
  ),
];
