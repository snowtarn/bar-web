// Where a part of the interface draws (host.mjs): an element of its own at a place of the screen
// that the interface keeps for it. What else is there makes room.
//   column   the left column, or the sheet on an upright phone: one at a time, the chat's too

import { element, setFlag } from "../../ui/dom.mjs";

const COLUMN = { className: "ui view part-column", role: "region", hidden: true };

export class Places {
  #columns = new Set();

  constructor(root, ctx) {
    Object.assign(this, { root, ctx });
  }

  /** {element, show(on)}; `onClose`: another took the place. */
  make(where, id, options = {}) {
    if (where !== "column") throw new Error(`there is no place ${where}`);
    return this.#column(id, options);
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

  #open() {
    return [...this.#columns].find((place) => !place.element.hidden);
  }

  /** The chat or `next` takes the left column. */
  closeColumn(next = null) {
    const open = this.#open();
    if (open && open !== next) open.onClose();
  }
}
