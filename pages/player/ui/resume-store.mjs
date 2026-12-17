// Where a viewer left each replay, in one localStorage key: the newest `limit`, each for
// `maxAgeMs`. Without storage (a private window) the page starts at the beginning.
//   entry: {frame, camera: {x, z, distance, yaw?, pitch?} | null, view: object | null, at}

import { browserStorage } from "../../shared/storage.mjs";

const KEY = "bar-web.resume";
const LIMIT = 50;
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;

export class ResumeStore {
  constructor({
    storage = browserStorage(),
    now = Date.now,
    limit = LIMIT,
    maxAgeMs = MAX_AGE_MS,
  } = {}) {
    this.storage = storage;
    this.now = now;
    this.limit = limit;
    this.maxAgeMs = maxAgeMs;
  }

  load(replay) {
    const entry = this.#read()[replay];
    return entry && this.#fresh(entry) ? entry : null;
  }

  save(replay, { frame, camera = null, view = null }) {
    const all = this.#read();
    all[replay] = { frame, camera, view, at: this.now() };
    this.#write(this.#pruned(all));
  }

  forget(replay) {
    const all = this.#read();
    delete all[replay];
    this.#write(all);
  }

  #fresh(entry) {
    return Number.isFinite(entry.frame) && this.now() - entry.at <= this.maxAgeMs;
  }

  #pruned(all) {
    const kept = Object.entries(all)
      .filter(([, entry]) => this.#fresh(entry))
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, this.limit);
    return Object.fromEntries(kept);
  }

  #read() {
    try {
      const parsed = JSON.parse(this.storage?.getItem(KEY) ?? "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  #write(all) {
    try {
      this.storage?.setItem(KEY, JSON.stringify(all));
    } catch {
      // not kept (no storage, or it is full)
    }
  }
}
