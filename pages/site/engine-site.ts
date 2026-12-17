// The engine in a built site (build-site.ts --engine URL). Only the engine's script is copied
// to the site's origin, because it starts its threads as same-origin workers. The site's
// manifest names everything else at the data host.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkedAddress, type SiteEngine as SiteJsonEngine } from "../shared/site-config.mjs";
import {
  ENGINE_SCRIPT,
  type EngineManifest,
  MANIFEST,
  sha256,
  WASM32_DIR,
} from "./engine-package.ts";
import { contentHash } from "./site-hash.ts";

export const ENGINE_DIR = "engine";

// site.json's engine without the index, which the build adds.
export type SiteEngine = Omit<SiteJsonEngine, "index">;
export interface WrittenEngine {
  build: string;
  manifest: string;
}

export interface FetchedEngine {
  manifest: EngineManifest;
  script: Uint8Array;
  script32?: Uint8Array; // the 32-bit build's script, if any
}

export const WASM32_SCRIPT = `${WASM32_DIR}/${ENGINE_SCRIPT}`;

const at = (path: string, base: string) =>
  new URL(path.split("/").map(encodeURIComponent).join("/"), base).href;

// The stored manifest with the script on the site and every other address at the data host.
// The file list is left out because only uploads need it.
export function siteEngineManifest(stored: EngineManifest, storedUrl: string) {
  const { files: _files, ...rest } = stored;
  const mounts = Object.fromEntries(
    Object.entries(stored.mounts).map(([mount, list]) => [
      mount,
      list.map((f) => ({ ...f, url: at(f.url, storedUrl) })),
    ]),
  );
  const wasm32 = stored.wasm32 && {
    wasm32: { engine: WASM32_SCRIPT, wasm: at(stored.wasm32.wasm, storedUrl) },
  };
  return {
    ...rest,
    engine: ENGINE_SCRIPT,
    wasm: at(stored.wasm, storedUrl),
    ...wasm32,
    widget: at(stored.widget, storedUrl),
    mounts,
  };
}

function checkedScript(
  stored: EngineManifest,
  script: Uint8Array,
  path = stored.engine,
): Uint8Array {
  if (sha256(script) !== stored.files[path])
    throw new Error(`the engine's script ${path} is not the one package ${stored.id} names`);
  return script;
}

async function fetched(url: string, fetchFn: typeof fetch): Promise<Uint8Array> {
  // Brotli accepted, as a browser does (a data host's edge caches what the first request got).
  const response = await fetchFn(url, { headers: { "accept-encoding": "br" } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

// The build's folder must be named by the package's id (a content hash), so that everything a
// page loads of the engine comes from that one package.
export async function fetchEngine(build: string, fetchFn = fetch): Promise<FetchedEngine> {
  const base = checkedAddress("engine.build", build);
  const text = new TextDecoder().decode(await fetched(new URL(MANIFEST, base).href, fetchFn));
  const manifest = JSON.parse(text) as EngineManifest;
  if (!base.endsWith(`/${manifest.id}/`))
    throw new Error(
      `${base} is not package ${manifest.id}'s folder: an engine is pinned by its id`,
    );
  const script = checkedScript(manifest, await fetched(at(manifest.engine, base), fetchFn));
  if (!manifest.wasm32) return { manifest, script };
  const path = manifest.wasm32.engine;
  const script32 = checkedScript(manifest, await fetched(at(path, base), fetchFn), path);
  return { manifest, script, script32 };
}

// The folder carries the policy's hash: a browser keeps a hashed script with the headers it came
// with, so a changed policy for the engine's workers needs a new address (as in site-bundle.ts).
export function engineFolder(id: string, policy?: string): string {
  return policy === undefined ? id : `${id}-${contentHash(policy)}`;
}

// Returns the manifest's site path. Only a site's configuration writes it (writeEngineManifest).
export function writeEngineScripts(out: string, engine: FetchedEngine, policy?: string): string {
  const manifest = `/${ENGINE_DIR}/${engineFolder(engine.manifest.id, policy)}/${MANIFEST}`;
  const dir = dirname(manifest).slice(1);
  mkdirSync(join(out, dir), { recursive: true });
  writeFileSync(join(out, dir, ENGINE_SCRIPT), engine.script);
  if (engine.script32) {
    mkdirSync(join(out, dir, WASM32_DIR));
    writeFileSync(join(out, dir, WASM32_SCRIPT), engine.script32);
  }
  return manifest;
}

export function writeEngineManifest(
  out: string,
  manifest: string,
  stored: EngineManifest,
  build: string,
): WrittenEngine {
  const site = siteEngineManifest(stored, new URL(MANIFEST, build).href);
  writeFileSync(join(out, manifest.slice(1)), `${JSON.stringify(site)}\n`);
  return { build, manifest };
}
