// replay process [options] <BAR replay id, link or .sdfz file>
// One replay to its stream (process.ts): its game and map fetched with pr-downloader, recorded
// by the recorder, encoded, and put in a folder or a bucket. Node alone: no shell or other
// program but pr-downloader. A JSON file (--config) can hold any option, by its name below.
//   --config FILE        settings: {"recorder", "prDownloader", "root", "out", "endpoint", "region"}
//   --recorder LOCATION  the recorder: a build folder, recorder-wasm64.zip or .tar.zst, or its
//                        address (unpacked once into <root>/cache/recorders)
//   --pr-downloader FILE BAR's content downloader (pr-downloader, or pr-downloader.exe from a
//                        BAR install); default PR_DOWNLOADER
//   --root DIR           the workspace: content, replays, runs, caches (default BAR_WEB_ROOT,
//                        else ~/bar-web)
//   --out DIR            the stream goes to DIR/<replay id>/ (default <root>/streams)
//   --out s3://BUCKET/PREFIX  or to that bucket, under PREFIX/<replay id>/, with
//   --endpoint URL       the bucket's S3 address (R2: https://<account id>.r2.cloudflarestorage.com)
//   --region NAME        its region (default auto, as R2 wants)
//   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY  the bucket's keys, from the environment only
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { processReplay } from "../process.ts";
import { type Given, readGiven, settingsOf } from "../settings.ts";

const USAGE =
  "usage: replay process [--config FILE] [--recorder LOCATION] [--pr-downloader FILE] [--root DIR] [--out DIR | --out s3://BUCKET/PREFIX --endpoint URL] <replay id, link or file>";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      config: { type: "string" },
      recorder: { type: "string" },
      "pr-downloader": { type: "string" },
      root: { type: "string" },
      out: { type: "string" },
      endpoint: { type: "string" },
      region: { type: "string" },
    },
  });
  if (positionals.length !== 1) throw new ExitError(USAGE);
  const flags: Given = {
    root: values.root,
    recorder: values.recorder,
    prDownloader: values["pr-downloader"],
    out: values.out,
    endpoint: values.endpoint,
    region: values.region,
  };
  const file = values.config ? readGiven(values.config) : {};
  const defaultRoot = process.env.BAR_WEB_ROOT ?? join(homedir(), "bar-web");
  await processReplay(positionals[0] as string, settingsOf(flags, file, defaultRoot));
}
