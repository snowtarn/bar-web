// A tab killed for lack of memory reports nothing. So while a skirmish loads or runs, the browser's
// storage holds a mark of how far it is, taken away when it ends in any way the page hears of. A
// mark whose tab is gone is told as load_lost by the next page load with statistics on. Each tab
// holds a Web Lock of its mark's name, which the browser frees with the tab however it dies: a mark
// whose lock is held belongs to a running tab. Without Web Locks there are no marks.

import { STORED_DAYS } from "./delivery.mjs";

export const MARK_PREFIX = "bar-web.usage.load.";
export const REFRESH_MS = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;

// `use(store)` with localStorage, or undefined where the browser refuses it.
function withStore(storage, use) {
  try {
    const store = storage?.();
    return store ? use(store) : undefined;
  } catch {
    return undefined;
  }
}

const markKeys = (storage) =>
  withStore(storage, (store) =>
    Array.from({ length: store.length }, (_, i) => store.key(i)).filter((key) =>
      key.startsWith(MARK_PREFIX),
    ),
  ) ?? [];

const remove = (storage, key) => withStore(storage, (store) => store.removeItem(key));

export function forgetMarks(storage) {
  for (const key of markKeys(storage)) remove(storage, key);
}

const isFresh = (key, now) => now - Number(key.slice(MARK_PREFIX.length)) < STORED_DAYS * DAY_MS;

function takeMark(storage, key) {
  const text = withStore(storage, (store) => store.getItem(key));
  remove(storage, key);
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Calls `tell(fields)` for each mark whose tab is gone, once among all tabs.
export async function claimLost({ navigator, storage, epoch }, tell) {
  const { locks } = navigator;
  if (!locks) return;
  const claim = (key) => (lock) => {
    const mark = lock && takeMark(storage, key);
    if (mark && isFresh(key, epoch())) tell(mark);
  };
  for (const key of markKeys(storage))
    await locks.request(key, { ifAvailable: true }, claim(key)).catch(() => {});
}

export class LoadMark {
  // env: the reporter's; step(): the load's step now
  constructor(env, step) {
    this.env = env;
    this.step = step;
    this.load = null;
  }

  begin(arch) {
    this.end();
    const { env } = this;
    if (!env.navigator.locks) return;
    const load = { key: `${MARK_PREFIX}${env.epoch()}`, arch, state: "loading", written: false };
    Object.assign(load, { since: env.performance.now(), release: () => {} });
    this.load = load;
    env.navigator.locks.request(load.key, {}, () => this.hold(load)).catch(() => {});
    load.timer = env.setInterval(() => this.refresh(), REFRESH_MS);
  }

  // The lock is kept until the promise resolves.
  hold(load) {
    if (this.load !== load) return undefined;
    this.write(load);
    return new Promise((release) => {
      load.release = release;
    });
  }

  write(load) {
    const { arch, state } = load;
    const seconds = Math.round((this.env.performance.now() - load.since) / 1000);
    const step = state === "loading" ? (this.step() ?? undefined) : undefined;
    const mark = { state, step, seconds, hidden: this.env.document.hidden, arch };
    withStore(this.env.storage, (store) => store.setItem(load.key, JSON.stringify(mark)));
    load.written = true;
  }

  // A mark gone from the storage was removed by the statistics' switch in another tab.
  refresh() {
    const { load } = this;
    if (!load?.written) return;
    if (withStore(this.env.storage, (store) => store.getItem(load.key))) this.write(load);
    else this.end();
  }

  shown() {
    if (this.load) this.load.state = "shown";
    this.refresh();
  }

  end() {
    const { load } = this;
    if (!load) return;
    this.load = null;
    this.env.clearInterval(load.timer);
    remove(this.env.storage, load.key);
    load.release();
  }
}
