// The page around the player: what it is told and asked (protocol.mjs), and the recording's files
// that it has.

import { Messages } from "./messages.mjs";
import { PROTOCOL, TO_PLAYER } from "./protocol.mjs";

const READY_MS = 500; // said again until it is heard: the page may listen later than we are here
const ANSWER_MS = 60_000;

/** The files asked of the page: each name once at a time, each answer once. */
export class AskedFiles {
  constructor(send, { patience = ANSWER_MS } = {}) {
    this.send = send;
    this.patience = patience;
    this.waiting = new Map();
    this.last = 0;
  }

  /** The file's bytes, or null if the page has none of that name. */
  ask(name) {
    return new Promise((resolve, reject) => {
      const id = ++this.last;
      const timer = setTimeout(
        () => this.#settle(id, () => reject(new Error("no answer"))),
        this.patience,
      );
      this.waiting.set(id, { resolve, reject, timer });
      this.send("file", { id, name });
    });
  }

  answered({ id, bytes, failed }) {
    this.#settle(id, ({ resolve, reject }) =>
      failed ? reject(new Error("the page could not get it")) : resolve(bytes),
    );
  }

  #settle(id, how) {
    const asked = this.waiting.get(id);
    if (!asked) return;
    this.waiting.delete(id);
    clearTimeout(asked.timer);
    how(asked);
  }
}

export class OuterPage {
  /**
   * `on`: what each message does; `bytes`, `ping` and `open` are answered here. `hears`: the
   * messages of the page around. `greeting`: what `ready` says.
   */
  constructor(
    on,
    {
      own = window,
      other = window.parent,
      hears = TO_PLAYER,
      greeting = { protocol: PROTOCOL },
    } = {},
  ) {
    this.greeting = greeting;
    this.opened = new Promise((resolve) => {
      this.messages = new Messages({
        own,
        other,
        hears,
        on: {
          ...on,
          open: resolve,
          bytes: (answer) => this.files.answered(answer),
          ping: ({ id }) => this.say("pong", { id }),
        },
        onWrong: (error) => this.say("error", { kind: "message", text: error.message }),
      });
    });
    this.files = new AskedFiles((type, fields) => this.say(type, fields));
  }

  say(type, fields, transfer) {
    this.messages.send(type, fields, transfer);
  }

  /** Says that the player is there until the page answers: gives its `open` message. */
  async meet() {
    const ready = () => this.say("ready", this.greeting);
    const timer = setInterval(ready, READY_MS);
    ready();
    const open = await this.opened;
    clearInterval(timer);
    return open;
  }
}
