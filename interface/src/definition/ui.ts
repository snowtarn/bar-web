// The UI channel: what BAR's admitted 2D panels in LuaUI draw, for the page (live play only).
// A bridge in LuaUI records the panels' 2D gl calls and font printing as a flat draw list and
// hands it to the engine side on its draw tick, which copies it here with the bridge's
// statistics; the page draws the list over the game. The input the page sends to these panels
// goes through the command ring (`UiInput`); the engine side keeps it until the bridge takes it.
// The channel lies beside the block, not in it: the locator gives its address. It is part of
// the live version and never recorded.
import {
  char,
  constant,
  f32,
  type Item,
  i32,
  record,
  reserved,
  section,
  u8,
  u32,
} from "../schema.ts";

export const ui: Item[] = [
  section("UI channel"),
  constant("UI_LIST_BYTES", "size", 524288, "bytes of draw list the UI channel holds"),
  constant("UI_STATS_BYTES", "size", 4096, "bytes of statistics text the UI channel holds"),
  record(
    "UiChannel",
    528448,
    "The UI channel, beside the block (the locator's `uiAddress`). The engine side writes `sequence` odd, then the fields, the statistics and (when it changed) the list, then `sequence` even, with release order; a reader copies what it needs when `sequence` is even and keeps the copy only if `sequence` is the same after it. `published` tells a reader whether the list is new. The formats of the list and the statistics: docs/snapshot.md, section UI channel.",
    [
      u32(
        "sequence",
        "rises by one before and after the engine side writes (odd while it writes), with release order",
      ),
      u32("published", "draw lists the bridge has published (rises when `list` changes)"),
      u32("listLength", "bytes of `list` in use"),
      u32("statsLength", "bytes of `stats` in use"),
      u32("truncated", "draw lists too long for `list`, not published"),
      u32("drawn", "draw ticks the bridge has recorded (a list is published only when it changed)"),
      f32(
        "luaMsTotal",
        "the bridge's time in LuaUI over all `drawn` draw ticks (the panels' draws, the recording and the list), ms",
      ),
      u32("inputTaken", "UI input lines the bridge has taken"),
      i32(
        "activeCommand",
        "the command the engine's GUI has chosen for the next click (a build: −its unit definition), or 0 for none",
      ),
      reserved(7),
      char(
        "stats",
        "UI_STATS_BYTES",
        "the bridge's statistics of the last draw tick, one record per line (UTF-8)",
      ),
      u8("list", "the draw list (UTF-8 text with byte strings)", { count: "UI_LIST_BYTES" }),
    ],
  ),
];
