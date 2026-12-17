import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { minimalReplay, tempDir } from "../common/testing.ts";
import { problems } from "./precheck.ts";

const demo = (engine = "2026.09.03") =>
  gunzipSync(minimalReplay({ engine, game: "Game 1", map: "Nowhere 1.0" }));

// A content folder with the game's rapid package and the map's archive.
function content(): string {
  const dir = tempDir();
  mkdirSync(join(dir, "rapid", "repos", "byar"), { recursive: true });
  writeFileSync(join(dir, "rapid", "repos", "byar", "versions.gz"), gzipSync("t,abc123,,Game 1\n"));
  mkdirSync(join(dir, "packages"));
  writeFileSync(join(dir, "packages", "abc123.sdp"), "");
  mkdirSync(join(dir, "maps"));
  writeFileSync(join(dir, "maps", "nowhere_1.0.sd7"), "");
  return dir;
}

test("with its engine, game and map, a replay without checksums is still refused", () => {
  assert.deepEqual(problems(demo(), content(), "2026.09.03"), [
    "the replay carries no checksums to verify",
  ]);
});

test("a replay of another engine version is refused, naming both", () => {
  assert.ok(
    problems(demo("2025.06.19"), content(), "2026.09.03").includes(
      "replay recorded with engine 2025.06.19, this build is 2026.09.03",
    ),
  );
});

test("a game in no rapid repository, or not downloaded, is refused", () => {
  const dir = content();
  rmSync(join(dir, "packages", "abc123.sdp"));
  assert.ok(
    problems(demo(), dir, "2026.09.03").includes(
      "game 'Game 1' (package abc123) is not downloaded",
    ),
  );
  rmSync(join(dir, "rapid"), { recursive: true });
  assert.ok(
    problems(demo(), dir, "2026.09.03")[0]?.startsWith("game 'Game 1' is in no rapid repository"),
  );
});

test("a map whose archive is not there is refused", () => {
  const dir = content();
  rmSync(join(dir, "maps", "nowhere_1.0.sd7"));
  assert.ok(
    problems(demo(), dir, "2026.09.03").includes(`map 'Nowhere 1.0' is not in ${dir}/maps`),
  );
});
