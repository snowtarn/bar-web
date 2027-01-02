// The one file a website needs to show our replay player or a skirmish in a page of its own: it makes
// the frame, hands over the recording's files and checks every message (docs/embedding.md). Built into one
// module without imports, served at /embed/embed.mjs beside the player.

import * as skirmish from "../embed-skirmish/protocol.mjs";
import { checkedMessage, Messages } from "./messages.mjs";
import { FROM_PLAYER, PROTOCOL, TO_PLAYER, TOPICS } from "./protocol.mjs";

const PING_MS = 5000;

// What is in the frame: its page beside this file, its messages, those that are told again when it
// loads anew (`kept`), and its part of the `open` message.
const REPLAY = {
  page: "replay",
  title: "BAR replay player",
  allow: "fullscreen; autoplay",
  protocol: PROTOCOL,
  hears: FROM_PLAYER,
  takes: TO_PLAYER,
  topics: TOPICS,
  kept: ["off", "state", "timeline", "buttons", "markers"],
  opening: ({ seconds = null, paused = null }) => ({ seconds, paused }),
};

const SKIRMISH = {
  page: "skirmish",
  title: "BAR skirmish",
  allow: "cross-origin-isolated; fullscreen; autoplay",
  protocol: skirmish.PROTOCOL,
  hears: skirmish.FROM_SKIRMISH,
  takes: skirmish.TO_SKIRMISH,
  topics: skirmish.TOPICS,
  kept: ["off", "state"],
  opening: ({ map = null, players = null, difficulty = null }) => ({ map, players, difficulty }),
};

// Beside this file on the host that serves it.
const HERE = import.meta.url;
const besideHere = (page) => new URL(page, HERE).href;

function playerFrame(src, title, allow) {
  const frame = document.createElement("iframe");
  Object.assign(frame, { src, title, allow });
  frame.style.cssText = "display: block; width: 100%; height: 100%; border: 0";
  return frame;
}

class EmbeddedPlayer {
  constructor(element, options, kind) {
    const { player = besideHere(kind.page), title = kind.title, on = {} } = options;
    this.kind = kind;
    this.options = options;
    this.on = on;
    this.kept = new Map();
    this.early = []; // what the page sent before the player was there
    this.unanswered = 0;
    this.frame = playerFrame(player, title, kind.allow);
    element.append(this.frame);
    this.messages = new Messages({
      own: window,
      other: this.frame.contentWindow,
      origin: new URL(player, location.href).origin,
      hears: kind.hears,
      on: { ...on, ...this.#answers() },
      onWrong: (error) => console.warn(`the player: ${error.message}`),
    });
  }

  /** Any message to the frame: throws for one that is not as its table says. */
  send(type, fields = {}) {
    const message = checkedMessage(this.kind.takes, { ...fields, type });
    if (!message) throw new Error(`there is no message "${type}" to the player`);
    if (this.kind.kept.includes(type)) this.kept.set(type, fields);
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
    const { protocol, topics, opening } = this.kind;
    const { off = [] } = this.options;
    const state = topics.filter((topic) => this.on[topic]);
    this.messages.send("open", { protocol, off, state, ...opening(this.options) });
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
export const mount = (element, options) => new EmbeddedPlayer(element, options, REPLAY);

/** Puts a skirmish into `element`: a picture with a Play button, and after a press the game. */
export const mountSkirmish = (element, options = {}) =>
  new EmbeddedPlayer(element, options, SKIRMISH);
