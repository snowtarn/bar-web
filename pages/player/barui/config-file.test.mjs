import assert from "node:assert/strict";
import { test } from "node:test";
import { changedConfig, parseConfig } from "./config-file.mjs";

test("a config file is read as key and text", () => {
  assert.deepEqual(parseConfig("A = 1\nsnd_volmaster = 60\n\nPath = /a=b\n"), {
    A: "1",
    snd_volmaster: "60",
    Path: "/a=b",
  });
  assert.deepEqual(parseConfig(""), {});
});

test("a change is a new key or a new text", () => {
  assert.deepEqual(changedConfig({ A: "1", B: "2" }, { A: "1", B: "3", C: "4" }), {
    B: "3",
    C: "4",
  });
});
