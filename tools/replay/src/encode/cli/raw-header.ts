// replay raw-header <raw recording>
// Prints the raw recording's header as JSON (raw format version, render interface version,
// block bytes), reading only its first bytes.
import { ExitError } from "../../common/exit-error.ts";
import { readRawHeader } from "../raw-file.ts";

export async function run(args: string[]): Promise<void> {
  const [path] = args;
  if (!path) throw new ExitError("usage: replay raw-header <raw recording>");
  console.log(JSON.stringify(await readRawHeader(path)));
}
