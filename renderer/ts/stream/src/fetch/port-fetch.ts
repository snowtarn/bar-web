// A fetch over a message port: the decoder's worker asks the page for a file, and the page answers
// it from wherever it has it (a recording that another page hands over). Addresses only, and whole
// bodies: what the recording's files need.

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** The ends of a MessageChannel, as far as they are used here. */
export type FetchPort = Pick<MessagePort, "postMessage" | "onmessage">;

interface Asked {
  id: number;
  url: string;
}

interface Answer {
  id: number;
  status: number; // 0: the fetch itself failed
  bytes: ArrayBuffer | null;
}

/** The worker's end: a fetch whose answers come from the other one. */
export function portFetch(port: FetchPort): FetchFn {
  const waiting = new Map<number, (answer: Answer) => void>();
  let last = 0;
  port.onmessage = ({ data }: MessageEvent<Answer>) => {
    waiting.get(data.id)?.(data);
    waiting.delete(data.id);
  };
  return (url, { signal } = {}) =>
    new Promise((resolve, reject) => {
      const id = ++last;
      waiting.set(id, ({ status, bytes }) => {
        if (status === 0) reject(new TypeError(`${url}: no answer`));
        else resolve(new Response(bytes, { status }));
      });
      signal?.addEventListener("abort", () => {
        waiting.delete(id);
        reject(signal.reason);
      });
      port.postMessage({ id, url } satisfies Asked);
    });
}

async function answerOf({ id, url }: Asked, fetchFn: FetchFn): Promise<Answer> {
  try {
    const response = await fetchFn(url);
    return { id, status: response.status, bytes: await response.arrayBuffer() };
  } catch {
    return { id, status: 0, bytes: null };
  }
}

/** The page's end: answers what is asked with `fetchFn`. */
export function serveFetches(port: FetchPort, fetchFn: FetchFn): void {
  port.onmessage = async ({ data }: MessageEvent<Asked>) => {
    const answer = await answerOf(data, fetchFn);
    port.postMessage(answer, answer.bytes ? [answer.bytes] : []);
  };
}
