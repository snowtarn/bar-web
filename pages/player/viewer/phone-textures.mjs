// The phone texture set: a recording's textures made again in ASTC and ETC2 (tools/replay/src/textures,
// phone-textures.json beside assets.json). phoneTextures(rec, list, caps, {path, size, ground})
// points the asset list at the variants the device takes (renderer/ts/assets phone-set.ts).
//   path: auto (BC if the device has it, else ASTC, else ETC2, else decoded), bc or decode
//         (the originals), astc or etc2, phone (ASTC or ETC2 even where the device has BC)
//   size: half (default) or full
//   ground: {path, size} for the ground's textures, if not those; the minimap is always full

import { withPhoneVariants } from "../../../renderer/ts/assets/dist/index.js";

const PATHS = ["auto", "bc", "decode", "astc", "etc2", "phone"];

async function phoneSet(rec, fetchFn) {
  const response = await fetchFn(new URL("phone-textures.json", rec));
  return response.ok ? response.json() : null;
}

function summary(chosen) {
  const variants = [...chosen.values()];
  return {
    textures: variants.length,
    formats: [...new Set(variants.map((v) => v.format))],
    bytes: variants.reduce((n, v) => n + v.bytes, 0),
    gpuBytes: variants.reduce((n, v) => n + v.gpuBytes, 0),
  };
}

export async function phoneTextures(
  rec,
  list,
  caps,
  { path = "auto", size = "half", ground } = {},
  fetchFn = fetch,
) {
  if (!PATHS.includes(path)) throw new Error(`textures=${path}: one of ${PATHS.join(", ")}`);
  const none = { list, chosen: new Map(), summary: null };
  if (path === "bc" || path === "decode") return none;
  const set = await phoneSet(rec, fetchFn);
  if (!set) return none;
  const support = { bc: caps.bc, astc: caps.astc, etc2: caps.etc2 };
  const { list: replaced, chosen } = withPhoneVariants(list, set, support, { path, size, ground });
  return { list: replaced, chosen, summary: summary(chosen) };
}

export function withVariants(read, phone, base, readerFor) {
  const files = phone.list.files.filter((f) => f.variant);
  const groups = [...new Set(files.map((f) => f.group))];
  const variants = readerFor({ files }, base, { groups });
  return async (path) => (await variants.read(path)) ?? read(path);
}
