// A test run on the host's Chrome must not bring itself to the front (the project owner's rule):
// its window opens in the background, and nothing in the test code activates a page or a window.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_WINDOW } from "./browser.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FRONTING = /bringToFront|activateTarget|Browser\.setWindowBounds|windowState/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules") return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|mjs)$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

test("the host's window is opened in the background, as a window (a background tab is hidden)", () => {
  assert.equal(BACKGROUND_WINDOW.background, true);
  assert.equal(BACKGROUND_WINDOW.newWindow, true);
});

test("no test code brings a page or a window to the front", () => {
  const found = sources(ROOT).filter((file) => FRONTING.test(readFileSync(file, "utf8")));
  assert.deepEqual(found, []);
});
