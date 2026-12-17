import assert from "node:assert/strict";
import { test } from "node:test";
import {
  actionText,
  CommandChannel,
  CommandId,
  CommandOption,
  KeyEdge,
  optionsOf,
  SelectMode,
  TargetKind,
} from "./command-channel.ts";
import {
  COMMAND_SLOTS,
  CommandKind,
  CommandMessage,
  CommandRing,
  MAX_COMMAND_TEXT,
} from "./render-interface.generated.ts";

const AT = 64; // the ring's offset in the test buffer

function ring(): { channel: CommandChannel; view: DataView } {
  const buffer = new SharedArrayBuffer(AT + CommandRing.bytes);
  return { channel: new CommandChannel(buffer, AT), view: new DataView(buffer, AT) };
}

// The slot message `sequence` is in, as the engine side reads it.
function message(view: DataView, sequence: number) {
  const at = CommandRing.messages + ((sequence - 1) % COMMAND_SLOTS) * CommandMessage.bytes;
  const u32 = (offset: number) => view.getUint32(at + offset, true);
  const unitCount = view.getUint16(at + CommandMessage.unitCount, true);
  const paramCount = view.getUint8(at + CommandMessage.paramCount);
  return {
    sequence: u32(CommandMessage.sequence),
    kind: view.getUint8(at + CommandMessage.kind),
    mode: view.getUint8(at + CommandMessage.mode),
    options: view.getUint8(at + CommandMessage.options),
    commandId: view.getInt32(at + CommandMessage.commandId, true),
    params: Array.from({ length: paramCount }, (_, i) =>
      view.getFloat32(at + CommandMessage.params + 4 * i, true),
    ),
    unitIds: Array.from({ length: unitCount }, (_, i) => u32(CommandMessage.unitIds + 4 * i)),
  };
}

// A message's text and target, as the engine side reads them.
function textOf(view: DataView, sequence: number): string {
  const at = CommandRing.messages + ((sequence - 1) % COMMAND_SLOTS) * CommandMessage.bytes;
  const length = view.getUint16(at + CommandMessage.textLength, true);
  const bytes = new Uint8Array(view.buffer, view.byteOffset + at + CommandMessage.text, length);
  return new TextDecoder().decode(bytes.slice());
}

function targetOf(view: DataView, sequence: number) {
  const at = CommandRing.messages + ((sequence - 1) % COMMAND_SLOTS) * CommandMessage.bytes;
  return {
    kind: view.getUint8(at + CommandMessage.targetKind),
    id: view.getUint32(at + CommandMessage.targetId, true),
  };
}

// Writes the engine's selection as the engine side does, at sequence `sequence`.
function engineSelects(view: DataView, units: number[], sequence = 2) {
  view.setUint32(CommandRing.selectedCount, units.length, true);
  for (const [i, id] of units.entries())
    view.setUint32(CommandRing.selectedUnits + 4 * i, id, true);
  view.setUint32(CommandRing.selectionSequence, sequence, true);
}

const written = (view: DataView) => view.getUint32(CommandRing.written, true);
const applyAll = (view: DataView) => view.setUint32(CommandRing.applied, written(view), true);
const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

test("a move order is one message with its id, options and position", () => {
  const { channel, view } = ring();
  assert.ok(channel.order(CommandId.Move, [100, 20.5, 300], CommandOption.Shift));
  assert.equal(written(view), 1);
  assert.deepEqual(message(view, 1), {
    sequence: 1,
    kind: CommandKind.Order,
    mode: 0,
    options: 32,
    commandId: 10,
    params: [100, 20.5, 300],
    unitIds: [],
  });
});

test("a selection is one message with its units", () => {
  const { channel, view } = ring();
  assert.ok(channel.select([7, 3], SelectMode.Add));
  const m = message(view, 1);
  assert.deepEqual([m.kind, m.mode, m.unitIds], [CommandKind.Select, SelectMode.Add, [7, 3]]);
});

test("a large selection is set by its first message and added to by the others", () => {
  const { channel, view } = ring();
  assert.ok(channel.select(ids(130)));
  assert.equal(written(view), 3);
  const messages = [1, 2, 3].map((n) => message(view, n));
  assert.deepEqual(
    messages.map((m) => m.mode),
    [SelectMode.Set, SelectMode.Add, SelectMode.Add],
  );
  assert.deepEqual(
    messages.map((m) => m.unitIds.length),
    [64, 64, 2],
  );
  assert.equal(messages[2]?.unitIds[1], 130);
});

test("clearing the selection is a set of no units", () => {
  const { channel, view } = ring();
  assert.ok(channel.select([]));
  assert.deepEqual(message(view, 1).unitIds, []);
});

test("a full ring takes nothing until the engine side applies", () => {
  const { channel, view } = ring();
  for (let i = 0; i < COMMAND_SLOTS; i++) assert.ok(channel.order(CommandId.Stop, []));
  assert.equal(channel.order(CommandId.Stop, []), false);
  assert.equal(channel.select([1]), false);
  assert.equal(written(view), COMMAND_SLOTS);
  applyAll(view);
  assert.ok(channel.order(CommandId.Move, [1, 2, 3]));
  assert.deepEqual(message(view, COMMAND_SLOTS + 1).params, [1, 2, 3]); // in slot 0 again
});

test("an order with too many parameters is a mistake", () => {
  const { channel } = ring();
  assert.throws(() => channel.order(CommandId.Move, [1, 2, 3, 4, 5]));
});

test("the status is what the engine side wrote", () => {
  const { channel, view } = ring();
  channel.select([1, 2]);
  view.setUint32(CommandRing.applied, 1, true);
  view.setUint32(CommandRing.selectedCount, 2, true);
  view.setInt32(CommandRing.clickCommand, 20, true);
  assert.deepEqual(channel.status(), {
    written: 1,
    applied: 1,
    refused: 0,
    selectedCount: 2,
    clickCommand: 20,
    selectionSequence: 0,
  });
});

test("the options of an order follow the keys held and the button", () => {
  const keys = { shiftKey: true, ctrlKey: false, altKey: true, metaKey: false };
  assert.equal(optionsOf(keys), CommandOption.Shift | CommandOption.Alt);
  assert.equal(optionsOf(keys, true), 32 + 128 + 16);
});

test("a key's actions are one message, one per line, with the modifier keys", () => {
  const { channel, view } = ring();
  assert.ok(channel.action(["group set 1", "specteam 0"], CommandOption.Ctrl));
  const m = message(view, 1);
  assert.deepEqual([m.kind, m.options], [CommandKind.Action, 64]);
  assert.equal(textOf(view, 1), "group set 1\nspecteam 0");
});

test("UI input is one message of its event lines", () => {
  const { channel, view } = ring();
  assert.ok(channel.uiInput(["press 120 40 1", "release 120 40 1"]));
  assert.equal(message(view, 1).kind, CommandKind.UiInput);
  assert.equal(textOf(view, 1), "press 120 40 1\nrelease 120 40 1");
});

test("an action message is text of one line per action, and no longer than the ring holds", () => {
  assert.throws(() => actionText([]));
  assert.throws(() => actionText(["select\nstop"]));
  assert.throws(() => actionText(["x".repeat(MAX_COMMAND_TEXT + 1)]));
  assert.equal(actionText(["x".repeat(MAX_COMMAND_TEXT)]).length, MAX_COMMAND_TEXT);
});

test("a right click is the default command's message, with its target and ground point", () => {
  const { channel, view } = ring();
  const ground = [10, 2, 30] as const;
  assert.ok(
    channel.defaultClick({ kind: TargetKind.Unit, id: 5, ground }, CommandOption.RightButton),
  );
  const m = message(view, 1);
  assert.deepEqual([m.kind, m.options, m.params], [CommandKind.DefaultClick, 16, [10, 2, 30]]);
  assert.deepEqual(targetOf(view, 1), { kind: TargetKind.Unit, id: 5 });
});

test("a click with a command chosen carries the command; on the ground no target id", () => {
  const { channel, view } = ring();
  assert.ok(
    channel.commandClick(CommandId.Reclaim, { kind: TargetKind.Ground, ground: [1, 2, 3] }),
  );
  const m = message(view, 1);
  assert.deepEqual([m.kind, m.commandId], [CommandKind.CommandClick, 90]);
  assert.deepEqual(targetOf(view, 1), { kind: TargetKind.Ground, id: 0 });
});

test("the engine's selection is read from the ring", () => {
  const { channel, view } = ring();
  assert.deepEqual(channel.engineSelection(), []);
  engineSelects(view, [4, 9]);
  assert.deepEqual(channel.engineSelection(), [4, 9]);
});

test("the engine's selection is not read while the engine side rewrites it", () => {
  const { channel, view } = ring();
  engineSelects(view, [4, 9], 3);
  assert.equal(channel.engineSelection(), null);
});

test("the ring is settled when the engine side has applied all that was written", () => {
  const { channel, view } = ring();
  assert.ok(channel.settled());
  channel.select([1]);
  assert.equal(channel.settled(), false);
  applyAll(view);
  assert.ok(channel.settled());
});

test("a request to the data source carries its number, its modifier keys and its text", () => {
  const { channel, view } = ring();
  assert.ok(channel.luaRequest(12, "defs", 32));
  const m = message(view, 1);
  assert.deepEqual([m.kind, m.commandId, m.options], [CommandKind.LuaRequest, 12, 32]);
  assert.equal(textOf(view, 1), "defs");
});

test("a request needs a text of one to the message's size", () => {
  const { channel } = ring();
  assert.throws(() => channel.luaRequest(1, ""), /one to 256 bytes/);
  assert.throws(() => channel.luaRequest(1, "x".repeat(MAX_COMMAND_TEXT + 1)), /one to 256 bytes/);
});

// Writes the last key press's report as the engine side does, at sequence `sequence`.
function engineKey(view: DataView, message: number, actions: string, sequence = 2) {
  const bytes = new TextEncoder().encode(actions);
  new Uint8Array(view.buffer, view.byteOffset + CommandRing.keyActions).set(bytes);
  view.setUint32(CommandRing.keyActionsLength, bytes.length, true);
  view.setUint32(CommandRing.keyMessage, message, true);
  view.setUint32(CommandRing.keyMicros, 85, true);
  view.setUint32(CommandRing.keySequence, sequence, true);
}

test("a key is one message of its edge, key code, scan code and modifier keys", () => {
  const { channel, view } = ring();
  assert.equal(channel.key(KeyEdge.Press, 97, 4, CommandOption.Ctrl), 1);
  const m = message(view, 1);
  assert.deepEqual([m.kind, m.mode, m.commandId, m.options], [CommandKind.Key, 1, 97, 64]);
  assert.equal(targetOf(view, 1).id, 4);
});

test("a key is not written into a full ring", () => {
  const { channel } = ring();
  for (let i = 0; i < COMMAND_SLOTS; i++) channel.key(KeyEdge.Press, 97, 4);
  assert.equal(channel.key(KeyEdge.Release, 97, 4), 0);
});

test("the last key press's report is read from the ring", () => {
  const { channel, view } = ring();
  assert.deepEqual(channel.lastKey(), { message: 0, micros: 0, actions: [] });
  engineKey(view, 3, "togglelos\nselect AllMap++_ClearSelection_SelectAll+");
  assert.deepEqual(channel.lastKey(), {
    message: 3,
    micros: 85,
    actions: ["togglelos", "select AllMap++_ClearSelection_SelectAll+"],
  });
});

test("the last key press's report is not read while the engine side rewrites it", () => {
  const { channel, view } = ring();
  engineKey(view, 3, "togglelos", 3);
  assert.equal(channel.lastKey(), null);
});
