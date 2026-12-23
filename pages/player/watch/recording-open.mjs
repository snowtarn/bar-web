// Opening the recording, with its unhappy cases told apart. When the player cannot
// open it, the page asks for the manifest itself (with back-off, ui/retry.mjs):
//   404: the recording is not there: "missing".
//   no answer or an error answer, after the tries: "offline" or "failed".
//   an answer of a newer format version than the player reads: the site was updated since the
//        page was loaded: "updated", offering a reload.
//   an answer of an older format version: the recording has left the site, and a cache still has its
//        manifest: "withdrawn".
//   an answer: the trouble was passing; the player is asked once more ("damaged" if
//        that fails too).

import { HttpError, isMissing, isRetryable } from "../../ui/problems.mjs";
import { withRetries } from "../../ui/retry.mjs";
import { PageProblem } from "../ui/page-problem.mjs";

async function manifestAnswer(rec, fetchFn) {
  const url = new URL("manifest.json", rec).href;
  const response = await fetchFn(url, { cache: "no-store" });
  if (!response.ok) throw new HttpError(url, response.status);
  return response.json().catch(() => null);
}

// open(): the player's own open (openInWorker); resolves to the player, or throws a PageProblem.
// isNewer(manifest), isOlder(manifest): a format version newer or older than the player reads
// (stream's isNewerFormat, isOlderFormat).
export async function openRecording(
  open,
  rec,
  { env = globalThis, onWait = () => {}, isNewer = () => false, isOlder = () => false } = {},
) {
  try {
    return await open();
  } catch (first) {
    let manifest;
    try {
      manifest = await withRetries(() => manifestAnswer(rec, env.fetch), {
        retryable: isRetryable,
        onWait,
      });
    } catch (error) {
      if (isMissing(error)) throw new PageProblem("missing", { cause: error });
      throw new PageProblem(env.navigator?.onLine === false ? "offline" : "failed", {
        cause: error,
      });
    }
    if (manifest && isNewer(manifest)) throw new PageProblem("updated", { cause: first });
    if (manifest && isOlder(manifest)) throw new PageProblem("withdrawn", { cause: first });
    return open().catch((again) => {
      throw new PageProblem("damaged", { cause: again ?? first });
    });
  }
}
