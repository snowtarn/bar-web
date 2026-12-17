#!/usr/bin/env node
// The replay tool: node tools/replay/src/cli.ts <command> [options]; `help` lists the commands.
// Each command's module starts with its usage. An expected failure exits with its code (1, or
// 3 for a replay BAR's service does not know); common/command-line.ts runs the command.
import { COMMANDS } from "./commands.ts";
import { runCommandLine } from "./common/command-line.ts";

await runCommandLine("replay", COMMANDS, process.argv.slice(2));
