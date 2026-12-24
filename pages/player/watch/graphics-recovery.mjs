// The replay goes on by itself after the browser took the page's graphics away (WebGPU's lost
// device, WebGL2's lost context): the page keeps its moment for the tab (ui/moment.mjs), loads
// again and starts from it. A new page rather than a new renderer in this one: the old one's
// memory goes back whole, and nothing on the page can still hold the renderer that is gone.
// A hidden page waits until it is shown. After MOST_TRIES within WITHIN_MS, or where the tab keeps
// nothing to count them with, a card offers the same reload.

import { browserTabStorage } from "../../shared/storage.mjs";
import { showProblem } from "../../ui/problem.mjs";
import { PROBLEMS } from "../../ui/problems.mjs";
import { track } from "../../usage/track.mjs";
import { PageProblem, showPageProblem } from "../ui/page-problem.mjs";
import { replayKey } from "../ui/resume.mjs";
import { untilShown } from "../viewer/waits.mjs";

const KEY = "bar-web.graphics-recovery";
export const MOST_TRIES = 2;
export const WITHIN_MS = 5 * 60_000;

// Kept in the tab's storage: {tries: [when], moment, replay, at}.
export class RecoveryStore {
  constructor({ storage = browserTabStorage(), now = Date.now } = {}) {
    this.storage = storage;
    this.now = now;
  }

  // The automatic tries that still count.
  get tries() {
    return this.#read().tries.filter((at) => this.now() - at < WITHIN_MS);
  }

  get mayTry() {
    return this.tries.length < MOST_TRIES;
  }

  /** Keeps the moment for the next page of this tab; false where the tab keeps nothing. */
  keep(replay, moment, { automatic }) {
    const at = this.now();
    const tries = automatic ? [...this.tries, at] : this.tries;
    return this.#write({ tries, moment, replay, at });
  }

  /** The moment kept for `replay` just now, or null. It stays until forget(). */
  moment(replay) {
    const kept = this.#read();
    const fresh = kept.replay === replay && this.now() - kept.at < WITHIN_MS;
    return fresh ? kept.moment : null;
  }

  forget() {
    this.#write({ tries: this.tries });
  }

  #read() {
    try {
      return { tries: [], ...JSON.parse(this.storage.getItem(KEY)) };
    } catch {
      return { tries: [] };
    }
  }

  #write(entry) {
    try {
      this.storage.setItem(KEY, JSON.stringify(entry));
      return true;
    } catch {
      return false;
    }
  }
}

const tell = (outcome, store) => track("graphics_recovery", { outcome, tries: store.tries.length });

const showCard = (reload) => showPageProblem(new PageProblem("graphicsLost"), { reload });

const showNote = () => showProblem(document.body, PROBLEMS.graphicsReturning(), { over: true });

// `start(moment)`: where the page starts, for a loss before there is anything to capture.
export class GraphicsRecovery {
  constructor(
    params,
    {
      replay = replayKey(params),
      store = new RecoveryStore(),
      start,
      reload = () => location.reload(),
      shown = untilShown,
      note = showNote,
      card = showCard,
    },
  ) {
    Object.assign(this, { replay, store, reload, shown, note, card });
    this.moment = store.moment(replay); // null: this page follows no loss
    this.capture = () => start(this.moment);
    this.isLost = false;
  }

  /** From now on `capture()` gives the moment, and `rest()` stops what goes on without a picture. */
  follow({ capture, rest }) {
    this.capture = capture;
    this.rest = rest;
  }

  /** The picture is there: the moment has done its work. */
  pictured() {
    if (this.isLost) return;
    if (this.moment) tell("recovered", this.store);
    this.store.forget();
  }

  /** Whether a load that failed with `error` failed for want of the graphics. */
  explains(error) {
    if (!(error instanceof PageProblem)) return false;
    return error.kind === "gpuLost" || (this.moment !== null && error.kind === "noDrawing");
  }

  async lost() {
    if (this.isLost) return;
    this.isLost = true;
    const moment = this.capture();
    this.rest?.();
    await this.shown();
    if (this.store.mayTry && this.store.keep(this.replay, moment, { automatic: true })) {
      this.note();
      return this.reload();
    }
    tell("gave_up", this.store);
    this.card(() => {
      this.store.keep(this.replay, moment, { automatic: false });
      this.reload();
    });
  }
}
