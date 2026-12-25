// Bundles: a game version's pool files as a few large files, so a start asks for tens of files,
// not thousands. A bundle is pool gzips end to end, named by its SHA-256, and shared between
// versions. A list is {format, ahead: [bundle], background: [bundle]}.

export const BUNDLE_FORMAT = "bar-bundles-1";
export const BUNDLE_GROUPS = ["ahead", "background"];

export const bundleListPath = (packageMd5) => `bundles/${packageMd5}.json`;
export const bundlePath = (sha256) => `bundles/${sha256}.pack`;

const isHex = (text, length) =>
  typeof text === "string" && new RegExp(`^[0-9a-f]{${length}}$`).test(text);

function tiles(members, size) {
  let end = 0;
  for (const m of members) {
    if (!Array.isArray(m) || m.length !== 3 || !isHex(m[0], 32) || m[1] !== end) return false;
    if (!Number.isInteger(m[2]) || m[2] <= 0) return false;
    end += m[2];
  }
  return end === size;
}

const isBundle = (b) =>
  isHex(b?.sha256, 64) &&
  Number.isInteger(b.size) &&
  Array.isArray(b.members) &&
  tiles(b.members, b.size);

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function parseBundleList(text) {
  const list = readJson(text);
  if (list?.format !== BUNDLE_FORMAT) return null;
  const groups = BUNDLE_GROUPS.map((group) => list[group]);
  if (!groups.every((bundles) => Array.isArray(bundles) && bundles.every(isBundle))) return null;
  return Object.fromEntries(BUNDLE_GROUPS.map((group, i) => [group, groups[i]]));
}

// Packs: the same files unpacked, end to end, and each pack compressed as a whole, which makes
// it about 40 % smaller. The browser unpacks one by its Content-Encoding (br), so its hash, its
// `size` and its members' places are those of the unpacked bytes, and `packed` is what is sent.
// A browser cannot go on with a broken encoded download, so packs are small. The groups, by what
// an engine run of this very game version opened (tools/replay src/packs/):
//   code     what a game opens, and every unit's script
//   models   the models a game opens
//   legion   the models a game opens besides when it has Legion's units
//   rest     the other code
//   others   the models no such game opens
// `smaller` names, by its md5, a texture of which the page draws a smaller copy (fewer levels, or
// compressed for the GPU): the copy is a pool file as any other, of its own md5, crc32 and size.

export const PACKS_FORMAT = "bar-packs-1";
export const PACK_GROUPS = ["code", "models", "legion", "rest", "others"];

export const packListPath = (packageMd5) => `packs/${packageMd5}.json`;
export const packPath = (sha256) => `packs/${sha256}.pack.br`;

const isPack = (pack) => isBundle(pack) && Number.isInteger(pack.packed) && pack.packed > 0;

export function parsePackList(text) {
  const list = readJson(text);
  if (list?.format !== PACKS_FORMAT) return null;
  const groups = PACK_GROUPS.map((group) => list[group]);
  if (!groups.every((packs) => Array.isArray(packs) && packs.every(isPack))) return null;
  return Object.fromEntries([
    ...PACK_GROUPS.map((group, i) => [group, groups[i]]),
    ["smaller", list.smaller ?? {}],
  ]);
}
