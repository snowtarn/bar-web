import assert from "node:assert/strict";
import { test } from "node:test";
import { CommandId, TargetKind } from "../../../renderer/ts/scene/dist/index.js";
import { createInputMode, IDLE } from "./input-mode.mjs";
import {
  clickMeaning,
  clickTarget,
  createCommandBook,
  hintBottom,
  modeHint,
  orders,
} from "./orders.mjs";

const attacking = { kind: "command", commandId: CommandId.Attack };

test("in idle a right click gives the default order and a left click is not an order", () => {
  assert.equal(clickMeaning(IDLE, 2), "default");
  assert.equal(clickMeaning(IDLE, 0), null);
});

test("with a command chosen a left click gives it and a right click drops it", () => {
  assert.equal(clickMeaning(attacking, 0), "give");
  assert.equal(clickMeaning(attacking, 2), "cancel");
});

test("the middle button is never an order", () => {
  assert.equal(clickMeaning(attacking, 1), null);
});

test("the hint names the chosen command, and is empty without one", () => {
  assert.match(modeHint(attacking), /^Attack: click a target/);
  assert.equal(modeHint(IDLE), "");
  assert.match(modeHint({ kind: "command", commandId: -42 }), /^Build: click the ground/);
});

test("a command given on a target says so in its hint", () => {
  assert.match(
    modeHint({ kind: "command", commandId: CommandId.Reclaim }),
    /^Reclaim: click a target/,
  );
  assert.match(
    modeHint({ kind: "command", commandId: CommandId.AreaAttack }),
    /^Area attack: click/,
  );
});

test("a click is on the unit under it, else the feature, else the ground", () => {
  const ground = [1, 2, 3];
  assert.deepEqual(clickTarget(5, 9, ground), { kind: TargetKind.Unit, id: 5, ground });
  assert.deepEqual(clickTarget(-1, 9, ground), { kind: TargetKind.Feature, id: 9, ground });
  assert.deepEqual(clickTarget(-1, -1, ground), { kind: TargetKind.Ground, ground });
});

test("BAR's own commands are named by the GUI's description, an area asks for a drag", () => {
  const areaMex = { kind: "command", commandId: 10100 };
  assert.match(modeHint(areaMex, { type: 11, name: "Area Mex" }), /^Area Mex: drag an area/);
  assert.match(modeHint(areaMex), /^Command: click ·/);
  assert.match(
    modeHint({ kind: "command", commandId: CommandId.Reclaim }, { type: 19, name: "Reclaim" }),
    /^Reclaim: drag an area/,
  );
});

test("a command is described once, from the data source, and asked again after a failure", async () => {
  const asked = [];
  let answer = Promise.reject(new Error("busy"));
  const book = createCommandBook((text) => {
    asked.push(text);
    return answer;
  });
  assert.equal(book.describe(10100), null);
  await answer.catch(() => {});
  await Promise.resolve();
  answer = Promise.resolve(JSON.stringify({ id: 10100, type: 11, name: "Mex", title: "Area Mex" }));
  book.describe(10100);
  await answer;
  await Promise.resolve();
  assert.deepEqual(book.describe(10100), { type: 11, name: "Area Mex" });
  assert.deepEqual(asked, ["command 10100", "command 10100"]);
  assert.equal(book.describe(-5), null); // a building needs no description
});

test("a touch screen shows no hint while a command or a building is chosen", () => {
  assert.equal(modeHint({ kind: "command", commandId: -12 }, null, true), "");
  assert.equal(modeHint({ kind: "command", commandId: 10 }, null, true), "");
});

test("nothing is asked with no command chosen, or for a building", () => {
  const asked = [];
  const book = createCommandBook(async (text) => asked.push(text));
  assert.equal(book.describe(undefined), null);
  assert.equal(book.describe(-207), null);
  assert.deepEqual(asked, []);
});

const pictureAt = (...rect) => ({ rect });
const HINT = { left: 550, right: 890, height: 30 };

test("the hint stands over the panels it would cover", () => {
  assert.equal(hintBottom([], HINT, 900), 24);
  const besideIt = pictureAt(0, 500, 320, 900);
  assert.equal(hintBottom([besideIt], HINT, 900), 24);
  const orderMenu = pictureAt(328, 783, 647, 900);
  const unitGroups = pictureAt(654, 863, 846, 900);
  assert.equal(hintBottom([unitGroups, orderMenu, besideIt], HINT, 900), 123);
});

test("a panel high above the hint does not move it", () => {
  assert.equal(hintBottom([pictureAt(450, 0, 980, 240)], HINT, 900), 24);
});

test("a building chosen and a building placed are counted apart from other orders", (t) => {
  globalThis.document = { createElement: () => ({ style: {}, getBoundingClientRect: () => ({}) }) };
  t.after(() => delete globalThis.document);
  const root = { append() {}, clientWidth: 800, clientHeight: 600, style: {} };
  const viewer = {
    pixelRatio: 1,
    pick: () => 7,
    pickFeature: () => -1,
    units: { position: () => [0, 0, 0] },
    groundAt: () => [0, 0, 0],
  };
  const channel = { defaultClick: () => true, commandClick: () => true };
  const part = orders.create({ viewer, channel, canvas: root, root, mode: createInputMode() });
  part.rightClickAt([1, 1], {});
  part.choose(-12);
  part.giveAt([1, 1], {});
  const { orders: given, builds, buildings } = part.report();
  assert.deepEqual({ given, builds, buildings }, { given: 2, builds: 1, buildings: 1 });
});
