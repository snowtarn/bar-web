// The one file a website needs to show our replay player in a page of its own: it makes the frame,
// hands over the recording's files and checks every message (docs/embedding.md). Built into one
// module without imports, served at /embed/embed.mjs beside the player.

import { checkedMessage, Messages } from "./messages.mjs";
import { FROM_PLAYER, PROTOCOL, TO_PLAYER, TOPICS } from "./protocol.mjs";

const PING_MS = 5000;
// What a player that loads anew is told again.
const KEPT = ["off", "state", "timeline", "buttons", "markers"];

// Beside this file on the host that serves it.
const HERE = import.meta.url;
const besideHere = () => new URL("replay", HERE).href;

function playerFrame(src, title) {
  const frame = document.createElement("iframe");
  Object.assign(frame, { src, title, allow: "fullscreen; autoplay" });
  frame.style.cssText = "display: block; width: 100%; height: 100%; border: 0";
  return frame;
}

class EmbeddedPlayer {
  constructor(element, options) {
    const { player = besideHere(), title = "BAR replay player", on = {} } = options;
    this.options = options;
    this.on = on;
    this.kept = new Map();
    this.early = []; // what the page sent before the player was there
    this.unanswered = 0;
    this.frame = playerFrame(player, title);
    element.append(this.frame);
    this.messages = new Messages({
      own: window,
      other: this.frame.contentWindow,
      origin: new URL(player, location.href).origin,
      hears: FROM_PLAYER,
      on: { ...on, ...this.#answers() },
      onWrong: (error) => console.warn(`the player: ${error.message}`),
    });
  }

  /** Any message of protocol 1 to the player: throws for one that is not as its table says. */
  send(type, fields = {}) {
    const message = checkedMessage(TO_PLAYER, { ...fields, type });
    if (!message) throw new Error(`there is no message "${type}" to the player`);
    if (KEPT.includes(type)) this.kept.set(type, fields);
    else this.early?.push([type, fields]);
    if (!this.early) this.messages.send(type, fields);
  }

  remove() {
    clearInterval(this.timer);
    this.messages.close();
    this.frame.remove();
  }

  #answers() {
    return {
      ready: (message) => {
        this.#open();
        this.on.ready?.(message);
      },
      file: (message) => this.#hand(message),
      pong: () => {
        this.unanswered = 0;
      },
    };
  }

  #open() {
    const { off = [], seconds = null, paused = null } = this.options;
    const state = TOPICS.filter((topic) => this.on[topic]);
    this.messages.send("open", { protocol: PROTOCOL, off, state, seconds, paused });
    for (const [type, fields] of [...this.kept, ...(this.early ?? [])])
      this.messages.send(type, fields);
    this.early = null;
    this.timer ??= setInterval(() => this.#ping(), PING_MS);
  }

  async #hand({ id, name }) {
    try {
      const bytes = (await this.options.recording(name)) ?? null;
      this.messages.send("bytes", { id, bytes }, bytes ? [bytes] : []);
    } catch (error) {
      console.warn(`${name}: ${error?.message ?? error}`);
      this.messages.send("bytes", { id, failed: true });
    }
  }

  // Counted in pings and not by the clock: a browser slows the timers of a page that nobody sees.
  #ping() {
    const { silentAfter = 60_000 } = this.options;
    if (silentAfter > 0 && this.unanswered * PING_MS >= silentAfter) return this.#gone();
    this.unanswered++;
    this.messages.send("ping", { id: this.unanswered });
  }

  #gone() {
    this.remove();
    this.on.error?.({ type: "error", kind: "silent", text: "the player does not answer" });
  }
}

/** Puts the player into `element`. */
export const mount = (element, options) => new EmbeddedPlayer(element, options);
