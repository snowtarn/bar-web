// replay migrate-heights (--root <DIR | s3://BUCKET/PREFIX> [--endpoint URL] [--region NAME]
//                         | --config FILE)
//                        [--dry-run] [--roll-back] (--all | --replay ID... | <recording>...)
// Moves published recordings of format version 5 to the map's height files of version 6
// (migrate-heights.ts), in new files only; --roll-back puts their old manifests back.
//   --root DIR             an out root (or a folder in the bucket's layout)
//   --root s3://BUCKET/PREFIX  or the data bucket, with
//   --endpoint URL         its S3 address (R2: https://<account id>.r2.cloudflarestorage.com)
//   --region NAME          its region (default auto, as R2 wants)
//   --config FILE          or the bucket as the jobs' upload file names it:
//                          {"endpoint", "bucket", "prefix", "region"}
//   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY  the bucket's keys, from the environment only
//   <recording>            recordings/<id>/<engine>/<key>, relative to the root
//   --all                  every recording the root's replays/index.json lists
//   --replay ID            the recordings of a replay that index lists (may be repeated)
//   --dry-run              reads, and prints what it would write
// The last line on the standard output is a JSON summary:
// {"migrateHeights": {"dryRun", "rollBack", "changed": [...], "left": [...]}}

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { keysFromEnv } from "../../common/s3.ts";
import { outputOf } from "../../process/settings.ts";
import { indexedRecordings, migrateHeights, recordingsOf, rollBack } from "../migrate-heights.ts";
import { BucketStore, DryRun, FolderStore, type Store } from "../store.ts";

const USAGE =
  "usage: replay migrate-heights (--root <DIR | s3://BUCKET/PREFIX --endpoint URL> [--region NAME] | --config FILE) [--dry-run] [--roll-back] (--all | --replay ID... | <recording>...)";

interface UploadConfig {
  endpoint: string;
  bucket: string;
  prefix?: string;
  region?: string;
}

// The jobs' upload file as --root, --endpoint and --region.
export function rootOfConfig(c: UploadConfig): { root: string; endpoint: string; region: string } {
  return {
    root: `s3://${c.bucket}/${c.prefix ?? ""}`,
    endpoint: c.endpoint,
    region: c.region ?? "auto",
  };
}

const log = (line: string) => process.stderr.write(`==> ${line}\n`);

function storeOf(root: string, endpoint?: string, region?: string): Store {
  const out = outputOf(root, endpoint, region);
  return out.kind === "folder" ? new FolderStore(out.dir) : new BucketStore(out, keysFromEnv());
}

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      root: { type: "string" },
      endpoint: { type: "string" },
      region: { type: "string" },
      config: { type: "string" },
      replay: { type: "string", multiple: true },
      all: { type: "boolean" },
      "dry-run": { type: "boolean" },
      "roll-back": { type: "boolean" },
    },
  });
  const where = values.config
    ? rootOfConfig(JSON.parse(readFileSync(values.config, "utf8")) as UploadConfig)
    : { root: values.root, endpoint: values.endpoint, region: values.region };
  const replays = values.replay ?? [];
  const chosen = [values.all, replays.length > 0, positionals.length > 0].filter(Boolean).length;
  if (!where.root || (values.config && values.root) || chosen !== 1) throw new ExitError(USAGE);
  const store = storeOf(where.root, where.endpoint, where.region);
  const target = values["dry-run"] ? new DryRun(store, log) : store;
  const recordings = positionals.length > 0 ? positionals : await indexed(store, replays);
  const rollBackAsked = values["roll-back"] === true;
  const change = rollBackAsked ? rollBack : migrateHeights;
  const summary = {
    dryRun: values["dry-run"] === true,
    rollBack: rollBackAsked,
    changed: [] as string[],
    left: [] as string[],
  };
  for (const recording of recordings.map((r) => r.replace(/\/$/, ""))) {
    const changed = await change(target, recording);
    (changed ? summary.changed : summary.left).push(recording);
    log(`${recording}: ${changed ? (rollBackAsked ? "rolled back" : "moved") : "left as it is"}`);
  }
  process.stdout.write(`${JSON.stringify({ migrateHeights: summary })}\n`);
}

async function indexed(store: Store, replays: string[]): Promise<string[]> {
  const all = await indexedRecordings(store);
  return replays.length > 0 ? recordingsOf(all, replays) : all;
}
