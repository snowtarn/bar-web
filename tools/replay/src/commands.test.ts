import assert from "node:assert/strict";
import { test } from "node:test";
import { COMMANDS } from "./commands.ts";
import { ExitError } from "./common/exit-error.ts";

async function usageError(name: string, args: string[]) {
  const command = COMMANDS[name];
  assert.ok(command, name);
  await assert.rejects((await command.load()).run(args), (e) => e instanceof ExitError, name);
}

test("a command run without what it needs says its usage, as an expected failure", async () => {
  await usageError("index", []);
  await usageError("stats", []);
  await usageError("benchmark", ["game.sdfz"]);
  await usageError("benchmark-make", ["--out", "out", "no-such-scenario"]);
  await usageError("stats", ["recording-dir"]);
  await usageError("migrate-heights", []);
  await usageError("migrate-heights", ["--root", "out"]);
  await usageError("migrate-heights", ["--root", "out", "--all", "--replay", "aa"]);
});
