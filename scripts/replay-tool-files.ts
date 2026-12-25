#!/usr/bin/env node
// List the replay tool's bundle files (pack-replay-tool.sh), sorted and repo-relative: the
// entry modules, everything they import or start as a worker by relative path, and run-time
// files. The scene package's dist/ must be built. A missing relative import is an error.
//
// Usage: node scripts/replay-tool-files.ts [repository]   (default: this one)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const MODULE = /\.(ts|mjs|js)$/;
const TEST = /\.test\.(ts|mjs)$/;

const ENTRY_FOLDERS = ["tools/replay/src", "pages/player/data"];

/** Imported by bar-main's operations tool besides ENTRY_FOLDERS. */
const ENTRY_FILES = ["pages/player/replay/background-plan.mjs", "pages/player/replay/prefetch.mjs"];

/** Read at run time or by the image beside the modules, not imported. */
const RUN_TIME_FILES = [
  "LICENSE",
  "tools/replay/package.json",
  "tools/replay/package-lock.json",
  "tools/replay/assets",
  "scripts/install-texture-tools.sh",
  "scripts/lib.sh",
  "scripts/engine-lib.sh",
  "scripts/wasm-headless.sh",
  "engine/wasm/node/splat-check.mjs",
  "engine/widgets/sync_logger.lua",
  "interface/src/definition/version.ts",
];

const SPECIFIERS = [
  /\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  /^\s*import\s*["']([^"']+)["']/gm,
  /new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url/g,
];

/** The relative specifiers a module's source names. */
export function relativeImports(source: string): string[] {
  const found = SPECIFIERS.flatMap((pattern) => [...source.matchAll(pattern)].map((m) => m[1]));
  return [...new Set(found.filter((s): s is string => /^\.\.?\//.test(s ?? "")))];
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile());
}

function isEntry(path: string): boolean {
  return MODULE.test(path) && !TEST.test(path) && !path.endsWith(".d.ts");
}

/** Every module reachable from `entries` by relative imports, as absolute paths. */
export function importClosure(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const pending = [...entries];
  while (pending.length > 0) {
    const file = pending.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of relativeImports(readFileSync(file, "utf8"))) {
      const target = resolve(dirname(file), specifier);
      if (!existsSync(target)) throw new Error(`${file} imports ${specifier}, which is missing`);
      pending.push(target);
    }
  }
  return seen;
}

export function replayToolFiles(repo: string): string[] {
  const entries = [
    ...ENTRY_FOLDERS.flatMap((folder) => filesUnder(join(repo, folder))).filter(isEntry),
    ...ENTRY_FILES.map((name) => join(repo, name)),
  ];
  const runTime = RUN_TIME_FILES.map((name) => join(repo, name)).flatMap((path) =>
    statSync(path).isDirectory() ? filesUnder(path) : [path],
  );
  const all = new Set([...importClosure(entries), ...runTime]);
  return [...all].map((path) => relative(repo, path)).sort();
}

if (import.meta.main) {
  const repo = resolve(process.argv[2] ?? join(import.meta.dirname, ".."));
  process.stdout.write(`${replayToolFiles(repo).join("\n")}\n`);
}
