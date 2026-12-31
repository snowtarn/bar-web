// A module worker that is made a second time where its program did not load: a server that is being
// updated, or a line that broke, would else end the start. Such a worker says so by an error without a
// message, before it has said anything. The second gets all that the first was sent.
//   const worker = sturdyWorker(() => new Worker(...));   used as the Worker itself

const PAUSE_MS = 1000;

export const didNotLoad = (event) => event.message === undefined;

const later = (fn) => setTimeout(fn, PAUSE_MS);

export function sturdyWorker(make, { wait = later } = {}) {
  let worker = null;
  let ended = false;
  let sent = []; // for a second worker, or null once there will be none
  const facade = {
    onmessage: null,
    onerror: null,
    postMessage(message, transfer) {
      worker.postMessage(message, transfer);
      if (transfer?.length > 0) sent = null; // the first has them for good
      sent?.push(message);
    },
    terminate() {
      ended = true;
      worker.terminate();
    },
  };
  const start = () => {
    worker = make();
    worker.onmessage = (event) => {
      sent = null;
      facade.onmessage?.(event);
    };
    worker.onerror = (event) => {
      if (!sent || !didNotLoad(event)) return facade.onerror?.(event);
      event.preventDefault?.();
      wait(() => again(event));
    };
  };
  const again = (failure) => {
    if (ended) return;
    if (!sent) return facade.onerror?.(failure); // the first got a port during the pause
    start();
    for (const message of sent) worker.postMessage(message);
    sent = null;
  };
  start();
  return facade;
}
