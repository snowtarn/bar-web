// The phone's bar at the right edge, within the right thumb's reach. It holds the touch controls
// BAR's panels would make too small to hit.

import { element } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";
import { barEnd } from "./phone-bar-model.mjs";

const FIT_MS = 250;

// Follows the build menu, which comes and goes with the selection. Returns its stop.
function keepClear(bar, pictures) {
  const fit = () => {
    const end = barEnd(pictures(), bar.getBoundingClientRect());
    bar.style.bottom = end === null ? "" : `calc(100% - ${end}px)`;
  };
  const timer = setInterval(fit, FIT_MS);
  return () => clearInterval(timer);
}

export function mountPhoneBar(root, { open, players, chat, pictures }) {
  const button = element(
    "button",
    { type: "button", className: "phone-menu-button", ariaLabel: "Menu", onclick: open },
    [icon("menu", 24)],
  );
  const who = element(
    "button",
    { type: "button", className: "phone-menu-button", ariaLabel: "Players", onclick: players },
    [icon("players", 24)],
  );
  const talk = element(
    "button",
    { type: "button", className: "phone-menu-button", ariaLabel: "Chat", onclick: chat },
    [icon("chat", 24)],
  );
  const body = element("div", { className: "phone-body" });
  const top = element("div", { className: "phone-top" }, [talk, who, button]);
  const bar = element("div", { className: "phone-bar" }, [top, body]);
  root.append(bar);
  const stopFitting = keepClear(bar, pictures);
  return {
    body,
    unread(on) {
      talk.classList.toggle("unread", on);
    },
    stop() {
      stopFitting();
      bar.remove();
    },
  };
}
