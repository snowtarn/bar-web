// Writes each backend's shader module (its shader files as TypeScript strings),
// or with --check says which are not current (and fails). Paths are from the
// repository's root.
//
// Usage: node src/generate.ts [--check]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { emitModule, SHADER_EXTENSIONS } from "./module.ts";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const GENERATOR = "npm --prefix renderer/ts/shader-gen run generate";

/** Each backend's shader folder and the module made from it (in that folder). */
const FOLDERS = [
  { folder: "renderer/ts/webgpu/src/shaders", module: "wgsl.generated.ts" },
  { folder: "renderer/ts/webgl2/src/shaders", module: "glsl.generated.ts" },
];

export interface Output {
  path: string;
  content: string;
}

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** The shader files under `folder`, relative to it, sorted. */
function shaderFiles(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
    .filter((path) => SHADER_EXTENSIONS.includes(extname(path)))
    .sort();
}

/** Every generated module's path and content. */
export function outputs(): Output[] {
  return FOLDERS.map(({ folder, module }) => {
    const files = shaderFiles(folder).map((path) => ({ path, text: read(join(folder, path)) }));
    return { path: join(folder, module), content: emitModule(files, GENERATOR) };
  });
}

function current(output: Output): boolean {
  try {
    return read(output.path) === output.content;
  } catch {
    return false;
  }
}

function main(args: string[]): number {
  const made = outputs();
  if (args.includes("--check")) {
    const stale = made.filter((o) => !current(o)).map((o) => o.path);
    for (const path of stale) console.error(`not current: ${path}`);
    if (stale.length) console.error(`run: ${GENERATOR}`);
    return stale.length ? 1 : 0;
  }
  for (const o of made.filter((o) => !current(o))) writeFileSync(join(ROOT, o.path), o.content);
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
