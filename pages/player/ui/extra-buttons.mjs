// Buttons beside the interface's own, each at one of two spots: "bar" (after the chat's, as far as
// there is room) or "menu" (in the gear menu, with their labels). Each owner has buttons of its own:
// the page around the player, or a part of the interface (player/parts/).
//   buttons: [{id, label, icon, spot, on}]   on: shown as pressed

import { element } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";
import { PAGE } from "./graph/own-marks.mjs";
import { KeyedRows } from "./keyed-rows.mjs";

export const MOST_IN_BAR = 3;
const MOST_LETTERS = 9; // under an icon in a phone's bar

/** What fits under a phone's button. */
export const shortLabel = (label) =>
  label.length > MOST_LETTERS ? `${label.slice(0, MOST_LETTERS - 1).trimEnd()}…` : label;

/** The buttons of each spot: what the bar has no room for goes to the menu. */
export function bySpot(buttons) {
  const wanted = buttons.filter((b) => b.spot === "bar");
  const bar = wanted.slice(0, MOST_IN_BAR);
  return { bar, menu: buttons.filter((b) => !bar.includes(b)) };
}

function barButton({ label, icon: name }, onclick) {
  const props = { type: "button", className: "extra", title: label, onclick };
  const button = element("button", { ...props, dataset: { label: shortLabel(label) } }, [
    icon(name, 18),
  ]);
  button.setAttribute("aria-label", label);
  return button;
}

// `on` is null for a button that is not one to switch.
function showPressed(button, { on }) {
  button.classList.toggle("on", on === true);
  if (typeof on === "boolean") button.setAttribute("aria-pressed", String(on));
}

// One with another label or icon is another button. One that only changes its state stays, with
// the focus it has.
const lookOf = ({ owner, id, label, icon: name }) => JSON.stringify([owner, id, label, name]);

export class ExtraButtons {
  #of = new Map(); // owner -> its buttons
  #bar;
  #inBar = [];
  #menu = [];

  /** `after`: the bar's button they follow. `onPress(id, owner)`. */
  constructor(after, onPress) {
    Object.assign(this, { after, onPress });
    this.#bar = new KeyedRows(
      { make: (b) => barButton(b, () => onPress(b.id, b.owner)), update: showPressed },
      lookOf,
    );
  }

  /** In place of the owner's before. True if the menu has to be filled again. */
  set(buttons, owner = PAGE) {
    this.#of.set(
      owner,
      buttons.map((b) => ({ ...b, owner })),
    );
    const { bar, menu } = bySpot([...this.#of.values()].flat());
    this.#fillBar(bar);
    const changed = JSON.stringify(menu) !== JSON.stringify(this.#menu);
    this.#menu = menu;
    return changed;
  }

  #fillBar(buttons) {
    const { handles, changed } = this.#bar.update(buttons);
    if (!changed) return;
    for (const button of this.#inBar) if (!handles.includes(button)) button.remove();
    this.after.after(...handles);
    this.after.parentElement.classList.toggle("with-extra", handles.length > 0);
    this.#inBar = handles;
  }

  menuChoices(choice) {
    return this.#menu.map((b) => {
      const button = choice(b.label, b.label, () => this.onPress(b.id, b.owner));
      showPressed(button, b);
      return button;
    });
  }
}
