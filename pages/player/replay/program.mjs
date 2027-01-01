// The engine's program (its wasm file), compiled while it comes, as Emscripten's own loader does,
// and asked for again when the connection drops, which that loader does not do.

import { checkStatus, persist } from "./download.mjs";
import { AttemptError, hostOf } from "./load-error.mjs";
import { programAnswer } from "./program-answer.mjs";

// The program's address: the manifest's `wasm` (a built site's is on a data host), else beside the
// script.
export const programAddress = (manifest, base) =>
  new URL(manifest.wasm ?? String(manifest.engine).replace(/\.js$/, ".wasm"), base).href;

// How the program is asked for: with the hash of its bytes where the manifest names one (a built site's
// does), so that the browser refuses any other file under its address.
export const programRequest = ({ wasmIntegrity }) =>
  wasmIntegrity ? { integrity: wasmIntegrity } : {};

// The size is only for the progress shown: one that does not come in time is not waited for.
const SIZE_MS = 20_000;

export async function programBytesOf(manifest, base, fetchFn = fetch, { sizeMs = SIZE_MS } = {}) {
  try {
    const signal = AbortSignal.timeout(sizeMs);
    const answer = await fetchFn(programAddress(manifest, base), { method: "HEAD", signal });
    return Number(answer.headers.get("content-length")) || 0;
  } catch {
    return 0;
  }
}

const isProgramsFault = (error) =>
  error instanceof WebAssembly.CompileError ||
  error instanceof WebAssembly.LinkError ||
  error instanceof WebAssembly.RuntimeError ||
  error instanceof RangeError; // no memory for it

const sha256Of = async (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))));

// Bytes that are not the program's say so, which the browser's own check does not.
async function checkBytes(bytes, integrity) {
  const actual = `sha256-${await sha256Of(bytes)}`;
  if (actual === integrity) return;
  const step = "verifying the engine program";
  throw new AttemptError(`content hash ${actual}`, { reason: "content", step });
}

async function checkedBytes(response, integrity) {
  const bytes = await response.arrayBuffer();
  await checkBytes(bytes, integrity);
  return bytes;
}

// The program's answer (program-answer.mjs).
const answerOf = (url, options) =>
  programAnswer(url, {
    ...options,
    check: (bytes) => checkBytes(bytes, options.request.integrity),
  });

async function instantiate(url, imports, { wasm, ownCheck, ...asking }) {
  try {
    const response = await answerOf(url, asking);
    checkStatus(response);
    if (ownCheck) return await wasm.instantiate(await checkedBytes(response, ownCheck), imports);
    // a server without the type: the browser refuses to compile it while it comes
    return response.headers.get("content-type") === "application/wasm"
      ? await wasm.instantiateStreaming(response, imports)
      : await wasm.instantiate(await response.arrayBuffer(), imports);
  } catch (cause) {
    if (cause instanceof AttemptError || isProgramsFault(cause)) throw cause;
    const step = "loading the engine program";
    throw new AttemptError(cause?.message ?? String(cause), { reason: "network", step, cause });
  }
}

// How the program is asked for after a try that failed with `error`. The browser words a wrong
// program as a lost connection, so its bytes are checked here from then on, and once they are known to
// be wrong the browser's cache, which may have kept them, is passed by.
function requestAfter(error, { request, ownCheck = request.integrity }) {
  if (!ownCheck) return { request };
  const damaged = error.reason === "content" || request.cache === "reload";
  return { request: damaged ? { cache: "reload" } : {}, ownCheck };
}

// The program, fetched and compiled while something else is waited for: programLoader's `compiled`.
// null when that did not work.
export async function compileAhead(
  url,
  { fetchFn = fetch, wasm = WebAssembly, request = {}, line } = {},
) {
  try {
    return await wasm.compileStreaming(await answerOf(url, { fetchFn, line, request }));
  } catch {
    return null; // programLoader loads it itself, and tells what is wrong
  }
}

const instantiateCompiled = async (module, imports, wasm) => ({
  module,
  instance: await wasm.instantiate(module, imports),
});

// The Emscripten module's `instantiateWasm`, and `failed`, which rejects when there is no program
// to be had. options: persist's (download.mjs), fetchFn, `request` (programRequest), `compiled` (compileAhead), and onReady()
// once it is there.
export function programLoader(url, options) {
  const { fetchFn = fetch, wasm = WebAssembly, request = {}, compiled = null, ...others } = options;
  const { onReady = () => {}, ...persisting } = others;
  let fail;
  const failed = new Promise((_, reject) => {
    fail = reject;
  });
  failed.catch(() => {}); // whoever waits for the engine hears it
  const instantiateWasm = (imports, receive) => {
    let asking = { request };
    let received = 0; // in all tries: one that got further is the line's failure, not the program's
    const onBytes = (n) => {
      received += Math.max(n, 0);
    };
    const once = () => instantiate(url, imports, { ...others, fetchFn, onBytes, wasm, ...asking });
    const onRetry = (failure) => {
      asking = requestAfter(failure.error, asking);
      persisting.onRetry?.(failure);
    };
    const load = () => persist(once, { ...persisting, reach: () => received, onRetry });
    Promise.resolve(compiled)
      .then((module) => (module ? instantiateCompiled(module, imports, wasm) : load()))
      .then(({ instance, module }) => {
        onReady();
        receive(instance, module);
      })
      .catch((error) => {
        if (error.reason) error.host = hostOf(url); // one of the download (load-error.mjs)
        fail(error);
      });
    return {};
  };
  return { instantiateWasm, failed };
}
