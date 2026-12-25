import assert from "node:assert/strict";
import { test } from "node:test";
import { type GameFile, packGroups } from "./groups.ts";

const file = (name: string, md5 = name): GameFile => ({ name, md5, size: 1 });
const groupsOf = (files: GameFile[], skirmish: string[], legion: string[] = []) =>
  packGroups(files, { skirmish: new Set(skirmish), legion: new Set(legion) });

test("the opened files are apart from the others, code and models each", () => {
  const files = ["units/a.lua", "units/b.lua", "objects3d/a.s3o", "objects3d/b.s3o"];
  const groups = groupsOf(
    files.map((name) => file(name)),
    ["units/a.lua", "objects3d/a.s3o"],
  );
  assert.deepEqual(groups, {
    code: ["units/a.lua"],
    models: ["objects3d/a.s3o"],
    legion: [],
    rest: ["units/b.lua"],
    others: ["objects3d/b.s3o"],
  });
});

test("Legion's models are those that only its games open, and its code is ahead", () => {
  const files = [file("units/leg.lua"), file("objects3d/leg.s3o"), file("objects3d/rock.s3o")];
  const opened = files.map((f) => f.md5);
  const groups = groupsOf(files, ["objects3d/rock.s3o"], opened);
  assert.deepEqual(groups.legion, ["objects3d/leg.s3o"]);
  assert.deepEqual(groups.models, ["objects3d/rock.s3o"]);
  assert.deepEqual(groups.code, ["units/leg.lua"]);
});

test("unit scripts are ahead though no traced game opened them, their sources are not", () => {
  const groups = groupsOf([file("scripts/Units/a.cob"), file("scripts/Units/a.bos")], []);
  assert.deepEqual(groups.code, ["scripts/Units/a.cob"]);
  assert.deepEqual(groups.rest, ["scripts/Units/a.bos"]);
});

test("a unit's model lies beside its wreck's, and a file of two names is there once", () => {
  const names = ["objects3d/tank.s3o", "objects3d/plane.s3o", "objects3d/tank_dead.s3o"];
  const files = [...names.map((name) => file(name)), file("objects3d/copy.s3o", names[1])];
  assert.deepEqual(groupsOf(files, names).models, [names[1], names[0], names[2]]);
});
