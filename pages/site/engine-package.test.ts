import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { brotliDecompressSync } from "node:zlib";
import { tempDir } from "../../tests/browser/src/testing.ts";
import {
  hotBigIntImports,
  type PackageInput,
  packageFiles,
  packageId,
  packageManifest,
  sha256,
  writePackage,
} from "./engine-package.ts";
import { MIN_BYTES } from "./lean-content.ts";
import { deflatedEntry, readZip, writeZip } from "./zip-rewrite.ts";

// A web build in miniature: what scripts/package-engine.sh hands over.
function fakeBuild(): PackageInput {
  const root = tempDir();
  const files: Record<string, string | Buffer> = {
    "build/base/springcontent.sdz": writeZip([deflatedEntry("big.png", Buffer.alloc(MIN_BYTES))]),
    "build/AI/Skirmish/NullAI/AIInfo.lua": "ai",
    "build/AI/Skirmish/NullAI/libSkirmishAI.so": "not for the page",
    "cont/fonts/a.otf": "font",
    "spring-headless.js": "script",
    "spring-headless.wasm": "wasm",
    "springsettings.cfg": "SpringData = /engine:/cont\n",
    "sync_logger.lua": "widget",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return {
    build: join(root, "build"),
    wasm: join(root, "spring-headless.wasm"),
    script: join(root, "spring-headless.js"),
    cont: join(root, "cont"),
    settings: join(root, "springsettings.cfg"),
    widget: join(root, "sync_logger.lua"),
    interfaceVersion: 12,
  };
}

const stored = (path: string, text = path) => ({
  path,
  size: text.length,
  sha256: sha256(Buffer.from(text)),
});

test("the package holds the engine, its data directory, cont and the widget, and only the AI's Lua", () => {
  const paths = packageFiles(fakeBuild()).map((f) => f.path);
  assert.deepEqual(paths, [
    "spring-headless.js",
    "spring-headless.wasm",
    "engine/base/springcontent.sdz",
    "engine/AI/Skirmish/NullAI/AIInfo.lua",
    "engine/springsettings.cfg",
    "cont/fonts/a.otf",
    "widget/sync_logger.lua",
  ]);
});

test("the id names the versions and changes with any file", () => {
  const id = (files: ReturnType<typeof stored>[]) => packageManifest("2026.09.03", 12, files).id;
  assert.match(id([stored("spring-headless.wasm")]), /^2026\.09\.03-i12-[0-9a-f]{12}$/);
  assert.notEqual(
    id([stored("spring-headless.wasm")]),
    id([stored("spring-headless.wasm", "other")]),
  );
});

test("the id changes with any setting of the manifest", () => {
  assert.notEqual(
    packageId("2026.09.03", 12, { blockCache: { blockSize: 1024 } }),
    packageId("2026.09.03", 12, { blockCache: { blockSize: 2048 } }),
  );
});

test("the manifest's mounts point at the stored files, relative to it, stamped by hash", () => {
  const file = stored("engine/base/springcontent.sdz");
  const manifest = packageManifest("2026.09.03", 12, [file, stored("cont/a.otf")]);
  assert.deepEqual(manifest.mounts["/engine"], [
    {
      path: "base/springcontent.sdz",
      url: "engine/base/springcontent.sdz.br",
      size: file.size,
      stamp: file.sha256,
    },
  ]);
  assert.equal(manifest.mounts["/cont"][0]?.url, "cont/a.otf.br");
  assert.equal(manifest.engine, "spring-headless.js.br");
  assert.equal(manifest.wasm, "spring-headless.wasm.br");
  assert.equal(manifest.files["cont/a.otf.br"], sha256(Buffer.from("cont/a.otf")));
});

test("a written package stores every file Brotli-compressed, the manifest beside them", () => {
  const out = tempDir();
  const manifest = writePackage(fakeBuild(), "2026.09.03", out);
  const dir = join(out, manifest.id);
  const unpacked = (path: string) => brotliDecompressSync(readFileSync(join(dir, path))).toString();
  assert.equal(unpacked("spring-headless.wasm.br"), "wasm");
  assert.equal(unpacked("engine/springsettings.cfg.br"), "SpringData = /engine:/cont\n");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")), manifest);
  assert.equal(Object.keys(manifest.files).length, 7);
});

test("the engine's own images are stored as small stand-ins", () => {
  const out = tempDir();
  const manifest = writePackage(fakeBuild(), "2026.09.03", out);
  const stored = readFileSync(join(out, manifest.id, "engine/base/springcontent.sdz.br"));
  const [image] = readZip(brotliDecompressSync(stored));
  assert.equal(image?.name, "big.png");
  assert.ok((image?.size ?? Infinity) < 200);
});

test("the same contents packaged again are the package already written", () => {
  const out = tempDir();
  const first = writePackage(fakeBuild(), "2026.09.03", out);
  assert.deepEqual(writePackage(fakeBuild(), "2026.09.03", out), first);
});

test("a folder of the package's name without its manifest is never written over", () => {
  const out = tempDir();
  const manifest = writePackage(fakeBuild(), "2026.09.03", out);
  rmSync(join(out, manifest.id, "manifest.json"));
  assert.throws(() => writePackage(fakeBuild(), "2026.09.03", out), /EEXIST/);
});

// The miniature build with a 32-bit build beside it.
function fakeBuildWith32(): PackageInput {
  const input = fakeBuild();
  const root = dirname(input.wasm);
  writeFileSync(join(root, "spring-headless32.js"), "script32");
  writeFileSync(join(root, "spring-headless32.wasm"), "wasm32");
  return {
    ...input,
    wasm32: {
      script: join(root, "spring-headless32.js"),
      wasm: join(root, "spring-headless32.wasm"),
    },
  };
}

test("a package can carry the 32-bit build's script and wasm under wasm32/", () => {
  const paths = packageFiles(fakeBuildWith32()).map((f) => f.path);
  assert.deepEqual(paths.slice(0, 4), [
    "spring-headless.js",
    "spring-headless.wasm",
    "wasm32/spring-headless.js",
    "wasm32/spring-headless.wasm",
  ]);
  const out = tempDir();
  const manifest = writePackage(fakeBuildWith32(), "2026.09.03", out);
  assert.deepEqual(manifest.wasm32, {
    engine: "wasm32/spring-headless.js.br",
    wasm: "wasm32/spring-headless.wasm.br",
  });
  const unpacked = readFileSync(join(out, manifest.id, "wasm32/spring-headless.wasm.br"));
  assert.equal(brotliDecompressSync(unpacked).toString(), "wasm32");
});

test("a package without the 32-bit build names none", () => {
  assert.equal("wasm32" in packageManifest("2026.09.03", 12, [stored("cont/a.otf")]), false);
});

// Emscripten's clock import as the engine's script held it before engine/recoil/wasm/ClockNow.cpp.
const BIGINT_CLOCK =
  "function _clock_time_get(clk_id, ignored_precision, ptime) { HEAP64[ptime >>> 3] = BigInt(nsec); }";

test("the engine script's clock import is a hot BigInt import", () => {
  assert.deepEqual(hotBigIntImports(`var a = 1;\n${BIGINT_CLOCK}`), ["clock_time_get"]);
  assert.deepEqual(hotBigIntImports("var _emscripten_get_now = () => performance.now();"), []);
});

test("a package with the 32-bit build is refused when either script imports the BigInt clock", () => {
  for (const script of ["spring-headless.js", "spring-headless32.js"]) {
    const input = fakeBuildWith32();
    writeFileSync(join(dirname(input.wasm), script), BIGINT_CLOCK);
    assert.throws(() => writePackage(input, "2026.09.03", tempDir()), /imports clock_time_get/);
  }
});

test("a wasm64-only package (a kept build's, for local checks) is not refused for it", () => {
  const input = fakeBuild();
  writeFileSync(input.script, BIGINT_CLOCK);
  assert.doesNotThrow(() => writePackage(input, "2026.09.03", tempDir()));
});
