// Firefox opens its own menu on Shift and right click, BAR's queued order, and the page cannot
// stop it. Only an about:config preference can, so the first such press shows once how.

import { remember, stored } from "../../shared/settings-store.mjs";
import { element } from "../../ui/dom.mjs";

export const HINT_KEY = "shift-menu-hint";
const FIREFOX_PREF = "dom.event.contextmenu.shift_suppresses_event";

export function opensMenuOnShift(userAgent = "") {
  return /\bFirefox\//.test(userAgent);
}

const isShiftRightPress = (e) => e.button === 2 && e.shiftKey;

export function shiftMenuHint({ userAgent, storage }) {
  let due = opensMenuOnShift(userAgent) && stored(HINT_KEY, storage) === null;
  return {
    press(e) {
      if (!due || !isShiftRightPress(e)) return false;
      due = false;
      remember(HINT_KEY, "shown", storage);
      return true;
    },
  };
}

function hintBox() {
  const ok = element("button", {
    type: "button",
    className: "shift-hint-ok",
    textContent: "Got it",
  });
  const box = element(
    "div",
    { id: "shift-menu-hint", className: "ui", hidden: true, role: "dialog" },
    [
      element("p", {
        textContent:
          "Firefox opens its own menu when you hold Shift and right click, so queued orders can get lost.",
      }),
      element("p", {}, [
        "To give Shift and right click to the game, open about:config in a new tab, search for ",
        element("code", { textContent: FIREFOX_PREF }),
        " and set it to false.",
      ]),
      element("div", { className: "shift-hint-actions" }, [ok]),
    ],
  );
  ok.addEventListener("click", () => {
    box.hidden = true;
  });
  return box;
}

export function mountShiftMenuHint(
  root,
  { doc = root.ownerDocument ?? document, userAgent = navigator.userAgent, storage } = {},
) {
  const hint = shiftMenuHint({ userAgent, storage });
  const box = hintBox();
  root.append(box);
  const press = (e) => {
    if (hint.press(e)) box.hidden = false;
  };
  doc.addEventListener("pointerdown", press, { capture: true });
  return () => {
    doc.removeEventListener("pointerdown", press, { capture: true });
    box.remove();
  };
}
