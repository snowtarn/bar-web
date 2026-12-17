import assert from "node:assert/strict";
import { test } from "node:test";
import { manifestDemoUrl } from "./replay-file.mjs";

const manifest = {
  demoFile: "/demo/a game.sdfz",
  mounts: {
    "/engine": [{ path: "a game.sdfz", url: "/wrong" }],
    "/demo": [{ path: "a game.sdfz", url: "/content/demos/a game.sdfz#1" }],
  },
};

const RULE = { here: "http://h/viewer/", origins: ["http://h"] };

test("a local replay's file is the manifest's /demo mount entry, escaped as the worker does", () => {
  assert.equal(
    manifestDemoUrl(manifest, "http://h/site/manifest.json", RULE),
    "http://h/content/demos/a%20game.sdfz%231",
  );
});

test("a manifest without a demo file (a link) has none", () => {
  assert.equal(manifestDemoUrl({ mounts: {} }, "http://h/manifest.json", RULE), null);
  assert.equal(manifestDemoUrl({ ...manifest, mounts: {} }, "http://h/manifest.json", RULE), null);
});

test("a demo file on another origin is refused", () => {
  const elsewhere = {
    ...manifest,
    mounts: { "/demo": [{ path: "a game.sdfz", url: "https://evil.example/d" }] },
  };
  assert.throws(() => manifestDemoUrl(elsewhere, "http://h/manifest.json", RULE), /refused/);
});
