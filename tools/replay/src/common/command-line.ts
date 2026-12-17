// A command-line tool of commands, each in its own module, loaded only when it runs:
// `<tool> <command> [options]`, and `help` lists the commands. An expected failure prints its
// message and exits with its code (common/exit-error.ts); anything else prints its stack; a
// missing scene build (common/scene-build.ts) says how to make it.
import { ExitError } from "./exit-error.ts";
import { missingSceneBuild, SCENE_UNBUILT } from "./scene-build.ts";

export interface CommandModule {
  run(args: string[]): Promise<void>;
}

export interface Command {
  summary: string;
  load: () => Promise<CommandModule>;
}

export type Commands = Record<string, Command>;

/** The usage line and one line per command with its summary. */
export function helpText(tool: string, commands: Commands): string {
  const width = Math.max(...Object.keys(commands).map((name) => name.length));
  const lines = Object.entries(commands).map(
    ([name, c]) => `  ${name.padEnd(width)}  ${c.summary}`,
  );
  return [`usage: ${tool} <command> [options]`, "", ...lines].join("\n");
}

async function dispatch(tool: string, commands: Commands, argv: string[]): Promise<void> {
  const [name, ...args] = argv;
  if (!name || name === "help" || name === "--help") {
    console.log(helpText(tool, commands));
    return;
  }
  const command = commands[name];
  if (!command) throw new ExitError(`no command '${name}'\n${helpText(tool, commands)}`);
  await (await command.load()).run(args);
}

/** Runs the command `argv` names; an expected failure sets the exit code. */
export async function runCommandLine(
  tool: string,
  commands: Commands,
  argv: string[],
): Promise<void> {
  try {
    await dispatch(tool, commands, argv);
  } catch (thrown) {
    const error = missingSceneBuild(thrown) ? new ExitError(SCENE_UNBUILT) : thrown;
    if (!(error instanceof ExitError)) throw error;
    process.stderr.write(`error: ${error.message}\n`);
    process.exitCode = error.code;
  }
}
