// --format: which format a recording is published in (publish/key.ts).

import { ExitError } from "../common/exit-error.ts";
import { FORMATS, type StoredFormat } from "./key.ts";

/** The format a command line names; the first one if it names none. */
export function formatOf(given: string = String(FORMATS[0])): StoredFormat {
  const format = FORMATS.find((f) => String(f) === given);
  if (format === undefined) throw new ExitError(`--format takes ${FORMATS.join(" or ")}`);
  return format;
}
