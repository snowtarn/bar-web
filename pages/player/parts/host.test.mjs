import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeGame } from "../embed/fake-game.mjs";
import { PAGE } from "../ui/graph/own-marks.mjs";
import { Parts } from "./host.mjs";

function parts() {
  const { ctx, done } = fakeGame();
  return { ctx, done, parts: new Parts(null, ctx) };
}

test("a part is told what it asked for at once, and then what has changed", () => {
  const { ctx, parts: host } = parts();
  const player = host.player("one");
  const seconds = [];
  player.on({ time: (time) => seconds.push(time.seconds) });
  player.send("state", { topics: ["time"] });
  host.tell();
  ctx.transport.now.frame = 130;
  host.tell();
  player.send("state", { topics: [] });
  ctx.transport.now.frame = 160;
  host.tell();
  assert.deepEqual(seconds, [0, 1]);
});

test("a part's marks and buttons are its own", () => {
  const { done, parts: host } = parts();
  const player = host.player("one");
  player.send("timeline", { groups: [], events: [] });
  player.send("buttons", { buttons: [] });
  assert.deepEqual(
    done.slice(0, 2).map(([what, , owner]) => [what, owner]),
    [
      ["marks", "one"],
      ["extras", "one"],
    ],
  );
});

test("a press is told to whose it is", () => {
  const { ctx, parts: host } = parts();
  const pressed = [];
  ctx.tellPage = (type, { id }) => pressed.push(["page", type, id]);
  for (const name of ["one", "two"])
    host.player(name).on({ buttonClick: ({ id }) => pressed.push([name, id]) });
  host.pressed("two", "buttonClick", "a");
  host.pressed(PAGE, "timelineClick", "b");
  assert.deepEqual(pressed, [
    ["two", "a"],
    ["page", "timelineClick", "b"],
  ]);
});

test("a part cannot send what the protocol does not have, nor open a recording", () => {
  const player = parts().parts.player("one");
  assert.throws(() => player.send("nothing"), /cannot send nothing/);
  assert.throws(() => player.send("open", { protocol: 1 }), /cannot send open/);
  assert.throws(() => player.send("seek", { seconds: "far" }), /seek.seconds is no number/);
});
