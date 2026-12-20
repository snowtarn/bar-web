// The out root or bucket a command that changes published recordings works on, from its
// arguments (migrate-heights, add-previews):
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
import { readFileSync } from "node:fs";
import { ExitError } from "../../common/exit-error.ts";
import { keysFromEnv } from "../../common/s3.ts";
import { outputOf } from "../../process/settings.ts";
import { indexedRecordings, recordingsOf } from "../migrate-heights.ts";
import { BucketStore, DryRun, FolderStore, type Store } from "../store.ts";

export const ROOT_USAGE =
  "(--root <DIR | s3://BUCKET/PREFIX --endpoint URL> [--region NAME] | --config FILE) [--dry-run] (--all | --replay ID... | <recording>...)";

/** The options a command takes for its root and recordings (parseArgs' options). */
export const ROOT_OPTIONS = {
  root: { type: "string" },
  endpoint: { type: "string" },
  region: { type: "string" },
  config: { type: "string" },
  replay: { type: "string", multiple: true },
  all: { type: "boolean" },
  "dry-run": { type: "boolean" },
} as const;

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

export const log = (line: string) => process.stderr.write(`==> ${line}\n`);

function storeOf(root: string, endpoint?: string, region?: string): Store {
  const out = outputOf(root, endpoint, region);
  return out.kind === "folder" ? new FolderStore(out.dir) : new BucketStore(out, keysFromEnv());
}

export interface RootValues {
  root?: string;
  endpoint?: string;
  region?: string;
  config?: string;
  replay?: string[];
  all?: boolean;
  "dry-run"?: boolean;
}

/** The store to work on (a dry run's, with --dry-run) and the recordings asked for. */
export async function rootAndRecordings(
  values: RootValues,
  positionals: string[],
  usage: string,
): Promise<{ store: Store; recordings: string[] }> {
  const where = values.config
    ? rootOfConfig(JSON.parse(readFileSync(values.config, "utf8")) as UploadConfig)
    : { root: values.root, endpoint: values.endpoint, region: values.region };
  const replays = values.replay ?? [];
  const chosen = [values.all, replays.length > 0, positionals.length > 0].filter(Boolean).length;
  if (!where.root || (values.config && values.root) || chosen !== 1) throw new ExitError(usage);
  const store = storeOf(where.root, where.endpoint, where.region);
  const recordings = positionals.length > 0 ? positionals : await indexed(store, replays);
  return {
    store: values["dry-run"] ? new DryRun(store, log) : store,
    recordings: recordings.map((r) => r.replace(/\/$/, "")),
  };
}

async function indexed(store: Store, replays: string[]): Promise<string[]> {
  const all = await indexedRecordings(store);
  return replays.length > 0 ? recordingsOf(all, replays) : all;
}
