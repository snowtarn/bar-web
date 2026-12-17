// Checks the boundaries between the pages' packages (packages.json, docs/site.md "Packages").
// Usage: node site/package-boundaries.ts   prints each import that crosses a boundary; exits 1 if any
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dirname, normalize } from "node:path/posix";
import { links, specifiers } from "./page-imports.ts";

export interface Package {
  uses: string[];
  reaches?: string[];
  internal?: string[];
  tools?: string[];
}

export type Packages = Record<string, Package>;

const MODULE = /\.(mjs|js|ts|mts|html)$/;
const TEST = /\.test\.[a-z]+$/;
// A worker or another file named beside the module: new URL("./x.mjs", import.meta.url).
const BESIDE = /new URL\(\s*["'](\.{1,2}\/[^"']+)["']\s*,\s*import\.meta\.url\s*\)/g;
const isRelative = (s: string) => s.startsWith("./") || s.startsWith("../");
const isChecked = (f: string) => f.startsWith("pages/") || f.startsWith("tools/");
const isRelativeLink = (s: string) => !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(s);

export function namedFiles(path: string, text: string): string[] {
  const named = [
    ...specifiers(text).filter(isRelative),
    ...[...text.matchAll(BESIDE)].map((m) => m[1] as string),
    ...(path.endsWith(".html") ? links(text).filter(isRelativeLink) : []),
  ];
  return named.map((s) => s.split(/[?#]/)[0] as string);
}

function packageOf(path: string): { name: string; inside: string } | null {
  const [root, name, ...rest] = path.split("/");
  return root === "pages" && name && rest.length > 0 ? { name, inside: rest.join("/") } : null;
}

// Why `from` may not import `to`, or null when it may.
export function crossing(packages: Packages, from: string, to: string): string | null {
  const source = packageOf(from);
  const own = source && packages[source.name];
  if (!source || !own) return null; // no package's (an undeclared one is told by undeclared())
  const target = packageOf(to);
  if (!target) {
    if (to.startsWith("pages/")) return null; // pages/' own files (package.json and the like)
    const reaches = own.reaches ?? [];
    if (reaches.some((prefix) => to.startsWith(prefix))) return null;
    return `${source.name} reaches outside pages/ only ${reaches.join(", ") || "nothing"}`;
  }
  if (target.name === source.name) return null;
  if (!own.uses.includes(target.name)) return `${source.name} does not use ${target.name}`;
  const internal = packages[target.name]?.internal ?? [];
  if (TEST.test(target.inside) || internal.includes(target.inside))
    return `${target.inside} is internal to ${target.name}`;
  return null;
}

export function toolCrossing(packages: Packages, to: string): string | null {
  const target = packageOf(to);
  if (!target) return null;
  const offered = packages[target.name]?.tools ?? [];
  if (!TEST.test(target.inside) && offered.some((prefix) => target.inside.startsWith(prefix)))
    return null;
  return `${target.name} offers tools only ${offered.join(", ") || "nothing"}`;
}

// Each import that crosses a boundary, as "from -> to: why".
export function crossings(
  packages: Packages,
  files: string[],
  read: (path: string) => string,
  exists: (path: string) => boolean,
): string[] {
  const out: string[] = [];
  for (const from of files.filter((f) => isChecked(f) && MODULE.test(f))) {
    for (const name of namedFiles(from, read(from))) {
      const to = normalize(`${dirname(from)}/${name}`);
      if (!exists(to)) continue; // a module's text in a test, or a build's output not made yet
      const why = from.startsWith("tools/")
        ? toolCrossing(packages, to)
        : crossing(packages, from, to);
      if (why) out.push(`${from} -> ${to}: ${why}`);
    }
  }
  return out;
}

export function undeclared(packages: Packages, files: string[]): string[] {
  const folders = new Set(files.filter((f) => MODULE.test(f)).map((f) => packageOf(f)?.name));
  return [...folders].filter((name): name is string => !!name && !(name in packages)).sort();
}

function checkedFiles(repo: string): string[] {
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: repo,
    encoding: "utf8",
  });
  return listed.split("\n").filter((f) => isChecked(f) && existsSync(join(repo, f)));
}

if (import.meta.main) {
  const repo = join(import.meta.dirname, "../..");
  const files = checkedFiles(repo);
  const packages: Packages = JSON.parse(readFileSync(join(repo, "pages/packages.json"), "utf8"));
  const problems = [
    ...undeclared(packages, files).map((name) => `pages/${name}/ is no package in packages.json`),
    ...crossings(
      packages,
      files,
      (path) => readFileSync(join(repo, path), "utf8"),
      (path) => existsSync(join(repo, path)),
    ),
  ];
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`the pages' ${Object.keys(packages).length} packages keep their boundaries`);
}
