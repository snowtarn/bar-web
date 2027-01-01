// The answer with the engine's program, never waited for without an end (line.mjs).

import { createLine, Stalled } from "./line.mjs";
import { watchedFetch } from "./line-fetch.mjs";
import { downloadBytes } from "./memory-store.mjs";

const ANSWER = { headers: { "content-type": "application/wasm" } };

// Its bytes read here, where they are seen to come. The browser's cache is passed by: it makes a
// second request for a file wait for the first.
async function readAnswer(url, { fetchFn, check, ...options }) {
  const unstored = (address, init) => fetchFn(address, { ...init, cache: "no-store" });
  const bytes = await downloadBytes(url, { ...options, fetchFn: unstored });
  await check(bytes);
  return new Response(bytes, ANSWER);
}

// A program the browser checks against its hash is handed on once all of it is there, and nothing
// tells until then whether it still comes. So it is never given up: when the line has been silent
// for too long it is asked for a second time, and whichever is there first ends the other.
async function checkedAnswer(url, { request, ...options }) {
  const [first, second] = [new AbortController(), new AbortController()];
  const asked = options.fetchFn(url, { ...request, signal: first.signal });
  try {
    return await options.line.within(asked);
  } catch (error) {
    if (!(error instanceof Stalled)) throw error;
  }
  const read = readAnswer(url, { ...options, signal: second.signal });
  const ending = (other) => (answer) => {
    other.abort();
    return answer;
  };
  return Promise.race([read.then(ending(first)), asked.then(ending(second), () => read)]);
}

// `request`: with the program's hash as `integrity` where it is known; `check(bytes)` rejects for
// bytes that are not the program's; `onBytes(n)` hears what comes, as far as it can be seen.
export async function programAnswer(
  url,
  { line = createLine(), fetchFn = fetch, request = {}, check = async () => {}, onBytes },
) {
  if (request.integrity) return checkedAnswer(url, { line, fetchFn, request, check, onBytes });
  return watchedFetch(url, request, { line, fetchFn, onBytes });
}
