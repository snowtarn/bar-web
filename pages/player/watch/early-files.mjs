// Files the early fetch (early-fetch.mjs) reads for the page, by kind, so the page takes them
// rather than asking again while they are under way. A kind is left before the early fetch
// knows the file's address, so the page finds it however their awaits interleave. On the
// global object: the early fetch's script and the page's are bundled apart.

const EARLY = Symbol.for("bar-web.early-files");

const files = (env) => {
  env[EARLY] ??= new Map();
  return env[EARLY];
};

// `file`: a promise of {url, bytes}, or of null when there is none or it failed.
export function leaveEarly(kind, file, env = globalThis) {
  files(env).set(kind, file);
}

// The early fetch's bytes of `kind` at `url`, taken once; null when it did not fetch that file.
export async function takeEarly(kind, url, env = globalThis) {
  const file = files(env).get(kind);
  files(env).delete(kind);
  const got = await file?.catch(() => null);
  return got?.url === url ? got.bytes : null;
}
