// Files the early fetch (early-fetch.mjs) reads for the page, by address, so the page takes
// them rather than asking again while they are under way. On the global object: the early
// fetch's script and the page's are bundled apart.

const EARLY = Symbol.for("bar-web.early-files");

const files = (env) => {
  env[EARLY] ??= new Map();
  return env[EARLY];
};

// `bytes`: a promise of the file's bytes, or of null when it failed.
export function leaveEarly(url, bytes, env = globalThis) {
  files(env).set(url, bytes);
}

// The early fetch's bytes of `url`, taken once; null when it did not fetch it or failed.
export async function takeEarly(url, env = globalThis) {
  const bytes = files(env).get(url);
  files(env).delete(url);
  return (await bytes?.catch(() => null)) ?? null;
}
