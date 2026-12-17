// A shader file's text as the bundles carry it: without line comments, indentation,
// trailing spaces and blank lines (about a third of the text). Lines stay lines: GLSL's
// preprocessor (#version, #define) and the include lines need them. Block comments are
// not used in the shader files and are left alone.

const LINE_COMMENT = /\/\/.*$/;

/** One line without its comment and surrounding spaces. */
const compactLine = (line: string): string => line.replace(LINE_COMMENT, "").trim();

/** `text` compacted, ending with a newline. */
export function compactShader(text: string): string {
  const lines = text
    .split("\n")
    .map(compactLine)
    .filter((line) => line !== "");
  return `${lines.join("\n")}\n`;
}
