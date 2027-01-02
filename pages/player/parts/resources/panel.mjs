// The resource bars, a part of the interface (parts/host.mjs): the chosen player's metal and energy
// and how the sides share all income, the wind and the commanders alive, at the top of the picture.

import { toldTopics } from "../../../ui/told-topics.mjs";
import { comparesSides, incomeSmoother, sidesOf, splitOf } from "./income-split.mjs";
import { chosenRow, commandersFor } from "./model.mjs";
import { mountResourceView } from "./view.mjs";

const TOPICS = ["view", "players", "economy", "game"];

// The sides' shares of all income, null where they are not compared.
function splitsOf(incomes) {
  const [metal, energy] = ["metal", "energy"].map((resource) => splitOf(incomes, resource));
  return metal || energy ? { metal, energy } : null;
}

class ResourceBars {
  #smooth = incomeSmoother();
  #tell;

  /** `asked`: the first player's bars are shown until one is chosen. */
  constructor(player, { asked }) {
    Object.assign(this, { asked, place: player.place("top") });
    this.view = mountResourceView(this.place.element);
    this.#tell = toldTopics(player, TOPICS, (told) => this.#draw(told));
  }

  show(on) {
    this.#tell(on);
    if (!on) this.place.show(false);
  }

  #draw(told) {
    const row = chosenRow(told, { asked: this.asked });
    const splits = this.#splits(told);
    const commanders = commandersFor(told, row);
    this.view.update({ row, splits, wind: told.game.wind, commanders });
    this.place.show([row, splits, commanders].some((shown) => shown !== null));
  }

  #splits({ view, players, economy }) {
    const sides = sidesOf(players.players, economy.players);
    if (comparesSides(sides, view)) return splitsOf(this.#smooth(sides, economy.seconds));
    this.#smooth = incomeSmoother(); // what a side's fog left out is no income to go on from
    return null;
  }
}

/** Adds the bars to the player: {show(on)}, off until then. */
export const mountResourceBars = (player, options) => new ResourceBars(player, options);
