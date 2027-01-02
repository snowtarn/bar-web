import assert from "node:assert/strict";
import { test } from "node:test";
import { commandQueue, Refused } from "./command-queue.mjs";

test("commands that come early are obeyed in their order once the interface is there", async () => {
  const obeyed = [];
  const { on, arrived } = commandQueue(["pause", "speed"], () => {});
  const early = [on.pause({ type: "pause" }), on.speed({ type: "speed", speed: 2 })];
  assert.deepEqual(obeyed, []);
  const note = (message) => obeyed.push(message.type);
  arrived({ pause: note, speed: note });
  await Promise.all(early);
  assert.deepEqual(obeyed, ["pause", "speed"]);
});

test("a command that is refused is told as an error", async () => {
  const said = [];
  const { on, arrived } = commandQueue(["quality"], (type, fields) => said.push([type, fields]));
  arrived({
    quality: () => {
      throw new Refused("there is no such quality");
    },
  });
  await on.quality({ type: "quality" });
  assert.deepEqual(said, [["error", { kind: "message", text: "there is no such quality" }]]);
});

test("a refusal from another bundle is told too, and any other error is thrown", async () => {
  const said = [];
  const { on, arrived } = commandQueue(["speed", "pause"], (type) => said.push(type));
  const fail = (error) => () => {
    throw error;
  };
  arrived({
    speed: fail(Object.assign(new Error("no"), { name: "Refused" })),
    pause: fail(new Error("broken")),
  });
  await on.speed({ type: "speed" });
  assert.deepEqual(said, ["error"]);
  await assert.rejects(on.pause({ type: "pause" }), /broken/);
});
