// Parts of the interface made as an outside page would make them (docs/embedding.md): a part is a
// function that gets one object, a PartPlayer, and imports nothing of the player's inside. What it
// says and hears are the same messages, by the same names and shapes, as plain calls: nothing is
// posted or copied. What only a part in the page can have is a place of its own (places.mjs).

import { commandsOn } from "../embed/commands.mjs";
import { checkedMessage } from "../embed/messages.mjs";
import { TO_PLAYER } from "../embed/protocol.mjs";
import { StateTeller } from "../embed/state.mjs";
import { PAGE } from "../ui/graph/own-marks.mjs";
import { Places } from "./places.mjs";

// The page around alone has markers in the picture (ui/world-markers.mjs).
const PAGES_ALONE = ["markers"];

/** The player as a part sees it. */
class PartPlayer {
  #hears = {};
  #commands;
  #places;
  #name;

  constructor(name, ctx, places) {
    this.#name = name;
    this.#places = places;
    this.teller = new StateTeller(ctx, (type, fields) => this.hear(type, fields));
    this.#commands = commandsOn(ctx, this.teller, { owner: name });
  }

  /** What to do by the name of what the player says: {time: ({seconds}) => …}. */
  on(hears) {
    Object.assign(this.#hears, hears);
  }

  hear(type, fields) {
    this.#hears[type]?.(fields);
  }

  /** Any message to the player but those that open a recording and PAGES_ALONE. What it changes is told at once. */
  send(type, fields = {}) {
    const message = checkedMessage(TO_PLAYER, { ...fields, type });
    const command = message && !PAGES_ALONE.includes(type) && this.#commands[type];
    if (!command) throw new Error(`a part cannot send ${type}`);
    command(message);
    if (type !== "state") this.teller.tell();
  }

  /** Where the part draws: see places.mjs. */
  place(where, options) {
    return this.#places.make(where, this.#name, options);
  }
}

export class Parts {
  #players = new Map();

  constructor(root, ctx) {
    this.ctx = ctx;
    this.places = new Places(root, ctx);
  }

  /** The player for the part `name`, which is also its element's id. */
  player(name) {
    const player = new PartPlayer(name, this.ctx, this.places);
    this.#players.set(name, player);
    return player;
  }

  /** A mark or a button of `owner` was pressed: a part, or the page around (ctx.tellPage). */
  pressed(owner, type, id) {
    if (owner === PAGE) this.ctx.tellPage?.(type, { id });
    else this.#players.get(owner).hear(type, { id });
  }

  stop() {
    this.places.stop();
  }

  /** Tells each part what has changed of what it asked for. `overview`: player-wiring.mjs. */
  tell(overview) {
    for (const { teller } of this.#players.values()) teller.tell(overview);
  }
}
