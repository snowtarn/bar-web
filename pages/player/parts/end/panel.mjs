// The card over the game once it has played to its last moment, a part of the interface
// (parts/host.mjs): who won, Watch again, the next replay, and the pages that whoever shows the
// player has around it. A seek back takes it away.

import { oncePerTurn } from "../../../ui/once-per-turn.mjs";
import { endWays, nearEnd, winnerName } from "./model.mjs";
import { fillEndCard, TITLE } from "./view.mjs";

const NEXT_WAIT_MS = 2000; // how long the card waits for the next replay, where the end came at once

const nothingAfter = (ms) => new Promise((resolve) => setTimeout(resolve, ms, null));

class EndCard {
  #time = null;
  #players = { players: [] };
  #next = null; // the promise of the next replay, once it is looked for
  #ended = false;
  #nameWinner = null; // while the card is shown

  constructor(player, { pages, findNext }) {
    Object.assign(this, { player, pages, findNext });
    this.place = player.place("card", { label: TITLE });
    const update = oncePerTurn(() => this.#update());
    player.on({
      time: (time) => {
        this.#time = time;
        update();
      },
      players: (players) => {
        this.#players = players;
        update();
      },
    });
    player.send("state", { topics: ["time"] });
  }

  #update() {
    if (nearEnd(this.#time)) this.#lookForNext();
    if (this.#time.ended !== this.#ended) this.#turn(this.#time.ended);
    this.#nameWinner?.(winnerName(this.#time, this.#players));
  }

  #lookForNext() {
    this.#next ??= this.findNext().catch(() => null);
  }

  // To the last moment, or away from it. The players are asked for only for the winner's name.
  #turn(ended) {
    this.#ended = ended;
    this.player.send("state", { topics: ended ? ["time", "players"] : ["time"] });
    if (!ended) return this.#close();
    if (!this.#time.paused) this.player.send("pause");
    this.#show();
  }

  async #show() {
    const next = await Promise.race([this.#next, nothingAfter(NEXT_WAIT_MS)]);
    if (!this.#ended || this.#nameWinner) return;
    const ways = endWays({ again: () => this.#again(), next, pages: this.pages });
    const card = this.place.element;
    this.#nameWinner = fillEndCard(card, { ways, next, onClose: () => this.#close() });
    this.#nameWinner(winnerName(this.#time, this.#players));
    this.place.show(true);
    card.querySelector(".button").focus();
  }

  #close() {
    this.#nameWinner = null;
    this.place.show(false);
  }

  #again() {
    this.#close();
    this.player.send("seek", { seconds: 0 });
    this.player.send("play");
  }
}

/**
 * Adds the card to the player. `pages`: the ways to other pages, {label, href} each; `findNext`:
 * gives the replay to offer next, {id, href, map, size, durationS}, or null, and is asked once,
 * shortly before the end.
 */
export const mountEndCard = (player, { pages = [], findNext = async () => null } = {}) =>
  new EndCard(player, { pages, findNext });
