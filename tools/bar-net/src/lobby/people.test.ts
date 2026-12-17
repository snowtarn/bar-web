import assert from "node:assert/strict";
import { test } from "node:test";
import { People, parseSkill, skillTags } from "./people.ts";

test("skills as the lobby writes them", () => {
  assert.deepEqual(parseSkill("24.5"), { value: 24.5, origin: "rating" });
  assert.deepEqual(parseSkill("#24.5#"), { value: 24.5, origin: "stale" });
  assert.deepEqual(parseSkill("[18.2]"), { value: 18.2, origin: "rating" });
  assert.deepEqual(parseSkill("(6)"), { value: 6, origin: "rank" });
  assert.equal(parseSkill("none"), undefined);
});

test("skill tags of a SETSCRIPTTAGS line, by lower case name, the others ignored", () => {
  const tags = skillTags(
    "game/players/bob/skill=24.5\tgame/players/bob/skilluncertainty=2\tgame/modoptions/x=1\tgame/players/al/skill=(3)",
  );
  assert.deepEqual([...tags.keys()], ["bob", "al"]);
});

test("a user: country from ADDUSER, rank and state from CLIENTSTATUS, skill from the tags", () => {
  const people = new People();
  people.apply({ command: "ADDUSER", args: "Bob SE 1234 5" });
  people.apply({ command: "CLIENTSTATUS", args: "Bob 9" }); // in game, rank 3
  people.apply({ command: "SETSCRIPTTAGS", args: "game/players/bob/skill=20.1" });
  assert.deepEqual(people.get("Bob"), {
    country: "SE",
    rank: 3,
    away: false,
    inGame: true,
    skill: { value: 20.1, origin: "rating" },
  });
  people.apply({ command: "REMOVEUSER", args: "Bob" });
  assert.equal(people.get("Bob").country, "??");
});
