// The command channel: messages from the page to the engine (live play only).
// The renderer writes messages into a ring; the engine side applies them on its
// draw tick through the engine's own interface path (selection, then
// CommandNotify and GiveCommand, as BAR's interface does; an action list as a
// key binding's; a click's order from the engine's default command) and counts
// them off. The ring also carries the engine's selection back to the page.
// Requests to LuaUI's data source go the same way; its answers come back in the
// answer ring (below), in chunks.
// The ring lies beside the block, not in it: the locator gives its address. It is
// part of the live version and never recorded (a replay takes no orders).
import {
  char,
  constant,
  embed,
  enumeration,
  f32,
  type Item,
  i32,
  record,
  reserved,
  section,
  u8,
  u16,
  u32,
} from "../schema.ts";

export const commands: Item[] = [
  section("Commands"),
  constant("COMMAND_SLOTS", "u32", 32, "messages the command ring holds"),
  constant("MAX_COMMAND_UNITS", "size", 64, "unit ids one command message names"),
  constant("MAX_COMMAND_PARAMS", "size", 4, "parameters one command message carries"),
  constant("MAX_COMMAND_TEXT", "size", 256, "bytes of text one command message carries"),
  constant("ANSWER_SLOTS", "u32", 16, "chunks the answer ring holds"),
  constant("ANSWER_CHUNK_BYTES", "size", 16384, "bytes of an answer one chunk carries"),
  constant(
    "MAX_SELECTION_IDS",
    "size",
    2048,
    "unit ids of the engine's selection the command ring carries",
  ),
  enumeration("CommandKind", "CommandKind", "u8", "A command message's `kind`.", [
    ["None", 0],
    ["Select", 1, "change the engine's selection by `unitIds` (`mode`)"],
    ["Order", 2, "give the selected units a command (`commandId`, `options`, `params`)"],
    [
      "Action",
      3,
      "run a key's actions (`text`: one per line, e.g. `group set 1`) as the engine runs a key binding's, with the modifier keys of `options`",
    ],
    [
      "DefaultClick",
      4,
      "a right click: give the selection the engine's default command for the target (`targetKind`, `targetId`) at the ground point `params` (x, y, z)",
    ],
    [
      "CommandClick",
      5,
      "a click with command `commandId` chosen: give it on the target (`targetKind`, `targetId`) or at the ground point `params` (x, y, z)",
    ],
    [
      "LuaRequest",
      6,
      "ask LuaUI's data source (`text`: the request); `commandId` is the request's number, which its answer in the answer ring carries",
    ],
    [
      "UiInput",
      7,
      "input for LuaUI's drawn widgets (`text`: one event per line, e.g. `press 120 40 1`), handed to the UI bridge in LuaUI (the UI channel)",
    ],
    [
      "Key",
      8,
      "a key of the page's keyboard (`mode`: `KeyEdge`; `commandId` its SDL key code, `targetId` its SDL scan code, `options` the modifier keys held), given to the engine as its keyboard gives a key: the engine's bindings resolve it",
    ],
  ]),
  enumeration("KeyEdge", "KeyEdge", "u8", "A key message's `mode`.", [
    ["Release", 0, "the key went up"],
    ["Press", 1, "the key went down"],
    ["Repeat", 2, "the key is held and repeats"],
  ]),
  enumeration("AnswerStatus", "AnswerStatus", "u8", "An answer chunk's `status`.", [
    ["Ok", 0, "the data source answered; `data` holds its text"],
    ["NoSource", 1, "LuaUI has no data source (LuaUI is off or the widget is not loaded)"],
    ["Failed", 2, "the data source failed (its error is in the engine's log)"],
  ]),
  enumeration("TargetKind", "TargetKind", "u8", "What a click message's target is.", [
    ["Ground", 0, "nothing under the pointer: the ground point alone"],
    ["Unit", 1, "the unit `targetId`"],
    ["Feature", 2, "the feature `targetId` (a wreck, a rock, a tree)"],
  ]),
  enumeration("SelectMode", "SelectMode", "u8", "A select message's `mode`.", [
    ["Set", 0, "the selection becomes these units"],
    ["Add", 1, "these units join the selection"],
    ["Remove", 2, "these units leave the selection"],
  ]),
  record(
    "CommandMessage",
    560,
    "One message of the command ring (written by the renderer, `sequence` last).",
    [
      u32("sequence", "the message's number (1, 2, …), written last, with release order"),
      u8("kind", "`CommandKind`"),
      u8("mode", "`SelectMode` (select); `KeyEdge` (key)"),
      u8(
        "options",
        "the engine's command options (order, a click; the modifier keys of an action, of a key or of a luaRequest, held while LuaUI answers): 4 meta, 16 right button, 32 Shift, 64 Ctrl, 128 Alt",
      ),
      u8("paramCount", "parameters in use (order)"),
      i32(
        "commandId",
        "the engine's command id (order, commandClick), e.g. 10 move; the request's number (luaRequest); the SDL key code (key)",
      ),
      u16("unitCount", "unit ids in use (select)"),
      u16("textLength", "bytes of `text` in use (action, luaRequest, uiInput)"),
      f32(
        "params",
        "the command's parameters (order), e.g. x, y, z of a position; a click's ground point",
        { count: "MAX_COMMAND_PARAMS" },
      ),
      u32(
        "targetId",
        "the unit's or the feature's id (a click on a unit or a feature); the SDL scan code (key)",
      ),
      u8("targetKind", "`TargetKind` (a click)"),
      reserved(3, "reservedBytes", "u8"),
      reserved(2),
      u32("unitIds", "the units (select)", { count: "MAX_COMMAND_UNITS" }),
      char(
        "text",
        "MAX_COMMAND_TEXT",
        "the actions, one per line, UTF-8 (action); the request (luaRequest); the events (uiInput)",
      ),
    ],
  ),
  record(
    "CommandRing",
    26432,
    "The command ring, beside the block (the locator's `commandsAddress`): message `n` is in slot `(n − 1) mod COMMAND_SLOTS`. The renderer writes a message, then `written`, and writes no message while `written − applied` is `COMMAND_SLOTS`; the engine side applies the messages after `applied` in order on its draw tick and then writes the selection, the last click's command and `applied`; it writes the last key press's actions as it applies the key. The selection's ids are whole while `selectionSequence` is even and the same before and after reading them, the last key's fields while `keySequence` is.",
    [
      u32("written", "messages written (by the renderer), with release order"),
      u32("applied", "messages applied or refused (by the engine side), with release order"),
      u32(
        "refused",
        "messages the engine side refused (unknown kind, a count out of range, a click with no order, actions nothing in the engine took)",
      ),
      u32("selectedCount", "units in the engine's selection after `applied` (by the engine side)"),
      u32("slotCount", "`COMMAND_SLOTS` (by the engine side)"),
      u32("messageBytes", "560 (by the engine side)"),
      u32(
        "selectionSequence",
        "rises by one before and after the engine side rewrites `selectedUnits` (odd while it writes), with release order",
      ),
      i32(
        "clickCommand",
        "the command the last click message gave (−1: none or refused) (by the engine side)",
      ),
      u32(
        "keySequence",
        "rises by one before and after the engine side rewrites the last key's fields below (odd while it writes), with release order",
      ),
      u32(
        "keyMessage",
        "the last key message pressed (its `sequence`; 0: none) (by the engine side)",
      ),
      u32("keyMicros", "microseconds the engine took to apply it (by the engine side)"),
      u32("keyActionsLength", "bytes of `keyActions` in use (by the engine side)"),
      reserved(4),
      embed("CommandMessage", "messages", "the ring's slots", { count: "COMMAND_SLOTS" }),
      u32(
        "selectedUnits",
        "the engine's selection, ascending: the first min(`selectedCount`, `MAX_SELECTION_IDS`) (by the engine side)",
        { count: "MAX_SELECTION_IDS" },
      ),
      char(
        "keyActions",
        "MAX_COMMAND_TEXT",
        "the actions the engine's key bindings gave the last key press, one per line (`command extra`), UTF-8, cut at a line that does not fit; the page carries out those that are its own (by the engine side)",
      ),
    ],
  ),
  record(
    "AnswerChunk",
    16404,
    "One chunk of an answer of LuaUI's data source. An answer of `count` chunks (at least one) has `index` 0 to `count − 1`, written in order.",
    [
      u32("requestId", "the request's number (a luaRequest message's `commandId`)"),
      u32("index", "this chunk's place in the answer"),
      u32("count", "chunks in the answer"),
      u32("length", "bytes of `data` in use"),
      u32("status", "`AnswerStatus`; every chunk of an answer has the same"),
      u8("data", "the answer's text, UTF-8, cut anywhere", { count: "ANSWER_CHUNK_BYTES" }),
    ],
  ),
  record(
    "AnswerRing",
    262480,
    "The answer ring, beside the block (the locator's `answersAddress`): chunk `n` is in slot `(n − 1) mod ANSWER_SLOTS`. The engine side writes a chunk, then `written`, and writes no chunk while `written − taken` is `ANSWER_SLOTS`; the renderer reads the chunks after `taken` in order and then writes `taken`.",
    [
      u32("written", "chunks written (by the engine side), with release order"),
      u32("taken", "chunks read (by the renderer), with release order"),
      u32("slotCount", "`ANSWER_SLOTS` (by the engine side)"),
      u32("chunkBytes", "16404 (by the engine side)"),
      embed("AnswerChunk", "chunks", "the ring's slots", { count: "ANSWER_SLOTS" }),
    ],
  ),
];
