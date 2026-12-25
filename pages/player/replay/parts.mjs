// The bytes of one file as they come, kept when its answer breaks off so that the next request
// asks for the rest (HTTP Range). Only an answer sent as the file is stored can be continued: of
// one with a Content-Encoding the page sees the decoded bytes, and their count is no place in it.
// An answer that is not the rest of the same file starts it anew. What the bytes are is checked
// by the store at the end, as for a file that came in one piece.

import { AttemptError } from "./load-error.mjs";

const RANGE = /^bytes (\d+)-\d+\/(\d+)$/;

// What an answer says of the whole file, or null when it cannot be continued.
function wholeOf({ headers }) {
  const total = Number(headers.get("content-length"));
  const tag = headers.get("etag");
  const encoded = headers.get("content-encoding") !== null || tag?.startsWith("W/");
  return encoded || !(total > 0) ? null : { total, tag };
}

const wrong = (message, options) => new AttemptError(message, { reason: "content", ...options });

function continues({ headers }, from, whole) {
  const range = RANGE.exec(headers.get("content-range") ?? "");
  return (
    headers.get("content-encoding") === null &&
    Number(range?.[1]) === from &&
    Number(range?.[2]) === whole.total &&
    headers.get("etag") === whole.tag
  );
}

// store: {open(entry) -> {write, finish() -> bytes, close}}; `onBytes(n)` hears the bytes that
// came, and a negative count for those thrown away.
export function createParts(entry, store, { limit, onBytes }) {
  let sink = null;
  let received = 0;
  let whole = null;
  const close = () => {
    sink?.close();
    sink = null;
  };
  const drop = () => {
    close();
    if (received > 0) onBytes(-received);
    received = 0;
    whole = null;
  };
  return {
    drop,
    close,
    received: () => received,
    // Where the next request starts.
    from: () => (whole ? received : 0),
    async begin(response, from) {
      if (from > 0 && response.status === 206) {
        if (continues(response, from, whole)) return;
        throw wrong("the rest is not of the same file", { step: "waiting for the response" });
      }
      drop();
      whole = wholeOf(response);
      sink = await store.open(entry);
    },
    write(chunk) {
      if (received + chunk.length > limit)
        throw wrong(`more than ${limit} bytes`, { step: "reading the response", retry: false });
      sink.write(chunk);
      received += chunk.length;
      onBytes(chunk.length);
    },
    finish() {
      const { total } = whole ?? {};
      if (total !== undefined && received !== total)
        throw wrong(`got ${received} bytes of ${total}`, { step: "reading the response" });
      const written = sink.finish();
      close();
      return written;
    },
  };
}
