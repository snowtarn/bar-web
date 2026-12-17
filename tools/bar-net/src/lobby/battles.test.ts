import assert from "node:assert/strict";
import { test } from "node:test";
import { Battles, type BattleView, refusal, rejoinRefusal, spectatable } from "./battles.ts";
import { parseLine } from "./protocol.ts";

const OPENED = "7 0 0 Host 1.2.3.4 8452 16 0 0 1\tRecoil\t2026.09.03\tMap\tTitle\tGame";

function battlesFrom(lines: string[]): Battles {
  const battles = new Battles();
  for (const line of lines) battles.apply(parseLine(line), 1000);
  return battles;
}

test("a battle opens with its founder as user", () => {
  const battle = battlesFrom([`BATTLEOPENED ${OPENED}`]).get(7);
  assert.equal(battle?.engineVersion, "2026.09.03");
  assert.deepEqual(battle?.users, ["Host"]);
  assert.equal(battle?.running, false);
});

test("users join and leave", () => {
  const battles = battlesFrom([
    `BATTLEOPENED ${OPENED}`,
    "JOINEDBATTLE 7 a",
    "JOINEDBATTLE 7 b",
    "JOINEDBATTLE 7 c",
    "LEFTBATTLE 7 c",
    "UPDATEBATTLEINFO 7 1 0 1 Map",
  ]);
  const battle = battles.get(7);
  assert.deepEqual(battle?.users, ["Host", "a", "b"]);
  assert.equal(battle?.spectatorCount, 1);
});

test("the founder going in game starts the battle and reports it once", () => {
  const battles = battlesFrom([`BATTLEOPENED ${OPENED}`]);
  const started = battles.apply(parseLine("CLIENTSTATUS Host 1"), 5000);
  assert.equal(started?.kind, "started");
  assert.equal(started?.battle.startedAt, 5000);
  assert.equal(battles.apply(parseLine("CLIENTSTATUS Host 1"), 6000), undefined);
  assert.equal(battles.get(7)?.running, true);
  assert.equal(battles.apply(parseLine("CLIENTSTATUS Host 0"), 7000)?.kind, "ended");
});

test("a closed battle is gone", () => {
  assert.equal(battlesFrom([`BATTLEOPENED ${OPENED}`, "BATTLECLOSED 7"]).get(7), undefined);
});

test("spectatable: running, open and on our engine", () => {
  const battles = battlesFrom([`BATTLEOPENED ${OPENED}`, "CLIENTSTATUS Host 1"]);
  const battle = battles.get(7);
  assert.ok(battle);
  assert.ok(spectatable(battle, { engineVersions: ["2026.09.03"] }));
  assert.ok(!spectatable(battle, { engineVersions: ["2025.01.01"] }));
  assert.ok(!spectatable({ ...battle, locked: true }, { engineVersions: ["2026.09.03"] }));
  assert.ok(!spectatable({ ...battle, passworded: true }, { engineVersions: ["2026.09.03"] }));
  assert.ok(!spectatable({ ...battle, running: false }, { engineVersions: ["2026.09.03"] }));
  const maps = (names: string[]) => ({ engineVersions: ["2026.09.03"], maps: new Set(names) });
  assert.ok(spectatable(battle, maps(["Map"])));
  assert.ok(!spectatable(battle, maps(["Other"])));
});

test("a battle running at login has no start time", () => {
  const battles = battlesFrom([`BATTLEOPENED ${OPENED}`, "CLIENTSTATUS Host 1"]);
  battles.forgetStarts();
  assert.equal(battles.get(7)?.startedAt, undefined);
  assert.equal(battles.get(7)?.running, true);
});

test("a refusal says why a spectator may not join", () => {
  const battle = battlesFrom([`BATTLEOPENED ${OPENED}`, "CLIENTSTATUS Host 1"]).get(
    7,
  ) as BattleView;
  const ours = { engineVersions: ["2026.09.03"] };
  assert.equal(refusal(battle, ours), undefined);
  assert.equal(refusal({ ...battle, locked: true }, ours), "locked");
  assert.equal(refusal({ ...battle, running: false }, ours), "not running");
  assert.match(refusal(battle, { engineVersions: ["2026.11.06"] }) ?? "", /engine 2026.09.03/);
});

test("a start an earlier login saw is kept for a running battle whose start this one did not see", () => {
  const battles = battlesFrom([`BATTLEOPENED ${OPENED}`, "CLIENTSTATUS Host 1"]);
  battles.forgetStarts(); // the login's
  battles.knowStart(7, 400);
  assert.equal(battles.get(7)?.startedAt, 400);
  battles.knowStart(7, 900); // a start already known stays
  assert.equal(battles.get(7)?.startedAt, 400);
  const room = battlesFrom([`BATTLEOPENED ${OPENED}`]);
  room.knowStart(7, 400); // not running: no start
  assert.equal(room.get(7)?.startedAt, undefined);
});

test("rejoinRefusal: a running battle on our engine, passworded or locked", () => {
  const battle = battlesFrom([`BATTLEOPENED ${OPENED}`, "CLIENTSTATUS Host 1"]).get(7);
  assert.ok(battle);
  const ours = { engineVersions: ["2026.09.03"] };
  assert.equal(rejoinRefusal({ ...battle, passworded: true, locked: true }, ours), undefined);
  assert.equal(rejoinRefusal({ ...battle, running: false }, ours), "not running");
  assert.match(rejoinRefusal(battle, { engineVersions: ["2025.01.01"] }) ?? "", /engine/);
});
