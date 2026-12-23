// Entry point: node src/cli.ts [options] [test...]  (see USAGE).
import { EXIT } from "./config.ts";
import { type Options, parseOptions, USAGE } from "./options.ts";
import { runSuite } from "./run.ts";

function parseOrExit(argv: string[]): Options {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    process.exit(EXIT.pass);
  }
  try {
    return parseOptions(argv);
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : error}\n\n${USAGE}`);
    process.exit(EXIT.usage);
  }
}

// Not only the exit code: a browser that does not close would keep this process.
process.exit(await runSuite(parseOrExit(process.argv.slice(2))));
