// replay pack <recording dir> <out> --checksums FILE [--hash]
// The package of an encoded recording that is not published yet (../pack.ts) into the file <out>;
// with --hash only its SHA-256. --checksums: the engine's checksum file, plain or gzipped.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import { ExitError } from "../../common/exit-error.ts";
import { packageHash, packageOf } from "../pack.ts";

function readText(path: string): string {
  const bytes = readFileSync(path);
  return (path.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8");
}

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { checksums: { type: "string" }, hash: { type: "boolean", default: false } },
  });
  const [dir, out] = positionals;
  if (!dir || !out || !values.checksums)
    throw new ExitError("usage: replay pack <recording dir> <out> --checksums FILE [--hash]");
  const parts = await packageOf(dir, readText(values.checksums));
  writeFileSync(out, values.hash ? `${packageHash(parts)}\n` : Buffer.concat(parts));
}
