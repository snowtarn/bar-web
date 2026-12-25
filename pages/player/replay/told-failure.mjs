// A load's failure as the loading screen and the engine page's card tell it: what happened and
// what to do. The error itself is in the log.

import { PROBLEMS } from "../../ui/problems.mjs";
import { neededSize } from "../viewer/download-notice.mjs";
import { shortageIn } from "./storage-full.mjs";

// By the reason of a LoadError (load-error.mjs).
const DOWNLOADS = {
  missing: PROBLEMS.partMissing,
  server: PROBLEMS.serverFailed,
  content: PROBLEMS.partDamaged,
  network: PROBLEMS.partRefused,
};

// {title, text}, or null for a failure that is none of the download's.
export function downloadProblem({ error, reason }) {
  const bytes = shortageIn(error);
  if (bytes !== null) return PROBLEMS.storageShort(neededSize(bytes));
  return DOWNLOADS[reason]?.() ?? null;
}

export const toldFailure = (failure) => downloadProblem(failure) ?? PROBLEMS.notStarted();
