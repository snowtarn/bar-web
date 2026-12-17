import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tempDir } from "../../tests/browser/src/testing.ts";
import { packageManifest, sha256 } from "./engine-package.ts";
import {
  engineFolder,
  type FetchedEngine,
  fetchEngine,
  siteEngineManifest,
  WASM32_SCRIPT,
  writeEngineManifest,
  writeEngineScripts,
} from "./engine-site.ts";

const SCRIPT = Buffer.from("export default function createSpringHeadless() {}");
const file = (path: string, bytes: Buffer) => ({ path, size: bytes.length, sha256: sha256(bytes) });
const STORED = packageManifest("2026.09.03", 12, [
  file("spring-headless.js", SCRIPT),
  file("cont/fonts/a b.otf", Buffer.from("font")),
]);
const BUILD = `https://data.example/engine/${STORED.id}/`;

// Writes the engine's scripts and its site manifest, as a configured site has them.
function writeEngine(out: string, build: string, engine: FetchedEngine, policy?: string) {
  const manifest = writeEngineScripts(out, engine, policy);
  return writeEngineManifest(out, manifest, engine.manifest, build);
}

// A fetch serving the stored manifest and script under BUILD (decoded, as a fetch gives them).
function storage(script = SCRIPT, build = BUILD) {
  const asked: { url: string; encoding: string | null }[] = [];
  const fetchFn = async (url: string | URL | Request, init?: RequestInit) => {
    const at = String(url);
    asked.push({ url: at, encoding: new Headers(init?.headers).get("accept-encoding") });
    if (at === `${build}manifest.json`) return new Response(JSON.stringify(STORED));
    if (at === `${build}spring-headless.js.br`) return new Response(script);
    return new Response("", { status: 404 });
  };
  return { fetchFn: fetchFn as typeof fetch, asked };
}

test("the site's manifest names the script beside it and everything else at the data host", () => {
  const site = siteEngineManifest(STORED, `${BUILD}manifest.json`);
  assert.equal(site.engine, "spring-headless.js");
  assert.equal(site.wasm, `${BUILD}spring-headless.wasm.br`);
  assert.equal(site.widget, `${BUILD}widget/sync_logger.lua.br`);
  assert.equal(site.mounts["/cont"]?.[0]?.url, `${BUILD}cont/fonts/a%20b.otf.br`);
  assert.equal("files" in site, false);
});

test("the engine's address must be https and a folder, by site.json's rule", async () => {
  const { fetchFn } = storage();
  await assert.rejects(fetchEngine("http://data.example/engine/x/", fetchFn), /not https/);
  await assert.rejects(fetchEngine("https://data.example/engine/x", fetchFn), /not a folder/);
});

test("the script is fetched with Brotli accepted, and must be the one the manifest names", async () => {
  const { fetchFn, asked } = storage();
  const engine = await fetchEngine(BUILD, fetchFn);
  assert.deepEqual(Buffer.from(engine.script), SCRIPT);
  assert.ok(asked.every((a) => a.encoding === "br"));
  await assert.rejects(fetchEngine(BUILD, storage(Buffer.from("other")).fetchFn), /not the one/);
});

test("the site gets the script and its manifest under engine/<id>/, and site.json's entry", async () => {
  const out = tempDir();
  const engine = await fetchEngine(BUILD, storage().fetchFn);
  const entry = writeEngine(out, BUILD, engine);
  assert.deepEqual(entry, { build: BUILD, manifest: `/engine/${STORED.id}/manifest.json` });
  const dir = join(out, "engine", STORED.id);
  assert.deepEqual(readFileSync(join(dir, "spring-headless.js")), SCRIPT);
  assert.equal(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).id, STORED.id);
});

test("with its script's policy the folder is named by the policy too: a new policy, a new address", async () => {
  const out = tempDir();
  const engine = await fetchEngine(BUILD, storage().fetchFn);
  const entry = writeEngine(out, BUILD, engine, "script-src 'self'");
  const folder = engineFolder(STORED.id, "script-src 'self'");
  assert.match(folder, new RegExp(`^${STORED.id}-[A-Z2-7]{8}$`));
  assert.notEqual(folder, engineFolder(STORED.id, "script-src 'self' 'wasm-unsafe-eval'"));
  assert.deepEqual(entry, { build: BUILD, manifest: `/engine/${folder}/manifest.json` });
  assert.deepEqual(readFileSync(join(out, "engine", folder, "spring-headless.js")), SCRIPT);
});

test("the engine is pinned: its folder is named by the package, so a page never mixes two", async () => {
  const other = "https://data.example/engine/2026.09.03-i12-0123456789ab/";
  await assert.rejects(fetchEngine(other, storage(SCRIPT, other).fetchFn), /not package/);
  const site = siteEngineManifest(STORED, `${BUILD}manifest.json`);
  const addresses = [
    site.wasm,
    site.widget,
    ...Object.values(site.mounts)
      .flat()
      .map((f) => f.url),
  ];
  for (const address of addresses) assert.ok(address.startsWith(BUILD), address);
});

const SCRIPT32 = Buffer.from("export default function createSpringHeadless() { /* 32 */ }");
const STORED32 = packageManifest("2026.09.03", 12, [
  file("spring-headless.js", SCRIPT),
  file("wasm32/spring-headless.js", SCRIPT32),
  file("wasm32/spring-headless.wasm", Buffer.from("wasm32")),
]);
const BUILD32 = `https://data.example/engine/${STORED32.id}/`;

// A fetch serving a package with its 32-bit build (`script32`: what its script answers).
function storage32(script32 = SCRIPT32) {
  const answers: Record<string, BodyInit> = {
    [`${BUILD32}manifest.json`]: JSON.stringify(STORED32),
    [`${BUILD32}spring-headless.js.br`]: SCRIPT,
    [`${BUILD32}wasm32/spring-headless.js.br`]: script32,
  };
  const fetchFn = async (url: string | URL | Request) => {
    const answer = answers[String(url)];
    return answer === undefined ? new Response("", { status: 404 }) : new Response(answer);
  };
  return fetchFn as typeof fetch;
}

test("the 32-bit build's script is on the site beside the engine's, its wasm at the data host", async () => {
  const site = siteEngineManifest(STORED32, `${BUILD32}manifest.json`);
  assert.deepEqual(site.wasm32, {
    engine: WASM32_SCRIPT,
    wasm: `${BUILD32}wasm32/spring-headless.wasm.br`,
  });
  const out = tempDir();
  writeEngine(out, BUILD32, await fetchEngine(BUILD32, storage32()));
  const dir = join(out, "engine", STORED32.id);
  assert.deepEqual(readFileSync(join(dir, "wasm32/spring-headless.js")), SCRIPT32);
});

test("the 32-bit build's script must be the one the manifest names", async () => {
  await assert.rejects(fetchEngine(BUILD32, storage32(Buffer.from("other"))), /not the one/);
});
