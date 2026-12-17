// The page folders a page needs, followed through its links and relative imports. The site
// export copies these folders, so a folder a page starts to import cannot be left out.
// Usage: node site/page-imports.ts <pages dir> <page.html>...   prints one folder per line
import { readFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";

const IMPORT =
  /(?:\bimport|\bexport)\s*(?:[^"'`;]*?\sfrom\s*)?["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g;
const LINK = /\b(?:href|src)="([^"]+)"/g;

const isRelative = (s: string) => s.startsWith("./") || s.startsWith("../");
// A link in HTML is relative without "./" too ("hud.css"); not one with a scheme, a root or a fragment.
const isRelativeLink = (s: string) => !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(s);

export function specifiers(source: string): string[] {
  return [...source.matchAll(IMPORT)].map((m) => (m[1] ?? m[2]) as string);
}

export function links(html: string): string[] {
  return [...html.matchAll(LINK)].map((m) => m[1] as string);
}

export function pageFiles(
  page: string,
  read = (f: string) => readFileSync(f, "utf8"),
): Set<string> {
  const html = read(page);
  const out = new Set<string>([page]);
  const named = [...links(html).filter(isRelativeLink), ...specifiers(html).filter(isRelative)];
  const pending = named.map((s) => resolve(dirname(page), s.split("?")[0] as string));
  while (pending.length > 0) {
    const file = pending.pop() as string;
    if (out.has(file)) continue;
    out.add(file);
    if (!file.endsWith(".mjs") && !file.endsWith(".js")) continue;
    for (const s of specifiers(read(file)).filter(isRelative))
      pending.push(resolve(dirname(file), s));
  }
  return out;
}

export function foldersUnder(pagesDir: string, files: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const f of files) {
    const path = relative(pagesDir, f);
    if (!path.startsWith("..") && path.includes(sep)) out.add(dirname(path).split(sep).join("/"));
  }
  return [...out].sort();
}

if (import.meta.main) {
  const [pagesDir, ...pages] = process.argv.slice(2);
  if (!pagesDir || pages.length === 0)
    throw new Error("usage: page-imports.ts <pages dir> <page.html>...");
  const files = pages.flatMap((p) => [...pageFiles(resolve(p))]);
  for (const folder of foldersUnder(resolve(pagesDir), files)) console.log(folder);
}
