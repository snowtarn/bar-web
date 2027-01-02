// One job of one worker as a promise: what the worker answers as `done`. The worker is ended with it,
// whichever way it ends, and at once when `signal` fires. A worker that says nothing new for too
// long (watchdog.mjs) is ended too: one that stands still may go on telling where.

import { watchdog } from "./watchdog.mjs";

// Whether a message says something else than the one before.
function newsIn() {
  let last;
  return (message) => {
    const text = JSON.stringify(message);
    const news = text !== last;
    last = text;
    return news;
  };
}

// onMessage hears every other message; what it throws ends the job. failure(message): the error
// for the worker's {error}.
export function workerRun(makeWorker, request, { signal, onMessage, failure, silence }) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = makeWorker();
    const isNews = newsIn();
    const settle = (how, value) => {
      dog.stop();
      signal.removeEventListener("abort", stopped);
      worker.terminate();
      how(value);
    };
    const fail = (error) => settle(reject, error);
    const stopped = () => fail(signal.reason);
    const dog = watchdog(fail, silence);
    signal.addEventListener("abort", stopped);
    worker.onerror = (event) =>
      fail(failure({ error: event.message ?? "the worker did not load" }));
    worker.onmessage = ({ data }) => {
      if (isNews(data)) dog.heard();
      if (data.done) return settle(resolve, data.done);
      if (data.error !== undefined) return fail(failure(data));
      try {
        onMessage(data);
      } catch (error) {
        fail(error);
      }
    };
    worker.postMessage(request);
  });
}
