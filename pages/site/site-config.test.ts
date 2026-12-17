import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SITE_CONFIG_VERSION } from "../shared/site-config.mjs";
import { defaultSiteConfig, LANDING_PAGE, wantsDefaultConfig } from "./site-config.ts";

const folder = () => mkdtempSync(join(tmpdir(), "site-config-"));

function withLanding(root: string): string {
  mkdirSync(join(root, LANDING_PAGE), { recursive: true });
  writeFileSync(join(root, LANDING_PAGE, "index.html"), "");
  return root;
}

test("a folder with the landing page names it as home", () => {
  assert.deepEqual(defaultSiteConfig(withLanding(folder())), {
    version: SITE_CONFIG_VERSION,
    home: LANDING_PAGE,
  });
});

test("a folder without the landing page names no home", () => {
  assert.deepEqual(defaultSiteConfig(folder()), { version: SITE_CONFIG_VERSION });
});

test("the default is answered only for a GET of a missing configuration", () => {
  const root = folder();
  assert.equal(wantsDefaultConfig(root, "GET", "/site.json"), true);
  assert.equal(wantsDefaultConfig(root, "POST", "/site.json"), false);
  assert.equal(wantsDefaultConfig(root, "GET", "/other.json"), false);
  writeFileSync(join(root, "site.json"), "{}");
  assert.equal(wantsDefaultConfig(root, "GET", "/site.json"), false);
});
