// A page for the usage statistics' tests: its clock, timers, beacons and a player.

import { memoryStorage } from "../shared/fake-storage.mjs";

export const REPLAY = "cbb8086b6cc2a20ac6cf46905768f95d";
const EPOCH = 1_800_000_000_000;
export const ORIGIN = "https://site.example";

class Connection {
  constructor(value) {
    this.value = value;
    this.listeners = new Set();
  }

  listen(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  set(change) {
    const previous = this.value;
    this.value = { ...previous, ...change };
    for (const listener of this.listeners) listener(this.value, previous);
  }
}

const anyValueOf = (value) =>
  value.stringValue ?? value.boolValue ?? Number(value.intValue ?? value.doubleValue);
const objectOf = (list) =>
  Object.fromEntries(list.map(({ key, value }) => [key, anyValueOf(value)]));

// Context keys lose their "bar." prefix.
export function decoded(request) {
  const { resource, scopeLogs } = request.resourceLogs[0];
  const { "session.id": session, "service.name": _, ...context } = objectOf(resource.attributes);
  const records = scopeLogs.flatMap((scope) => scope.logRecords);
  return {
    session,
    context: Object.fromEntries(
      Object.entries(context).map(([k, v]) => [k.replace("bar.", ""), v]),
    ),
    events: records.map((r) => ({ name: r.eventName, ...objectOf(r.attributes) })),
  };
}

export function fakePlayer() {
  const status = { state: "playing", holding: false, visible: true, paused: false, speed: 1 };
  return {
    manifest: { replay: { id: REPLAY }, frames: { first: 0, last: 12_000, perSecond: 30 } },
    frame: 0,
    seeks: 1,
    connection: new Connection({ ...status, throughputMbit: 12.3, needMbit: 2 }),
    status() {
      return { seeks: this.seeks };
    },
  };
}

// `observes`: the page has a long-animation-frame observer; longFrame(entry) delivers an entry.
export function fakeEnv({ navigator = {}, site = {}, observes = false } = {}) {
  let observer = null; // the long-animation-frame observer's callback
  const clock = { now: 0 };
  const timers = [];
  const beacons = []; // [url, blob]: fetched or by beacon
  const storage = memoryStorage();
  const scripts = [];
  let animation = null; // the page's next animation frame callback
  const document = Object.assign(new EventTarget(), {
    hidden: false,
    referrer: "",
    head: { append: (s) => scripts.push(s) },
    createElement: () => ({
      setAttribute(k, v) {
        this[k] = v;
      },
    }),
    querySelector: () => scripts[0] ?? null,
  });
  const env = {
    window: Object.assign(new EventTarget(), {
      devicePixelRatio: 2,
      innerWidth: 1280,
      innerHeight: 800,
    }),
    document,
    navigator: { hardwareConcurrency: 4, ...navigator },
    location: { origin: ORIGIN, href: `${ORIGIN}/watch/` },
    performance: { now: () => clock.now },
    epoch: () => EPOCH + clock.now,
    requestAnimationFrame: (callback) => {
      animation = callback;
      return 1;
    },
    cancelAnimationFrame: () => {
      animation = null;
    },
    crypto: globalThis.crypto,
    matchMedia: () => ({ matches: false }),
    setInterval: (fn) => timers.push(fn),
    clearInterval: (id) => {
      timers[id - 1] = null;
    },
    observe: (callback) => {
      if (!observes) throw new Error("no observer here");
      observer = callback;
      return { observe: () => {}, disconnect: () => {} };
    },
    storage: () => storage,
    setTimeout: () => {},
    net: {
      fetch: async (url, init) => {
        beacons.push([url, new Blob([init.body])]);
        return { status: 200 };
      },
      navigator: { sendBeacon: (url, blob) => beacons.push([url, blob]) > 0 },
    },
  };
  const sent = async () =>
    Promise.all(
      beacons.map(async ([url, blob]) => ({ url, ...decoded(JSON.parse(await blob.text())) })),
    );
  const tick = () => {
    for (const timer of timers) timer?.();
  };
  const hide = () => {
    document.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const show = () => {
    document.hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const draw = (count, ms) => {
    for (let i = 0; i < count; i++) {
      clock.now += ms;
      animation?.(clock.now);
    }
  };
  const longFrame = (entry) => observer?.({ getEntries: () => [entry] });
  return {
    env,
    clock,
    sent,
    tick,
    hide,
    show,
    draw,
    longFrame,
    scripts,
    site: Promise.resolve(site),
  };
}
