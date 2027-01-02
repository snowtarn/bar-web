// Buttons beside the interface's own, each at one of two spots: "bar" (after the chat's, as far as
// there is room) or "menu" (in the gear menu, with their labels).
//   buttons: [{id, label, icon, spot}]

import { element } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";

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

export class ExtraButtons {
  /** `after`: the bar's button they follow. */
  constructor(after, onPress) {
    Object.assign(this, { after, onPress, inBar: [], inMenu: [] });
  }

  /** In place of those before. The menu has to be filled again. */
  set(buttons) {
    const { bar, menu } = bySpot(buttons);
    for (const button of this.inBar) button.remove();
    this.inBar = bar.map((b) => barButton(b, () => this.onPress(b.id)));
    this.after.after(...this.inBar);
    this.inMenu = menu;
  }

  menuChoices(choice) {
    return this.inMenu.map(({ id, label }) => choice(label, label, () => this.onPress(id)));
  }
}
