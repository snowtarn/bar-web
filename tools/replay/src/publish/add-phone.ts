// Adds a phone texture set to a replay that is already published, and nothing else: its
// variants go into the shared content folder, its manifest beside each tier's assets.json,
// and the publish manifest is written again (files, content, totals) with the rest as it was.
import { join } from "node:path";
import { type ContentEntry, type ContentSources, publishContent } from "./assets.ts";
import { phoneAssetSet, placePhoneManifest, readPhoneSet } from "./phone.ts";
import { readPublished, rewritePublished } from "./publish-manifest.ts";

export interface AddPhoneOptions {
  keyDir: string; // the published key's folder
  root: string; // the out root
  manifest: string; // the phone-textures.json the tool made
  sources: ContentSources; // the store holding the variants
}

export async function addPhone(o: AddPhoneOptions): Promise<{ added: ContentEntry[] }> {
  const old = await readPublished(o.keyDir);
  const set = await readPhoneSet(join(o.manifest, ".."));
  if (!set) throw new Error(`no phone texture manifest at ${o.manifest}`);
  const { entries, added } = await publishContent(phoneAssetSet(set), o.sources, o.root);
  const tierDirs = Object.values(old.tiers).map((d) => join(o.keyDir, d));
  await placePhoneManifest(o.manifest, tierDirs);
  const content = [...old.content.filter((c) => c.group !== "phone-textures"), ...entries];
  await rewritePublished(o.keyDir, old, content);
  return { added };
}
