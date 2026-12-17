// The TypeScript module of a folder's shaders: per shader file a string constant
// named after the file (`include/frame.wgsl` is FRAME_WGSL), its include lines
// replaced by the included files' constants, so a shared file's text is in the
// module once.
import { basename } from "node:path";
import { compactShader } from "./compact.ts";
import { includeOrder, replaceIncludes, type ShaderFile } from "./includes.ts";

export const SHADER_EXTENSIONS = [".wgsl", ".glsl", ".vert", ".frag"];

/** `fog-shade.wgsl` -> `FOG_SHADE_WGSL`. */
export function exportName(path: string): string {
  return basename(path).replace(/[-.]/g, "_").toUpperCase();
}

/** Text as a template literal's content. */
function templateText(text: string): string {
  return text.replace(/[\\`]|\$\{/g, (s) => `\\${s}`);
}

/** A file's constant: its compacted text, each include line the included file's constant. */
function constant(file: ShaderFile): string[] {
  const escaped = { path: file.path, text: templateText(compactShader(file.text)) };
  const text = replaceIncludes(escaped, (path) => `\${${exportName(path)}}`);
  return ["", `/** ${file.path} */`, `export const ${exportName(file.path)} = \`${text}\`;`];
}

/** The module's source; `generator` says how to make it again. */
export function emitModule(files: ShaderFile[], generator: string): string {
  const names = files.map((f) => exportName(f.path));
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice) throw new Error(`two shader files are named ${twice}`);
  const header = [
    "// Generated from the shader files in this folder; do not edit.",
    `// After changing a shader file: ${generator}`,
  ];
  return `${[...header, ...includeOrder(files).flatMap(constant)].join("\n")}\n`;
}
