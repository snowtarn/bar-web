// `#include "path"` lines in shader files: each stands for the file it names
// (relative to the including file), with that file's own includes. A shader
// reaches each file once: including one twice (directly or through another) is
// an error, as the declarations would be made twice.
import { dirname, posix } from "node:path";

const INCLUDE = /^#include "([^"]+)"[ \t]*$/gm;

/** A shader file: its path relative to the folder, and its text. */
export interface ShaderFile {
  path: string;
  text: string;
}

/** The path an include line of the file at `from` names, relative to the folder. */
function resolved(from: string, name: string): string {
  return posix.join(dirname(from), name);
}

/** The files `file` includes, in order. */
export function includes(file: ShaderFile): string[] {
  return [...file.text.matchAll(INCLUDE)].map((m) => resolved(file.path, m[1] as string));
}

/** `file`'s text with each include line replaced by `replace(path)`. */
export function replaceIncludes(file: ShaderFile, replace: (path: string) => string): string {
  return file.text.replace(INCLUDE, (_, name: string) => replace(resolved(file.path, name)));
}

/**
 * The files in an order where each comes after the files it includes (otherwise
 * as given). Throws on an include of a missing file, or a file a shader reaches twice.
 */
export function includeOrder(files: ShaderFile[]): ShaderFile[] {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const ordered = new Set<ShaderFile>();
  const visit = (file: ShaderFile) => {
    if (ordered.has(file)) return;
    for (const path of includes(file)) {
      const included = byPath.get(path);
      if (!included) throw new Error(`no shader file ${path}, included by ${file.path}`);
      visit(included);
    }
    ordered.add(file);
  };
  for (const file of files) {
    checkReachedOnce(file, byPath);
    visit(file);
  }
  return [...ordered];
}

function checkReachedOnce(file: ShaderFile, byPath: Map<string, ShaderFile>): void {
  const reached = new Set<string>([file.path]);
  const walk = (f: ShaderFile) => {
    for (const path of includes(f)) {
      if (reached.has(path)) throw new Error(`${file.path} reaches ${path} twice`);
      reached.add(path);
      const included = byPath.get(path);
      if (included) walk(included);
    }
  };
  walk(file);
}
