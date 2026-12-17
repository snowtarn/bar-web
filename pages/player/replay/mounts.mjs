// The manifest's mounts as cache entries and back (grouped by mount for WORKERFS), and its
// addresses, which are relative to the manifest.

import { allowedAddress, ownOrigin } from "../../shared/own-address.mjs";
import { WASM32, WASM64 } from "../../ui/engine-support.mjs";
import { encodePath } from "./opfs-cache.mjs";

// A stored engine package names its files relative to itself.
export function manifestAddress(url, manifestUrl) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  return new URL(encodePath(url), manifestUrl).href;
}

// The engine's script must be on the page's own origin since it runs as page code; every other
// address on an origin in `origins` (shared/own-address.mjs). Throws an AddressRefused.
export function resolvedManifest(manifest, manifestUrl, { here, origins }) {
  const whole = (url, what, rule) =>
    allowedAddress(manifestAddress(url, manifestUrl), manifestUrl, { what, ...rule });
  const mounts = Object.fromEntries(
    Object.entries(manifest.mounts ?? {}).map(([mount, files]) => [
      mount,
      files.map((f) => ({ ...f, url: whole(f.url, `a file of ${mount}`, { origins }) })),
    ]),
  );
  const script = { origins: ownOrigin(here), shape: "script" };
  const engine = (build, what) => ({
    ...build,
    ...(build.wasm ? { wasm: whole(build.wasm, `${what}wasm`, { origins }) } : {}),
    ...(build.engine ? { engine: whole(build.engine, `${what}engine`, script) } : {}),
  });
  const addresses = ["widget", "expected"]
    .filter((key) => manifest[key])
    .map((key) => [key, whole(manifest[key], key, { origins })]);
  if (manifest.wasm32) addresses.push(["wasm32", engine(manifest.wasm32, "wasm32's ")]);
  return { ...engine(manifest, ""), mounts, ...Object.fromEntries(addresses) };
}

// wasm32 shares the mounts and settings and has its own script and wasm.
export function archManifest(manifest, arch) {
  const { wasm32, ...rest } = manifest;
  if (arch === WASM64) return { ...rest, arch };
  if (arch !== WASM32) throw new Error(`not an engine build: ${arch}`);
  if (!wasm32) throw new Error("this engine has no 32-bit (wasm32) build");
  return { ...rest, engine: wasm32.engine, wasm: wasm32.wasm, arch };
}

// Cache paths are prefixed with the mount ("engine/base/x").
export function cacheEntries(mounts) {
  return Object.entries(mounts).flatMap(([mount, files]) =>
    files.map((f) => ({ ...f, mount, byStamp: true, path: `${mount.slice(1)}/${f.path}` })),
  );
}

// files[i] is the File of entries[i].
export function byMount(entries, files) {
  const mounts = {};
  entries.forEach((entry, i) => {
    mounts[entry.mount] ??= [];
    mounts[entry.mount].push({ name: entry.path.slice(entry.mount.length), data: files[i] });
  });
  return mounts;
}
