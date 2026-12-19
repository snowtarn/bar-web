// replay migrate-heights --root <DIR | s3://BUCKET/PREFIX> [--endpoint URL] [--region NAME]
//                        [--dry-run] [--roll-back] (--all | <recording>...)
// Moves published recordings of format version 5 to the map's height files of version 6
// (migrate-heights.ts), in new files only; --roll-back puts their old manifests back.
//   --root DIR             an out root (or a folder in the bucket's layout)
//   --root s3://BUCKET/PREFIX  or the data bucket, with
//   --endpoint URL         its S3 address (R2: https://<account id>.r2.cloudflarestorage.com)
//   --region NAME          its region (default auto, as R2 wants)
//   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY  the bucket's keys, from the environment only
//   <recording>            recordings/<id>/<engine>/<key>, relative to the root
//   --all                  every recording the root's replays/index.json lists
//   --dry-run              reads, and prints what it would write
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { keysFromEnv } from "../../common/s3.ts";
import { outputOf } from "../../process/settings.ts";
import { indexedRecordings, migrateHeights, rollBack } from "../migrate-heights.ts";
import { BucketStore, DryRun, FolderStore, type Store } from "../store.ts";

const USAGE =
  "usage: replay migrate-heights --root <DIR | s3://BUCKET/PREFIX --endpoint URL> [--region NAME] [--dry-run] [--roll-back] (--all | <recording>...)";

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
      all: { type: "boolean" },
      "dry-run": { type: "boolean" },
      "roll-back": { type: "boolean" },
    },
  });
  if (!values.root || (positionals.length === 0) === !values.all) throw new ExitError(USAGE);
  const store = storeOf(values.root, values.endpoint, values.region);
  const target = values["dry-run"] ? new DryRun(store, log) : store;
  const recordings = values.all ? await indexedRecordings(store) : positionals;
  const change = values["roll-back"] ? rollBack : migrateHeights;
  for (const recording of recordings) {
    const changed = await change(target, recording.replace(/\/$/, ""));
    log(
      `${recording}: ${changed ? (values["roll-back"] ? "rolled back" : "moved") : "left as it is"}`,
    );
  }
}
