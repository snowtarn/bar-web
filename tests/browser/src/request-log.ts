// Every answer a dev server sends, one JSON line each (static-server.ts Served), its start and
// end in milliseconds from `origin`: the logger's start, or 0 for wall-clock times that line up
// with the browser's (a CPU profile's, a page's marks).
import { appendFileSync } from "node:fs";
import type { ServeOptions } from "./static-server.ts";

export function requestLogger(file: string, origin = Date.now()): ServeOptions["log"] {
  return (served) =>
    appendFileSync(
      file,
      `${JSON.stringify({ ...served, start: served.start - origin, end: served.end - origin })}\n`,
    );
}
