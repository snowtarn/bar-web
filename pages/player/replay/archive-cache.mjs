// The engine's archive cache, so it skips reading every game file for the archive checksum
// (engine: CArchiveScanner::GetArchiveChecksum). Entries are keyed by name, directory and
// mtime; the mtime is fixed because a mounted file gets the mount's time, new every visit.

export const CACHE_PATH = "/write/cache/ArchiveCache22.lua";
const INTERNAL_VERSION = 22;
export const ARCHIVE_MTIME = 1_000_000_000; // seconds; any fixed value, the page sets it on the files

function withField(body, key, value) {
  return body.replace(new RegExp(`^(\\t\\t\\t${key} = )"[^"]*",$`, "m"), `$1"${value}",`);
}

// archives: [{path (directory with a trailing /), body}].
function renderCache(archives) {
  const entries = archives.map(
    ({ body, path }) =>
      `\t\t{\n${withField(withField(body, "path", path), "modified", ARCHIVE_MTIME)}\t\t},\n`,
  );
  return [
    "local archiveCache = {\n\n",
    `\tinternalver = ${INTERNAL_VERSION},\n\n`,
    `\tarchives = {  -- count = ${archives.length}\n`,
    ...entries,
    "\t},\n\n",
    "\tbrokenArchives = {  -- count = 0\n\t},\n",
    "}\n\nreturn archiveCache\n",
  ].join("");
}

// A stand-in: the real checksum hashes all 2 GB of the game. The engine only logs a warning on
// mismatch (engine: PreGame) and the game's Lua never asks (VFS.GetArchiveChecksum).
export const STAND_IN_CHECKSUM = "5a".repeat(64);

// The archive data is the game's own modinfo.lua text, run when the engine reads the cache:
// the same table the engine takes from modinfo.lua when it scans a package itself.
export function packageCache({ sdpName, modinfo }) {
  const body = [
    `\t\t\tname = "${sdpName}",`,
    '\t\t\tpath = "",',
    '\t\t\tmodified = "",',
    `\t\t\tchecksum = "${STAND_IN_CHECKSUM}",`,
    `\t\t\tarchivedata = (function()\n${modinfo.trimEnd()}\nend)(),\n`,
  ].join("\n");
  return renderCache([{ body, path: "/write/packages/" }]);
}
