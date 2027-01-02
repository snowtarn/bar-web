// Where a part of the interface draws (host.mjs): an element of its own at a place of the screen
// that the interface keeps for it. What else is there makes room.
//   column   the left column, or the sheet on an upright phone: one at a time, the chat's too
//   top      a strip at the top, between the minimap and the players, for one part
//   card     a dialog in the middle, over all else

import { element, setFlag } from "../../ui/dom.mjs";

const GAP = 8; // CSS px (--gap)

// Where the strip at the top ends, for what is under it, 0 while it is hidden.
function noteTop(bottom) {
  document.documentElement.style.setProperty("--resources-bottom", `${bottom}px`);
}

const CARD = { className: "problem-card over", role: "dialog" };
const COLUMN = { className: "ui view part-column", role: "region", hidden: true };

export class Places {
  #columns = new Set();
  #strip = null;
  #sizes = null; // of what the strip at the top is between, and its own

  constructor(root, ctx) {
    Object.assign(this, { root, ctx });
  }

  /** {element, show(on)}; `onClose`: another took the place. */
  make(where, id, options = {}) {
    if (where === "column") return this.#column(id, options);
    if (where === "top") return this.#top(id);
    if (where === "card") return this.#card(id, options);
    throw new Error(`there is no place ${where}`);
  }

  #column(id, { label, onClose = () => {} }) {
    const view = element("div", { id, ariaLabel: label, ...COLUMN });
    this.root.append(view);
    const place = {
      element: view,
      onClose,
      show: (on) => {
        if (on) this.ctx.chat.set(false);
        if (on) this.closeColumn(place);
        view.hidden = !on;
        setFlag("column-open", this.#open() !== undefined);
      },
    };
    this.#columns.add(place);
    return place;
  }

  // In the page only while it is shown: what looks for a card finds only one that is there.
  #card(id, { label }) {
    const card = element("section", { id, ariaLabel: label, ...CARD });
    return { element: card, show: (on) => (on ? this.root.append(card) : card.remove()) };
  }

  #top(id) {
    const strip = element("div", { id, className: "ui", hidden: true });
    this.root.append(strip);
    const players = this.ctx.playerView.view;
    // The list of players can collapse to its handle, and the strip can grow. What lies below
    // keeps clear of it (ui/interface.css, connection.css).
    this.#sizes = new ResizeObserver((entries) => {
      for (const {
        target,
        borderBoxSize: [size],
      } of entries) {
        if (target === players)
          strip.style.right = `calc(var(--safe-r) + 2 * var(--gap) + ${size.inlineSize}px)`;
        else noteTop(size.blockSize > 0 ? strip.getBoundingClientRect().bottom + GAP : 0);
      }
    });
    this.#sizes.observe(players);
    this.#sizes.observe(strip);
    this.#strip = strip;
    return {
      element: strip,
      show: (on) => {
        strip.hidden = !on;
      },
    };
  }

  stop() {
    this.#sizes?.disconnect();
    this.#strip?.remove();
    noteTop(0);
  }

  #open() {
    return [...this.#columns].find((place) => !place.element.hidden);
  }

  /** The chat or `next` takes the left column. */
  closeColumn(next = null) {
    const open = this.#open();
    if (open && open !== next) open.onClose();
  }
}
