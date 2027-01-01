// A fetch that never waits for good: it is asked again when nothing comes (line.mjs), and fails after
// `attempts`. For what is read once and not stored; files go through download.mjs.

import { createLine, Stalled } from "./line.mjs";

// `body`, which fails once the line has been silent for too long. `onBytes(n)` hears what comes.
export function onLine(body, line, onBytes = () => {}) {
  const reader = body.getReader();
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await line.within(reader.read()).catch((error) => {
        reader.cancel(error).catch(() => {}); // frees the stalled connection
        throw error;
      });
      line.heard();
      if (done) return controller.close();
      onBytes(value.length);
      controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

// One request whose answer and body are waited for only while the line is not silent. `onBytes(n)`
// hears what comes of the body.
export async function watchedFetch(url, init, { line, fetchFn, onBytes }) {
  const control = new AbortController();
  try {
    const response = await line.within(fetchFn(url, { ...init, signal: control.signal }));
    return response.body ? new Response(onLine(response.body, line, onBytes), response) : response;
  } catch (error) {
    control.abort(); // while it lasts, the browser's cache holds up the next request for the address
    throw error;
  }
}

export function lineFetch({ line = createLine(), fetchFn = fetch, attempts = 3 } = {}) {
  return async (url, init) => {
    for (let n = 1; ; n++) {
      try {
        return await watchedFetch(url, init, { line, fetchFn });
      } catch (error) {
        if (!(error instanceof Stalled) || n === attempts) throw error;
      }
    }
  };
}
