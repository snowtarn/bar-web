import assert from "node:assert/strict";
import { test } from "node:test";
import {
  crossing,
  crossings,
  namedFiles,
  type Packages,
  toolCrossing,
  undeclared,
} from "./package-boundaries.ts";

const PACKAGES: Packages = {
  shared: { uses: [] },
  ui: { uses: ["shared"], internal: ["fake.mjs"] },
  landing: { uses: ["ui", "shared"], reaches: ["tools/index/"] },
  player: { uses: ["ui", "shared"], reaches: ["renderer/"], tools: ["data/", "replay/sync.mjs"] },
};

const why = (from: string, to: string) => crossing(PACKAGES, `pages/${from}`, to);

test("a module imports its own package and the packages it uses", () => {
  assert.equal(why("player/watch/w.mjs", "pages/player/viewer/v.mjs"), null);
  assert.equal(why("landing/l.mjs", "pages/ui/dom.mjs"), null);
  assert.equal(why("ui/dom.mjs", "pages/shared/s.mjs"), null);
});

test("the landing page and the player never import each other", () => {
  assert.equal(why("landing/l.mjs", "pages/player/watch/w.mjs"), "landing does not use player");
  assert.equal(why("player/watch/w.mjs", "pages/landing/l.mjs"), "player does not use landing");
});

test("a shared package never imports the pages that use it", () => {
  assert.equal(why("ui/dom.mjs", "pages/landing/l.mjs"), "ui does not use landing");
  assert.equal(why("shared/s.mjs", "pages/ui/dom.mjs"), "shared does not use ui");
});

test("another package's tests and internal files are not imported", () => {
  assert.equal(why("landing/l.mjs", "pages/ui/dom.test.mjs"), "dom.test.mjs is internal to ui");
  assert.equal(why("landing/l.mjs", "pages/ui/fake.mjs"), "fake.mjs is internal to ui");
  assert.equal(why("ui/dom.test.mjs", "pages/ui/fake.mjs"), null);
});

test("outside pages/, a package reaches only the paths it names", () => {
  assert.equal(why("player/watch/w.mjs", "renderer/ts/scene/dist/index.js"), null);
  assert.equal(why("landing/l.test.mjs", "tools/index/list.ts"), null);
  assert.equal(
    why("landing/l.mjs", "renderer/ts/scene/dist/index.js"),
    "landing reaches outside pages/ only tools/index/",
  );
  assert.equal(why("ui/dom.mjs", "renderer/x.js"), "ui reaches outside pages/ only nothing");
});

test("a tool imports from a package only what the package offers tools", () => {
  assert.equal(toolCrossing(PACKAGES, "pages/player/data/rapid.mjs"), null);
  assert.equal(toolCrossing(PACKAGES, "pages/player/replay/sync.mjs"), null);
  assert.equal(toolCrossing(PACKAGES, "renderer/x.ts"), null);
  assert.equal(
    toolCrossing(PACKAGES, "pages/player/watch/w.mjs"),
    "player offers tools only data/, replay/sync.mjs",
  );
  assert.equal(
    toolCrossing(PACKAGES, "pages/player/data/rapid.test.mjs"),
    "player offers tools only data/, replay/sync.mjs",
  );
  assert.equal(toolCrossing(PACKAGES, "pages/ui/dom.mjs"), "ui offers tools only nothing");
});

test("imports, workers started beside a module and a page's links are named", () => {
  const code =
    'import { a } from "./a.mjs";\nimport "node:fs";\nnew URL("./w.mjs", import.meta.url);';
  assert.deepEqual(namedFiles("pages/x/m.mjs", code), ["./a.mjs", "./w.mjs"]);
  const html = '<link href="../ui/ui.css?v=1"><a href="https://x.example/">';
  assert.deepEqual(namedFiles("pages/x/index.html", html), ["../ui/ui.css"]);
});

test("every crossing import is told; a file that is not there is no import", () => {
  const files: Record<string, string> = {
    "pages/landing/l.mjs": 'import "../player/watch/w.mjs";\nimport "../player/gone.mjs";',
    "pages/player/watch/w.mjs": 'import "../../ui/dom.mjs";',
    "pages/ui/dom.mjs": "",
    "tools/t/t.ts": 'import "../../pages/ui/u.mjs";\nimport "../../pages/player/data/d.mjs";',
    "pages/player/data/d.mjs": "",
    "pages/ui/u.mjs": "",
  };
  const found = crossings(
    PACKAGES,
    Object.keys(files),
    (path) => files[path] ?? "",
    (path) => path in files,
  );
  assert.deepEqual(found, [
    "pages/landing/l.mjs -> pages/player/watch/w.mjs: landing does not use player",
    "tools/t/t.ts -> pages/ui/u.mjs: ui offers tools only nothing",
  ]);
});

test("a folder under pages/ with modules must be a package", () => {
  const files = ["pages/ui/dom.mjs", "pages/extra/e.mjs", "pages/package.json", "pages/extra/r.md"];
  assert.deepEqual(undeclared(PACKAGES, files), ["extra"]);
});
