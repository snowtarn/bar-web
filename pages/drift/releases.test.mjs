import assert from "node:assert/strict";
import { test } from "node:test";
import { launcherEngines, newerThan, releases } from "./releases.mjs";

const LS_REMOTE = [
  "aaa\trefs/tags/2026.11.10",
  "bbb\trefs/tags/2026.11.10^{}",
  "ccc\trefs/tags/2026.11.02",
  "ddd\trefs/tags/spring_bar_{BAR}105.1.1",
].join("\n");

const setup = (display, engine) => ({ package: { display }, launch: { engine } });

test("releases are the dated tags, oldest first, at their peeled commit", () => {
  assert.deepEqual(
    [...releases(LS_REMOTE)],
    [
      ["2026.11.02", "ccc"],
      ["2026.11.10", "bbb"],
    ],
  );
});

test("newer releases are those after the newest supported one", () => {
  const tags = ["2026.09.03", "2026.11.06", "2026.11.10"];
  assert.deepEqual(newerThan(tags, ["2026.11.06", "2026.09.03"]), ["2026.11.10"]);
});

test("the launcher's engines are named once per setup name", () => {
  const config = {
    setups: [
      setup("Alpha", "recoil_2026.09.03"),
      setup("Alpha", "recoil_2026.09.03"),
      setup("Engine Test", "recoil_2026.11.06"),
    ],
  };
  assert.deepEqual(launcherEngines(config), [
    ["Alpha", "2026.09.03"],
    ["Engine Test", "2026.11.06"],
  ]);
});
