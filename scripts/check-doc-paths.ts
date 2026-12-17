// Checks that every path, make target and replay command the Markdown files name exists.
//
// Usage: node scripts/check-doc-paths.ts [repo]
//
// Reads link targets and code spans (fenced blocks too, commands only in shell blocks). Words
// with placeholders are skipped. Paths git ignores (build outputs) count as present.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export interface Problem {
  file: string;
  line: number;
  name: string;
}

export interface Known {
  root: string;
  topLevel: Set<string>;
  makeTargets: Set<string>;
  replayCommands: Set<string>;
}

const PLACEHOLDER = /[<>*${}…]/;
const ENGINE_PATHS = ["tools/pr-downloader"];
const SHELL_FENCES = new Set(["sh", "bash", "shell", "console"]);
const REPLAY_PREFIXES = [["replay"], ["node", "tools/replay/src/cli.ts"]];

export function linkTargets(line: string): string[] {
  const targets = [...line.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);
  return targets
    .filter((target) => !/^[a-z]+:/.test(target) && !target.startsWith("#"))
    .map((target) => target.split("#")[0]);
}

export function codeSpans(line: string): string[] {
  return [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
}

function cleanWord(word: string): string {
  return word
    .replace(/^[("']+|[)"',.;:]+$/g, "")
    .replace(/:\d+(-\d+)?$/, "")
    .replace(/\?.*$/, "");
}

export function isPathWord(word: string, topLevel: Set<string>): boolean {
  if (!word.includes("/") || PLACEHOLDER.test(word) || /^[a-z]+:/.test(word)) return false;
  if (ENGINE_PATHS.some((path) => word.startsWith(path))) return false;
  return topLevel.has(word.split("/")[0]);
}

function gitIgnores(root: string, path: string): boolean {
  try {
    execFileSync("git", ["-C", root, "check-ignore", "-q", path]);
    return true;
  } catch {
    return false;
  }
}

// A pattern like `dist/` matches a directory only when it exists, so a build output that is not
// built yet is also tried as a directory.
function ignored(root: string, path: string): boolean {
  return gitIgnores(root, path) || gitIgnores(root, `${path.replace(/\/+$/, "")}/`);
}

function pathExists(known: Known, file: string, path: string): boolean {
  const bases = [known.root, dirname(join(known.root, file))];
  return bases.some((base) => existsSync(resolve(base, path))) || ignored(known.root, path);
}

// Paths, plus make targets and replay commands when the span may hold commands.
export function spanProblems(span: string, file: string, known: Known, commands = true): string[] {
  const words = span.split(/\s+/).map(cleanWord).filter(Boolean);
  const missing: string[] = [];
  for (const word of words) {
    if (isPathWord(word, known.topLevel) && !pathExists(known, file, word)) missing.push(word);
  }
  if (!commands) return missing;
  if (words[0] === "make" && words[1] && !PLACEHOLDER.test(words[1])) {
    if (!known.makeTargets.has(words[1])) missing.push(`make ${words[1]}`);
  }
  for (const prefix of REPLAY_PREFIXES) {
    const command = words[prefix.length];
    const matches = prefix.every((word, index) => words[index] === word);
    if (matches && command && !command.startsWith("-") && !PLACEHOLDER.test(command)) {
      if (!known.replayCommands.has(command)) missing.push(`${prefix.join(" ")} ${command}`);
    }
  }
  return missing;
}

export function fileProblems(file: string, text: string, known: Known): Problem[] {
  const problems: Problem[] = [];
  let fence: string | undefined;
  text.split("\n").forEach((line, index) => {
    const fenceLine = line.trimStart().startsWith("```");
    if (fenceLine) fence = fence === undefined ? line.trimStart().slice(3).trim() : undefined;
    if (fenceLine) return;
    const spans = fence === undefined ? codeSpans(line) : [line];
    const commands = fence === undefined || SHELL_FENCES.has(fence);
    const names = [
      ...linkTargets(line).filter((target) => target && !pathExists(known, file, target)),
      ...spans.flatMap((span) => spanProblems(span, file, known, commands)),
    ];
    for (const name of names) problems.push({ file, line: index + 1, name });
  });
  return problems;
}

export function makeTargets(makefile: string): Set<string> {
  return new Set([...makefile.matchAll(/^([a-z][\w-]*):/gm)].map((match) => match[1]));
}

async function replayCommands(root: string): Promise<Set<string>> {
  const { COMMANDS } = await import(join(root, "tools/replay/src/commands.ts"));
  return new Set(["help", ...Object.keys(COMMANDS)]);
}

function markdownFiles(root: string): string[] {
  const out = execFileSync(
    "git",
    ["-C", root, "ls-files", "--cached", "--others", "--exclude-standard"],
    {
      encoding: "utf8",
    },
  );
  return out.split("\n").filter((file) => file.endsWith(".md"));
}

async function main(): Promise<void> {
  const root = resolve(process.argv[2] ?? ".");
  const known: Known = {
    root,
    topLevel: new Set(readdirSync(root).filter((name) => !name.startsWith("."))),
    makeTargets: makeTargets(readFileSync(join(root, "Makefile"), "utf8")),
    replayCommands: await replayCommands(root),
  };
  const problems = markdownFiles(root).flatMap((file) =>
    fileProblems(file, readFileSync(join(root, file), "utf8"), known),
  );
  for (const { file, line, name } of problems) console.log(`${file}:${line}: ${name}`);
  if (problems.length > 0) {
    console.error(`${problems.length} names in the docs do not exist`);
    process.exit(1);
  }
}

if (import.meta.main) await main();
