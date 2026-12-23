import assert from "node:assert/strict";
import { test } from "node:test";
import { CommandId } from "../../../renderer/ts/scene/dist/index.js";
import { formationCommand, pressedUnit } from "./formation.mjs";

test("a line is a move with nothing chosen, the chosen command where the widget draws lines", () => {
  assert.equal(formationCommand({ kind: "idle" }), CommandId.Move);
  assert.equal(formationCommand({ kind: "command", commandId: CommandId.Fight }), CommandId.Fight);
  assert.equal(formationCommand({ kind: "command", commandId: CommandId.UnloadUnits }), 81);
});

test("no line for a command the widget does not spread, a building, or a drag", () => {
  assert.equal(formationCommand({ kind: "command", commandId: CommandId.Reclaim }), null);
  assert.equal(formationCommand({ kind: "command", commandId: -120 }), null);
  assert.equal(formationCommand({ kind: "drag" }), null);
});

test("a drag back onto its unit is that unit's order with nothing chosen, a line with a command", () => {
  assert.equal(pressedUnit({ kind: "idle" }, 5), 5);
  assert.equal(pressedUnit({ kind: "command", commandId: CommandId.Fight }, 5), -1);
});
