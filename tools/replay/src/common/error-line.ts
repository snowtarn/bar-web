// The line of a command's error output that says why it failed: an expected failure's
// `error: ...` (common/command-line.ts) or a thrown error's `Error: ...` (Node prints the stack
// after it and its own version last; a rejected system call's error as `[Error: EMFILE: ...] {`
// followed by its fields), else the last line that is neither a stack frame nor
// Node's version.

const ERROR = /^(error: |\[?[A-Za-z]*Error\b[^:]*: )/;
const NOISE = /^(at |Node\.js v\d)/;

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

/** The error line of `text`; "" if it has none. */
export function errorLine(text: string): string {
  const all = lines(text);
  const errors = all.filter((line) => ERROR.test(line));
  const meaningful = all.filter((line) => !NOISE.test(line));
  return errors.at(-1) ?? meaningful.at(-1) ?? "";
}

/** The last `count` lines of `text` that are not stack frames or Node's version. */
export function tailWithoutStack(text: string, count: number): string {
  return lines(text)
    .filter((line) => !NOISE.test(line))
    .slice(-count)
    .join("\n");
}
