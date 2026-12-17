// Writes every file made from the definition, or with --check says which are
// not current (and fails). Paths are from the repository's root.
//
// Usage: node src/generate.ts [--check]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { definition } from "./definition/index.ts";
import { emitCpp } from "./emit-cpp.ts";
import { emitDoc } from "./emit-doc.ts";
import { emitRecorder } from "./emit-recorder.ts";
import { emitRegions } from "./emit-regions.ts";
import { emitTs } from "./emit-ts.ts";
import type { Definition } from "./schema.ts";
import { problems } from "./validate.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

export interface Output {
  path: string;
  content: string;
}

const read = (path: string) => readFileSync(`${ROOT}${path}`, "utf8");

/** Every generated file's path and content. The document is made from its current text. */
export function outputs(d: Definition, readFile: (path: string) => string = read): Output[] {
  const found = problems(d);
  if (found.length) throw new Error(`the definition is wrong:\n${found.join("\n")}`);
  return [
    { path: "engine/render-interface/generated/RenderInterfaceLayout.h", content: emitCpp(d) },
    { path: "engine/render-interface/generated/RenderInterfaceRegions.h", content: emitRegions(d) },
    { path: "engine/recorder/generated/RecorderRegions.h", content: emitRecorder(d) },
    { path: "renderer/ts/scene/src/reader/render-interface.generated.ts", content: emitTs(d) },
    { path: "docs/snapshot.md", content: emitDoc(d, readFile("docs/snapshot.md")) },
  ];
}

function current(output: Output): boolean {
  try {
    return read(output.path) === output.content;
  } catch {
    return false;
  }
}

function main(args: string[]): number {
  const made = outputs(definition);
  if (args.includes("--check")) {
    const stale = made.filter((o) => !current(o)).map((o) => o.path);
    for (const path of stale) console.error(`not current: ${path}`);
    if (stale.length) console.error("run: npm --prefix interface run generate");
    return stale.length ? 1 : 0;
  }
  for (const o of made) {
    mkdirSync(dirname(`${ROOT}${o.path}`), { recursive: true });
    writeFileSync(`${ROOT}${o.path}`, o.content);
  }
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
