// Usage statistics: how long replays are watched and what goes wrong (docs/telemetry.md).
// Off unless the site asks for them or when switched off in the settings. The page does:
//   const usage = startUsage("watch");
//   usage.attachPlayer(player); usage.attachViewer(viewer, { choice });
//   usage.attachProfile(() => name); usage.attachSound(sound); usage.firstPicture(ms, spent);
//   usage.attachLog(() => lines); usage.failed(error)
// The rest (reporter.mjs) is loaded only once statistics are known to be on.

import { remember, stored } from "../shared/settings-store.mjs";
import { readSite } from "../shared/site-config.mjs";
import { browserStorage } from "../shared/storage.mjs";
import { SETTING, sessionId, switchedOff, usageConfig } from "./config.mjs";
import { QUEUE_KEY } from "./delivery.mjs";
import { watchErrors } from "./errors.mjs";
import { forgetMarks } from "./load-mark.mjs";
import { forgetVisitor, visitorId } from "./visitor.mjs";
import { loadWebAnalytics } from "./web-analytics.mjs";

const ENGINE_PAGE = "engine"; // its policy has no room for the beacon
const EARLY_ERRORS = 10; // kept until it is known whether statistics are on

export function browserEnv() {
  return {
    window,
    document,
    navigator,
    location,
    performance,
    epoch: () => Date.now(),
    crypto,
    net: globalThis,
    storage: () => browserStorage(),
    setTimeout: (...a) => setTimeout(...a),
    matchMedia: (query) => matchMedia(query),
    setInterval: (...a) => setInterval(...a),
    clearInterval: (id) => clearInterval(id),
    requestAnimationFrame: (callback) => requestAnimationFrame(callback),
    cancelAnimationFrame: (id) => cancelAnimationFrame(id),
    observe: (callback) => new PerformanceObserver(callback),
  };
}

let active = null;

// Null on a page without statistics (for the settings' switch).
export function usageHandle() {
  return active;
}

class UsageHandle {
  constructor(env, page, storage) {
    this.env = env;
    this.page = page;
    this.storage = storage;
    this.config = null;
    this.reporter = null; // the page's own events, when the site names where they go
    this.on = false;
    this.attached = [];
    this.early = [];
    this.stopEarly = watchErrors(env.window, (entry, thrown) => {
      if (this.early.length < EARLY_ERRORS) this.early.push([entry, thrown]);
    });
  }

  get available() {
    return this.config !== null;
  }

  get enabled() {
    return this.on;
  }

  // Every call is kept, so that a reporter started later (or again) gets the same.
  call(method, ...args) {
    this.attached.push([method, args]);
    this.reporter?.[method](...args);
  }

  attachPlayer(player) {
    this.call("attachPlayer", player);
  }

  attachViewer(viewer, info) {
    this.call("attachViewer", viewer, info);
  }

  attachProfile(name) {
    this.call("attachProfile", name);
  }

  attachSound(sound) {
    this.call("attachSound", sound);
  }

  attachLog(lines) {
    this.call("attachLog", lines);
  }

  firstPicture(ms, spent) {
    this.call("firstPicture", ms, spent);
  }

  failed(error) {
    this.call("failed", error);
  }

  async decide(site) {
    const { env } = this;
    this.config = usageConfig(site, env.location.origin);
    this.release = typeof site?.release === "string" ? site.release : undefined;
    const off = switchedOff(stored(SETTING, this.storage));
    if (this.config !== null && !off) await this.turnOn();
    else this.dropEarly();
    if (off) this.forgetUnsent();
  }

  forgetUnsent() {
    forgetVisitor(this.env.storage);
    forgetMarks(this.env.storage);
    try {
      this.env.storage?.()?.removeItem(QUEUE_KEY);
    } catch {
      // storage refused: nothing stored either
    }
  }

  dropEarly() {
    this.stopEarly();
    this.early = [];
  }

  async turnOn() {
    const { env } = this;
    this.on = true;
    if (this.config.events) await this.startReporter(this.config.events);
    else this.dropEarly();
    if (this.config.webAnalytics && this.page !== ENGINE_PAGE)
      loadWebAnalytics(env.document, this.config.webAnalytics);
  }

  // A reporter that cannot load (the site was updated since the page opened) sends nothing:
  // statistics never disturb the page.
  async startReporter(events) {
    const loaded = await import("./reporter.mjs").catch(() => null);
    if (!loaded) return this.dropEarly();
    const { Reporter } = loaded;
    const { env } = this;
    this.stopEarly();
    const visitor = visitorId(env.storage, env.crypto) ?? undefined;
    const reporter = new Reporter(env, this.page, sessionId(env.crypto), {
      release: this.release,
      visitor,
    });
    reporter.send(events);
    for (const [entry, thrown] of this.early.splice(0)) reporter.addError(entry, thrown);
    for (const [method, args] of this.attached) reporter[method](...args);
    this.reporter = reporter;
  }

  // A beacon already loaded stays for this page load.
  async setEnabled(on) {
    remember(SETTING, on ? "on" : "off", this.storage);
    if (on && !this.on && this.available) await this.turnOn();
    if (!on) {
      this.on = false;
      this.reporter?.stop();
      this.reporter = null;
      this.forgetUnsent();
    }
  }
}

// Returns at once, statistics may start once the site's configuration has come.
export function startUsage(page, { env = browserEnv(), storage, site } = {}) {
  const usage = new UsageHandle(env, page, storage);
  active = usage;
  usage.ready = (site ?? readSite(env.location.href)).then((config) => usage.decide(config));
  return usage;
}
