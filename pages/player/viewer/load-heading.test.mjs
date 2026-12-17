import assert from "node:assert/strict";
import { test } from "node:test";
import { headingOfBattle, headingOfReplay } from "./load-heading.mjs";

test("a replay is headed by its map, with the team sizes and players under it", () => {
  const info = { map: { name: "Great Divide" }, teams: [["a", "b"], ["c"]] };
  assert.deepEqual(headingOfReplay(info), {
    title: "Great Divide",
    subtitle: "2 against 1",
    lines: ["a, b", "c"],
  });
});

test("a long team is cut after eight players and the rest counted", () => {
  const names = Array.from({ length: 11 }, (_, i) => `p${i}`);
  const { lines } = headingOfReplay({ map: { name: "M" }, teams: [names, ["x"]] });
  assert.equal(lines[0], "p0, p1, p2, p3, p4, p5, p6, p7 and 3 more");
});

test("a replay of which nothing is known has a plain heading", () => {
  assert.deepEqual(headingOfReplay(undefined), { title: "Replay", subtitle: "", lines: [] });
});

test("a spectated battle is headed by its map, with the lobby's title", () => {
  assert.deepEqual(headingOfBattle({ map: "Forge v2.3", title: "8v8 | Min chev: 2" }), {
    title: "Forge v2.3",
    subtitle: "Spectating live",
    lines: ["8v8 | Min chev: 2"],
  });
  assert.equal(headingOfBattle(undefined).title, "Live battle");
});
