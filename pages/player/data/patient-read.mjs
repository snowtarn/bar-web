// A unit whose file failed once would stay a box, or plain in its team's colour, until the page is
// loaded anew: a file is read again after a while, and in a browser that is offline once it is back.

const WAITS_MS = [1000, 4000, 15_000];

export function untilOnline(browser = globalThis) {
  if (browser.navigator?.onLine !== false) return Promise.resolve();
  return new Promise((resolve) => browser.addEventListener("online", resolve, { once: true }));
}

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function pause(ms) {
  await sleepFor(ms);
  await untilOnline();
}

// read()'s answer. An error that says `missing` is final: the host has no such file.
export async function patiently(read, wait = pause) {
  for (const ms of WAITS_MS) {
    try {
      return await read();
    } catch (error) {
      if (error.missing) throw error;
    }
    await wait(ms);
  }
  return read();
}
