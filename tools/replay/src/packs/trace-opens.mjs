// Loaded before the engine's script (NODE_OPTIONS=--import): appends the md5 of every pool file
// the engine opens to the file TRACE_OPENS, one a line, as often as it is opened.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const POOL_FILE = /pool\/([0-9a-f]{2})\/([0-9a-f]{30})\.gz$/;
const openSync = fs.openSync;

fs.openSync = (path, ...rest) => {
  const opened = openSync(path, ...rest);
  const found = POOL_FILE.exec(String(path));
  if (found) fs.appendFileSync(process.env.TRACE_OPENS, `${found[1]}${found[2]}\n`);
  return opened;
};
syncBuiltinESMExports();
