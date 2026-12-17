// A fingerprint of the sources that make part of a published recording: TypeScript entry
// points followed through their relative imports (and the worker files they start), and
// listed files and folders taken whole. Used for the side files (side-file-writers.ts)
// and the recording itself (recording-sources.ts).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { sha256Hex } from "../common/hash.ts";

// Relative module paths in import and export statements, dynamic imports and worker URLs.
const MODULE_PATTERN =
  /\bfrom\s+["'](\.{1,2}\/[^"']+)["']|\bimport\s*\(?\s*["'](\.{1,2}\/[^"']+)["']|new URL\(\s*["'](\.{1,2}\/[^"']+)["']/g;

/** The relative module paths `source` refers to. */
export function relativeModules(source: string): string[] {
  return [...source.matchAll(MODULE_PATTERN)].map((m) => (m[1] ?? m[2] ?? m[3]) as string);
}

const toPosix = (path: string) => path.split(sep).join("/");

/** The repository paths of `entries` and every module they import, transitively, except
 * those under the prefixes in `leaveOut`. */
export function importClosure(repo: string, entries: string[], leaveOut: string[] = []): string[] {
  const seen = new Set<string>();
  const visit = (path: string) => {
    if (seen.has(path) || leaveOut.some((prefix) => path.startsWith(prefix))) return;
    seen.add(path);
    const source = readFileSync(join(repo, path), "utf8");
    for (const module of relativeModules(source))
      visit(toPosix(relative(repo, join(repo, dirname(path), module))));
  };
  for (const entry of entries) visit(entry);
  return [...seen];
}

const isSource = (name: string) => !name.endsWith(".pyc") && name !== "__pycache__";

// The files under `path` (itself, if it is a file), repository-relative.
function filesUnder(repo: string, path: string): string[] {
  const entries = readdirSync(join(repo, path), { withFileTypes: true, recursive: true });
  return entries
    .filter((e) => e.isFile() && isSource(e.name) && !e.parentPath.includes("__pycache__"))
    .map((e) => toPosix(relative(repo, join(e.parentPath, e.name))));
}

function expand(repo: string, path: string): string[] {
  try {
    return filesUnder(repo, path);
  } catch {
    return [path]; // a file
  }
}

const isTest = (path: string) => /\.test\.[cm]?[jt]s$/.test(path) || path.includes("/tests/");

/** The sources: the import closure of `entries` and the files under `others`, sorted, tests left out. */
export function sourcesOf(
  repo: string,
  entries: string[],
  others: string[],
  leaveOut: string[] = [],
): string[] {
  const files = [
    ...importClosure(repo, entries, leaveOut),
    ...others.flatMap((p) => expand(repo, p)),
  ];
  return [...new Set(files)].filter((f) => !isTest(f)).sort();
}

/** A hash of every file's path and bytes. */
export function fingerprintOf(repo: string, files: string[]): string {
  const parts = files.map((f) => `${f}\0${sha256Hex(readFileSync(join(repo, f)))}`);
  return sha256Hex(parts.join("\n"));
}
