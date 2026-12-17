import assert from "node:assert/strict";
import { test } from "node:test";
import { CMD, createOrderPad } from "./touch-orders.mjs";

const order = (id, immediate = false) => ({ id, command: CMD[id], immediate });
const byId = {
  attack: order("attack"),
  patrol: order("patrol"),
  stop: order("stop", true),
  move: order("move"),
};

// A pad on fake orders and channel; `log` lists what they were asked.
function padOn() {
  const log = [];
  let chosen = null;
  const orders = {
    chosenCommand: () => chosen,
    choose: (id) => {
      chosen = id;
      log.push(`choose ${id}`);
    },
    drop: () => {
      chosen = null;
      log.push("drop");
    },
  };
  const channel = {
    order: (id, params, options) => log.push(`order ${id} [${params}] ${options}`),
  };
  const optionsOf = (keys) => (keys.shiftKey ? 32 : 0);
  return { pad: createOrderPad({ orders, channel, optionsOf }), log };
}

test("a button chooses its command, and the same button again drops it", () => {
  const { pad, log } = padOn();
  pad.press(byId.attack);
  assert.equal(pad.lit(byId.attack), true);
  pad.press(byId.attack);
  assert.deepEqual(log, [`choose ${CMD.attack}`, "drop"]);
  assert.equal(pad.lit(byId.attack), false);
});

test("stop also drops a command that was chosen", () => {
  const { pad, log } = padOn();
  pad.press(byId.patrol);
  pad.press(byId.stop);
  assert.deepEqual(log, [`choose ${CMD.patrol}`, "drop", "order 0 [] 0"]);
});

test("choosing another command replaces the first", () => {
  const { pad } = padOn();
  pad.press(byId.attack);
  pad.press(byId.patrol);
  assert.deepEqual([pad.lit(byId.attack), pad.lit(byId.patrol)], [false, true]);
});

test("stop is given at once, never lit", () => {
  const { pad, log } = padOn();
  pad.press(byId.stop);
  assert.deepEqual(log, ["order 0 [] 0"]);
  assert.equal(pad.lit(byId.stop), false);
});

test("queue holds shift for the presses and for stop", () => {
  const { pad, log } = padOn();
  assert.deepEqual(pad.keys(), {});
  assert.equal(pad.toggleQueue(), true);
  assert.deepEqual(pad.keys(), { shiftKey: true });
  pad.press(byId.stop);
  assert.deepEqual(log, ["order 0 [] 32"]);
  assert.equal(pad.toggleQueue(), false);
});
