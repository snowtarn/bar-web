// replay publish [options] <replay file | BAR replay id or link> <out root>
// One replay to a published folder in the out root, and the root's index (publish.ts). A
// replay id (or a link) names a replay `replay fetch` fetched; its game and map come from
// $BAR_WEB_ROOT/data/content. Per-step times are in <out root>/.work/<id>/<key>/.
//   --raw FILE      use this raw recording (raw.gz, or an older raw.zst) instead of recording;
//                   never deleted
//   --keep-raw      keep the raw recording of this run (it is deleted after encoding otherwise)
//   --force         make the published folder again even if it is finished (a kept raw
//                   recording is reused; delete <out root>/.work/<id>/ to record again)
//   --no-textures   no phone texture set (minutes for a big replay)
//   --no-ground     leave the map's ground textures (tens of MB per map) out of the content folder
//   --threads N     threads compressing chunks (default 1)
//   --draft         a quick recording for development: the same format, chunks compressed faster
//                   (larger files, its own key) and phone textures at astcenc's fastest preset
//   --low-memory    one step at a time, the engine first: the same files with a lower memory peak,
//                   in more time
//   --engine-threads N  threads of the engine while it records (default: by the CPUs there are);
//                   1 takes the least CPU time in all, for several publishes side by side; the
//                   files are the same
//   --plan          print the key and the state of each step, do nothing
import { parsePublishArgs } from "../options.ts";
import { plan } from "../plan.ts";
import { identify, publish } from "../publish.ts";

export async function run(args: string[]): Promise<void> {
  const o = parsePublishArgs(args);
  const p = identify(o);
  if (o.plan) process.stdout.write(plan(p));
  else await publish(p);
}
