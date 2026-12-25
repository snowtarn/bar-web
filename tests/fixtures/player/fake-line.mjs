// A clock and a server for the download tests: the clock moves when a test says so, and each
// request takes the next of the scripted answers.

const settle = () => new Promise((resolve) => setImmediate(resolve));

export function fakeClock() {
  let now = 0;
  let ids = 0;
  const due = new Map(); // id -> {at, fn}
  return {
    timer: {
      set(fn, ms) {
        due.set(++ids, { at: now + ms, fn });
        return ids;
      },
      clear: (id) => due.delete(id),
    },
    async pass(ms) {
      await settle();
      const end = now + ms;
      for (;;) {
        const [next] = [...due].filter(([, d]) => d.at <= end).sort((a, b) => a[1].at - b[1].at);
        if (!next) break;
        due.delete(next[0]);
        now = next[1].at;
        next[1].fn();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

// `text` as an answer. `end`: "done", "break" (the connection drops) or "hang".
export function answer(text, { status = 200, headers = {}, end = "done" } = {}) {
  const body = new ReadableStream({
    start: (stream) => text && stream.enqueue(new TextEncoder().encode(text)),
    pull(stream) {
      if (end === "hang") return new Promise(() => {});
      return end === "break" ? stream.error(new TypeError("network error")) : stream.close();
    },
  });
  return new Response(body, { status, headers });
}

export const LOST = "lost"; // no connection
export const SILENT = "silent"; // never answered

export function fakeServer(...answers) {
  const asked = []; // the Range of each request, null for the whole file
  const fetchFn = async (_url, { headers, signal } = {}) => {
    asked.push(headers?.range ?? null);
    const next = answers.shift() ?? LOST;
    if (next === LOST) throw new TypeError("Failed to fetch");
    if (next !== SILENT) return next;
    return new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason)),
    );
  };
  return { asked, fetchFn };
}

// Keeps files in memory; `verify` as a store's.
export function fakeStore(verify = () => null) {
  let chunks = [];
  return {
    text: () => Buffer.concat(chunks).toString(),
    async open() {
      chunks = [];
      return {
        write: (chunk) => chunks.push(chunk),
        finish: () => chunks.reduce((n, c) => n + c.length, 0),
        close() {},
      };
    },
    async verify() {
      return verify(Buffer.concat(chunks).toString());
    },
  };
}
