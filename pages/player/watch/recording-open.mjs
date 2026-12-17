// Opening the recording, with its unhappy cases told apart. When the player cannot
// open it, the page asks for the manifest itself (with back-off, ui/retry.mjs):
//   404: the recording is not there: "missing".
//   no answer or an error answer, after the tries: "offline" or "failed".
//   an answer: the trouble was passing; the player is asked once more ("damaged" if
//        that fails too).

import { HttpError, isMissing, isRetryable } from "../../ui/problems.mjs";
import { withRetries } from "../../ui/retry.mjs";
import { PageProblem } from "../ui/page-problem.mjs";

async function manifestAnswer(rec, fetchFn) {
  const url = new URL("manifest.json", rec).href;
  const response = await fetchFn(url, { cache: "no-store" });
  if (!response.ok) throw new HttpError(url, response.status);
}

// open(): the player's own open (openInWorker); resolves to the player, or throws a PageProblem.
export async function openRecording(open, rec, { env = globalThis, onWait = () => {} } = {}) {
  try {
    return await open();
  } catch (first) {
    try {
      await withRetries(() => manifestAnswer(rec, env.fetch), { retryable: isRetryable, onWait });
    } catch (error) {
      if (isMissing(error)) throw new PageProblem("missing", { cause: error });
      throw new PageProblem(env.navigator?.onLine === false ? "offline" : "failed", {
        cause: error,
      });
    }
    return open().catch((again) => {
      throw new PageProblem("damaged", { cause: again ?? first });
    });
  }
}
