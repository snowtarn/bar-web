import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { ExitError } from "../common/exit-error.ts";
import { tempDir, writeReplay } from "../common/testing.ts";
import { engineThreadArgs, parsePublishArgs } from "./options.ts";
import { plan } from "./plan.ts";
import {
  earlyList,
  forgetEngineRun,
  identify,
  type Publish,
  readers,
  timesLine,
} from "./publish.ts";
import { runInTurn, runTogether, type Step } from "./steps.ts";

const ID = "0123456789abcdef0123456789abcdef";

// A publish of a minimal replay into a new out root, with the options given.
function publishOf(...options: string[]): Publish {
  const dir = tempDir();
  const replay = writeReplay(dir);
  return identify(parsePublishArgs([...options, replay, join(dir, "out")]));
}

test("the engine's log of a failed recording is kept when the game is recorded again", () => {
  const work = tempDir();
  mkdirSync(join(work, "record", "engine"), { recursive: true });
  writeFileSync(join(work, "record", "engine", "engine.log"), "the reason");
  forgetEngineRun(work);
  assert.equal(readFileSync(join(work, "failed-engine.log"), "utf8"), "the reason");
  assert.equal(existsSync(join(work, "record")), false);
});

const lineOf = (text: string, start: string) => text.split("\n").find((l) => l.startsWith(start));

test("a missing out root or an unknown option is a usage error", () => {
  assert.throws(() => parsePublishArgs(["game.sdfz"]), ExitError);
  assert.throws(() => parsePublishArgs(["--nope", "game.sdfz", "out"]), /Unknown option/);
});

test("a raw recording that is not there is refused", () => {
  assert.throws(() => parsePublishArgs(["--raw", "/none.zst", "game.sdfz", "out"]), /no such raw/);
});

test("the plan names the replay, its key and every step as pending", () => {
  const text = plan(publishOf());
  assert.equal(lineOf(text, "replay"), `replay ${ID} (Test Map)`);
  assert.match(lineOf(text, "key") ?? "", /^key {4}i\d+-f\d+-full-[0-9a-f]{8}$/);
  assert.match(lineOf(text, "folder") ?? "", new RegExp(`^folder recordings/${ID}/2026.09.03/i`));
  assert.match(text, /state {2}not published/);
  assert.match(text, / {2}record +pending/);
  assert.match(text, / {2}index +pending/);
  assert.match(text, /nice {3}record 15, the other steps 19$/m);
});

test("the plan shows the texture steps skipped with --no-textures, and the steps done", () => {
  const p = publishOf("--no-textures");
  mkdirSync(p.work, { recursive: true });
  writeFileSync(join(p.work, "encode.done"), "");
  const text = plan(p);
  assert.match(text, / {2}textures +skipped/);
  assert.match(text, / {2}early-textures +skipped/);
  assert.match(text, / {2}encode +done/);
});

test("a folder with its publish manifest counts as finished", () => {
  const p = publishOf();
  mkdirSync(p.keyDir, { recursive: true });
  writeFileSync(join(p.keyDir, "publish.json"), "{}");
  assert.match(plan(p), /state {2}finished/);
});

test("a draft has its own key and says so in the plan", () => {
  const draft = plan(publishOf("--draft"));
  assert.match(draft, /draft {2}chunks brotli-5, phone textures -fast/);
  assert.notEqual(lineOf(draft, "key"), lineOf(plan(publishOf()), "key"));
});

test("low memory keeps the key and every step but the early textures", () => {
  const usual = publishOf();
  const low = publishOf("--low-memory");
  const names = (p: Publish) => readers(p, false).map(([step]) => step);
  assert.equal(low.keyName, usual.keyName);
  assert.deepEqual(names(usual), ["encode", "assets", "stats", "early-textures"]);
  assert.deepEqual(names(low), ["encode", "assets", "stats"]);
});

test("the engine's threads are passed on only when given, and keep the key", () => {
  const usual = publishOf();
  const one = publishOf("--engine-threads", "1");
  assert.deepEqual(engineThreadArgs(usual.o), []);
  assert.deepEqual(engineThreadArgs(one.o), ["--engine-threads", "1"]);
  assert.equal(one.keyName, usual.keyName);
  assert.throws(() => publishOf("--engine-threads", "0"), /takes a count/);
});

test("steps in turn never overlap, and end at the first that fails", async () => {
  const seen: string[] = [];
  const step = (name: string, fails = false): Step => [
    name,
    async () => {
      seen.push(`${name} starts`);
      await setImmediate();
      if (fails) throw new Error(`${name} failed`);
      seen.push(`${name} ends`);
    },
  ];
  await assert.rejects(runInTurn([step("encode"), step("assets", true), step("stats")]), {
    message: "assets failed",
  });
  assert.deepEqual(seen, ["encode starts", "encode ends", "assets starts"]);
});

test("early textures wait for nothing once the asset step ended or the recording failed", async () => {
  const p = publishOf();
  mkdirSync(p.work, { recursive: true });
  writeFileSync(join(p.work, "assets.ended"), "");
  assert.equal(await earlyList(p), false);
  const failed = publishOf();
  mkdirSync(failed.work, { recursive: true });
  writeFileSync(`${failed.raw}.failed`, "");
  assert.equal(await earlyList(failed), false);
});

test("steps run together that fail are named, with their log", async () => {
  const fail = async () => {
    throw new Error("no");
  };
  const ok = async () => {};
  const run = { work: "/work", log: () => {}, ran: [] };
  await assert.rejects(
    runTogether(run, [
      ["encode", ok],
      ["early-textures", fail],
      ["stats", ok],
    ]),
    { message: "failed: early-textures (log: /work/early-textures.log)" },
  );
});

test("a recording made elsewhere is unpacked, not recorded", () => {
  const file = join(tempDir(), "game.rec");
  writeFileSync(file, "");
  const text = plan(publishOf("--package", file));
  assert.match(text, / {2}record +skipped/);
  assert.match(text, / {2}unpack +pending/);
});

test("the last line has the package's hash once it is known", () => {
  const p = publishOf();
  assert.equal(JSON.parse(timesLine(p)).package, null);
  mkdirSync(p.work, { recursive: true });
  writeFileSync(join(p.work, "package.sha256"), "abc\n");
  assert.equal(JSON.parse(timesLine(p)).package, "abc");
});
