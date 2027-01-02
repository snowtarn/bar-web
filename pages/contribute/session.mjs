// The work from Start to Stop: one game after another. Each is claimed, kept, recorded
// (game-job.mjs) and told finished. Whatever ends a game early gives it back at once.

import { keepClaim } from "./claim-kept.mjs";
import { GameFailed } from "./game-failed.mjs";
import { nextStep } from "./next-step.mjs";

class Ended extends Error {
  message = "the game was given back";
}

// What goes wrong in a game without a name for it is told too.
function asFailure(error) {
  if (error.reason) return error;
  return new GameFailed("other", String(error));
}

const waitFor = (seconds, signal) =>
  new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(id);
      reject(signal.reason);
    };
    const id = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, seconds * 1000);
    signal.addEventListener("abort", stop, { once: true });
  });

// api: api.mjs; join({anew}): gets this browser a token where it has none; wanted: what claim
// takes; play(options): game-job.mjs playGame; reload(): brings a newer page, or answers the
// seconds until it may. onState hears {state: "looking" | "working" | "waiting" | "trouble" |
// "closed" |
// "stopped", ...}; onFinished hears of each finished game.
export class Session {
  #stop = new AbortController();
  #game = null; // the abort controller of the game in work
  #failures = 0;

  constructor({ api, join, wanted, play, reload, onState, onFinished, wait = waitFor }) {
    Object.assign(this, { api, join, wanted, play, reload, onState, onFinished, wait });
  }

  // Ends with the reason it stopped for (texts.mjs STOPPED), null for the visitor's own stop.
  async run() {
    for (;;) {
      try {
        await this.#next();
        this.#failures = 0;
      } catch (error) {
        if (this.#stop.signal.aborted) return this.#stopped(null);
        console.warn(`[contribute] ${error}`);
        this.#failures++;
        const step = nextStep(error, this.#failures);
        if (step.stop) return this.#stopped(step.stop, error);
        await this.#take(step).catch(() => {}); // a stop: seen by the next round
      }
    }
  }

  stop() {
    this.#stop.abort(new Ended());
    this.dropGame();
  }

  // The tab is put to sleep: the game goes back, and the next is claimed once it wakes.
  dropGame() {
    this.#game?.abort(Object.assign(new Ended(), { code: "gone" }));
  }

  #stopped(reason, error) {
    this.onState({ state: "stopped", reason, problem: error?.problem });
    return reason;
  }

  async #take({ wait, closed, join, reload }) {
    if (join) return this.join({ anew: true });
    await this.#pause(reload ? this.reload() : wait, closed ? "closed" : "trouble");
  }

  async #pause(seconds, state) {
    if (seconds === 0) return;
    this.onState({ state, until: Date.now() + seconds * 1000 });
    await this.wait(seconds, this.#stop.signal);
  }

  async #next() {
    this.#stop.signal.throwIfAborted();
    this.onState({ state: "looking" });
    await this.join({});
    const { game, renewSeconds, askAgainSeconds } = await this.api.claim(this.wanted);
    if (!game) return this.#pause(askAgainSeconds, "waiting");
    await this.#work(game, renewSeconds);
  }

  async #work(game, renewSeconds) {
    const controller = new AbortController();
    this.#game = controller;
    const { signal } = controller;
    const giveBack = () => this.api.giveBack(game.claim).catch(() => {}); // it runs out too
    signal.addEventListener("abort", giveBack);
    const letGo = keepClaim(() => this.api.renew(game.claim), {
      renewSeconds,
      lose: (error) => controller.abort(Object.assign(error, { code: "gone" })),
    });
    try {
      if (this.#stop.signal.aborted) this.dropGame();
      await this.#finish(game, signal, giveBack);
    } finally {
      letGo();
      this.#game = null;
    }
  }

  async #finish(game, signal, giveBack) {
    const onProgress = (progress) => this.onState({ state: "working", game, progress });
    try {
      const seconds = await this.play({ api: this.api, game, signal, onProgress });
      signal.removeEventListener("abort", giveBack); // it is done: nothing to give back
      await this.#tell(game, { state: "done", seconds });
      this.onFinished(game);
    } catch (thrown) {
      if (signal.aborted || thrown.status) throw thrown;
      const error = asFailure(thrown);
      await this.#tell(game, { state: "failed", reason: error.reason }).catch(() => {});
      throw error;
    }
  }

  // Twice, as the site hears the same end as often as it is told.
  async #tell(game, result) {
    try {
      return await this.api.finish(game.claim, result);
    } catch (error) {
      if (error.status) throw error;
      await this.wait(5, this.#stop.signal);
      return this.api.finish(game.claim, result);
    }
  }
}
