// Validates the shaders the backends compile: WGSL with naga, GLSL ES with glslang, both
// pinned by scripts/install-shader-tools.sh. A shader the tools refuse is one a browser
// refuses too (a name declared twice, a type that does not fit, a missing return), which
// otherwise shows only as a broken pipeline on a page.
//
// Usage: node src/validate.ts   (after the renderer packages are built: it reads their modules)
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

export type Language = "wgsl" | "vert" | "frag";

export interface Program {
  name: string;
  language: Language;
  source: string;
}

export interface Tools {
  naga: string;
  glslang: string;
}

type Exports = Record<string, unknown>;

const load = (path: string): Promise<Exports> => import(new URL(path, import.meta.url).href);

/** The installed tools (NAGA and GLSLANG name others); fails with the way to install them. */
export function findTools(env: NodeJS.ProcessEnv = process.env): Tools {
  const installed = execFileSync(join(ROOT, "scripts/install-shader-tools.sh"), ["--dir"], {
    encoding: "utf8",
  }).trim();
  const tools = {
    naga: env.NAGA ?? join(installed, "bin/naga"),
    glslang: env.GLSLANG ?? join(installed, "bin/glslangValidator"),
  };
  for (const tool of Object.values(tools)) {
    if (!existsSync(tool))
      throw new Error(`${tool} is missing: run scripts/install-shader-tools.sh`);
  }
  return tools;
}

/** The error text of the tool's refusal of the program, or nothing when it is valid. */
export function validate(program: Program, tools: Tools): string | undefined {
  const dir = mkdtempSync(join(tmpdir(), "shader-"));
  try {
    const file = join(dir, `${program.name}.${program.language}`);
    writeFileSync(file, program.source);
    const [tool, args] =
      program.language === "wgsl"
        ? [tools.naga, [file]]
        : [tools.glslang, ["-S", program.language, file]];
    const run = spawnSync(tool, args, { encoding: "utf8" });
    return run.status === 0 ? undefined : `${run.stdout}${run.stderr}`.trim();
  } finally {
    rmSync(dir, { recursive: true });
  }
}

/** Each failing program's name with the tool's error. */
export function failures(programs: Program[], tools: Tools): string[] {
  return programs.flatMap((program) => {
    const error = validate(program, tools);
    return error === undefined ? [] : [`${program.name}.${program.language}:\n${error}`];
  });
}

const strings = (exports: Exports, pattern: RegExp): [string, string][] =>
  Object.entries(exports).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string" && pattern.test(entry[0]),
  );

/** The WGSL shader modules the WebGPU renderer creates, as it composes them. */
export async function wgslPrograms(): Promise<Program[]> {
  const exports = await load("../../webgpu/src/shaders/wgsl.ts");
  return strings(exports, /_SHADER$/).map(([name, source]) => ({ name, language: "wgsl", source }));
}

/** The GLSL stages the WebGL2 renderer compiles, with each define variant it builds. */
export async function glslPrograms(): Promise<Program[]> {
  const exports = await load("../../webgl2/src/shaders/glsl.ts");
  const stages = (name: string, [vert, frag]: string[]): Program[] => [
    { name: `${name}_VERTEX`, language: "vert", source: vert },
    { name: `${name}_FRAGMENT`, language: "frag", source: frag },
  ];
  const model = exports.modelSources as (kind: string) => string[];
  const shape = exports.shapeSources as (features: boolean) => string[];
  const variants = [
    ...["units", "features", "ghosts"].flatMap((kind) => stages(`MODEL_${kind}`, model(kind))),
    ...[false, true].flatMap((features) => stages(`SHAPE_${features}`, shape(features))),
  ];
  const single = strings(exports, /_(VERTEX|FRAGMENT)$/).map(([name, source]) => ({
    name,
    language: name.endsWith("VERTEX") ? ("vert" as const) : ("frag" as const),
    source,
  }));
  return [...single, ...variants];
}

async function main(): Promise<number> {
  const programs = [...(await wgslPrograms()), ...(await glslPrograms())];
  const failed = failures(programs, findTools());
  for (const message of failed) console.error(message);
  console.log(`${programs.length - failed.length} of ${programs.length} shaders valid`);
  return failed.length ? 1 : 0;
}

if (import.meta.main) process.exitCode = await main();
