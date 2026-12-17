// The engine page's visit judged as a lazy start: the page must have loaded the game lazily (the
// fetch rule's files before and while the engine starts, the others when the engine opens
// them) and stayed within a limit of bytes and of requests in all: the engine's files, the
// replay's content, and what the helper fetched (the background and the engine's opens).
// For scripts/check-site.sh.
// Usage: node src/engine-download.ts <report.json> <max MB> <max requests>
//   prints the problem and exits 1, or prints what was downloaded

import { readFileSync } from "node:fs";

interface Fetched {
  downloadedBytes?: number;
  downloadedFiles?: number;
}

interface Files {
  download?: Fetched;
  content?: Fetched & { lazy?: boolean };
  fallback?: {
    count?: number;
    standIns?: number;
    helper?: (Fetched & { startedForEngine?: number }) | null;
  };
}

const MB = 1_000_000;

const parts = (files: Files): Fetched[] => [
  files.download ?? {},
  files.content ?? {},
  files.fallback?.helper ?? {},
];

/** The bytes a run downloaded: the engine's files, the content and the helper's fetches. */
export const downloadedBytes = (files: Files): number =>
  parts(files).reduce((n, p) => n + (p.downloadedBytes ?? 0), 0);

/** The requests a run made for files: the engine's, the content's and the helper's. */
export const downloadedFiles = (files: Files): number =>
  parts(files).reduce((n, p) => n + (p.downloadedFiles ?? 0), 0);

/** Why the visit was not a lazy start within the limits, or null. */
export function downloadProblem(files: Files, maxMb: number, maxRequests: number): string | null {
  if (!files.content?.lazy) return "the page did not start lazily";
  const bytes = downloadedBytes(files);
  if (bytes > maxMb * MB)
    return `the visit downloaded ${(bytes / MB).toFixed(1)} MB, more than ${maxMb} MB`;
  const requests = downloadedFiles(files);
  return requests > maxRequests
    ? `the visit fetched ${requests} files, more than ${maxRequests}`
    : null;
}

/** What the visit fetched, for the check's log. */
export function downloadSummary(files: Files): string {
  const blocking = files.fallback?.helper?.startedForEngine ?? files.fallback?.count ?? 0;
  return (
    `a lazy start: ${(downloadedBytes(files) / MB).toFixed(1)} MB in ${downloadedFiles(files)} files; ` +
    `${blocking} fetched when the engine opened them, ${files.fallback?.standIns ?? 0} textures given stand-ins`
  );
}

function main() {
  const [report, maxMb, maxRequests] = process.argv.slice(2);
  if (!report || !maxMb || !maxRequests)
    throw new Error("usage: engine-download.ts <report.json> <max MB> <max requests>");
  const files: Files = JSON.parse(readFileSync(report, "utf8")).report?.result?.files ?? {};
  const problem = downloadProblem(files, Number(maxMb), Number(maxRequests));
  if (problem) {
    console.log(problem);
    process.exit(1);
  }
  console.log(downloadSummary(files));
}

if (import.meta.main) main();
