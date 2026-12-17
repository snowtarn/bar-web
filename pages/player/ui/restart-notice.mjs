// The engine viewer's answer to a seek backwards: the engine cannot go back, so the page offers
// to simulate the replay again from the beginning, and only does it when asked.

import { clock } from "../../ui/clock.mjs";
import { element, tagEvent } from "../../ui/dom.mjs";

export function restartText(frame) {
  return (
    `Going back to ${clock(frame)} restarts the replay from the beginning: ` +
    "the engine cannot rewind, so it simulates the game again up to that time."
  );
}

export function mountRestartNotice(root, { restart }) {
  const text = element("p");
  const go = tagEvent(element("button", { type: "button", className: "restart" }), "button", {
    item: "restart",
  });
  const stay = tagEvent(
    element("button", { type: "button", className: "stay", textContent: "Stay here" }),
    "button",
    { item: "stay" },
  );
  const box = element("div", { id: "restart", className: "ui", hidden: true, role: "dialog" }, [
    text,
    element("div", { className: "actions" }, [go, stay]),
  ]);
  root.append(box);
  const state = { frame: null };
  const close = () => {
    state.frame = null;
    box.hidden = true;
  };
  go.addEventListener("click", () => {
    const frame = state.frame;
    close();
    if (frame !== null) restart(frame);
  });
  stay.addEventListener("click", close);
  return {
    ask(frame) {
      state.frame = frame;
      text.textContent = restartText(frame);
      go.textContent = `Restart and go to ${clock(frame)}`;
      box.hidden = false;
    },
    close,
    get frame() {
      return state.frame;
    },
  };
}
