// The phone texture set (tools/replay/src/textures) in a published folder: its manifest
// phone-textures.json sits beside each tier's assets.json, its variants are content files
// (by hash, shared like the rest). A recording without a set has an empty manifest, so a
// page asking for it gets "no set" and not a 404.
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AssetEntry, AssetSet } from "../encode/asset-set.ts";

export const PHONE_MANIFEST = "phone-textures.json";
export const PHONE_GROUP = "phone-textures";

interface PhoneManifest {
  textures: Record<string, { path: string; variants: { url: string; bytes: number }[] }>;
}

export const EMPTY_PHONE_SET = {
  format: "bar-phone-textures",
  version: 1,
  encoders: {},
  textures: {},
};

/** The variants a manifest names as content files, each once, in the order they are listed. */
export function phoneAssets(set: PhoneManifest): AssetEntry[] {
  const seen = new Map<string, AssetEntry>();
  for (const texture of Object.values(set.textures))
    for (const v of texture.variants)
      if (!seen.has(v.url))
        seen.set(v.url, { path: texture.path, url: v.url, bytes: v.bytes, group: PHONE_GROUP });
  return [...seen.values()];
}

export async function readPhoneSet(dir: string): Promise<PhoneManifest | null> {
  return readFile(join(dir, PHONE_MANIFEST), "utf8").then(
    (text) => JSON.parse(text) as PhoneManifest,
    () => null,
  );
}

/** The set as an asset set (for publishing its variants as content). */
export function phoneAssetSet(set: PhoneManifest): AssetSet {
  return { game: "", map: "", files: phoneAssets(set) };
}

/** Puts the manifest (an empty one if there is none) beside each tier's assets.json. */
export async function placePhoneManifest(from: string | null, dirs: string[]): Promise<void> {
  for (const dir of dirs) {
    if (from) await copyFile(from, join(dir, PHONE_MANIFEST));
    else
      await writeFile(join(dir, PHONE_MANIFEST), `${JSON.stringify(EMPTY_PHONE_SET, null, 1)}\n`);
  }
}
