// The phone's general menu: large setting switches, BAR's key help, the minimap and quitting.
// It replaces BAR's own Keys, Settings and Quit buttons, which are about 14 px.

import { element } from "../../ui/dom.mjs";
import { RANGE_TOGGLES } from "../features/range-settings.mjs";

export const PHONE_SWITCHES = [
  "attackrange",
  "defencerange",
  "allydefence",
  "sensorrange",
  "metalspots",
  "metalvalues",
];

// BAR's own settings window comes last, as it is laid out for a mouse.
export function settingRows(ranges) {
  const switches = RANGE_TOGGLES.filter((t) => PHONE_SWITCHES.includes(t.name)).map((t) => ({
    id: `switch:${t.name}`,
    label: t.label,
    on: ranges.isOn(t.name),
  }));
  return [...switches, { id: "bar-settings", label: "All of BAR's settings" }];
}

export function menuRows({ minimapOn, frameOn = false }) {
  return [
    { id: "pause", label: "Pause or resume" }, // a phone has no Pause key
    { id: "settings", label: "Settings" },
    { id: "keys", label: "Keys" },
    { id: "minimap", label: minimapOn ? "Hide the minimap" : "Show the minimap" },
    { id: "frame", label: frameOn ? "Hide the frame rate" : "Show the frame rate" },
    { id: "quit", label: "Quit the game" },
  ];
}

// Quit and settings are the menu's own rows. `send` goes to the UI bridge, `act` to the engine.
export function createMenuActions({
  send,
  act = () => {},
  minimap,
  frameInfo = null,
  ranges = null,
}) {
  const actions = {
    "bar-settings": () => send("toggle options"),
    keys: () => send("toggle keybinds"),
    pause: () => act("pause"), // toggles
    minimap: () => minimap?.show(!minimap.visible),
    frame: () => frameInfo?.toggle(),
  };
  return (id) => {
    if (id.startsWith("switch:")) {
      const name = id.slice("switch:".length);
      return ranges?.set(name, !ranges.isOn(name));
    }
    return actions[id]?.();
  };
}

const sheet = (children) => element("div", { className: "phone-sheet" }, children);
const button = (label, onclick, className = "") =>
  element("button", {
    type: "button",
    className: `phone-row ${className}`.trim(),
    textContent: label,
    onclick,
  });

const switchButton = (row, onclick) => {
  const b = button("", onclick, "phone-switch");
  b.setAttribute("aria-pressed", String(row.on));
  b.append(
    element("span", { textContent: row.label }),
    element("span", { className: "phone-switch-state", textContent: row.on ? "On" : "Off" }),
  );
  return b;
};

// Settings switches flip in place, other rows close the menu.
export function mountMenu(root, { rows, act, leave, settings = () => [], sliders = () => null }) {
  const list = element("div", { className: "phone-list" });
  const panel = sheet([list]);
  panel.hidden = true;
  const close = () => {
    panel.hidden = true;
  };
  const ask = () => {
    list.replaceChildren(
      element("p", { className: "phone-ask", textContent: "Leave the game?" }),
      button("Leave", leave, "danger"),
      button("Stay", () => show(), ""),
    );
  };
  const showSettings = () => {
    list.replaceChildren(
      ...settings().map((row) =>
        "on" in row
          ? switchButton(row, () => {
              act(row.id);
              showSettings();
            })
          : button(row.label, () => {
              act(row.id);
              close();
            }),
      ),
      ...[sliders()].filter(Boolean),
      button("Back", () => show(), "quiet"),
    );
  };
  const show = () => {
    list.replaceChildren(
      ...rows().map((row) =>
        button(row.label, () => {
          if (row.id === "quit") return ask();
          if (row.id === "settings") return showSettings();
          act(row.id);
          close();
        }),
      ),
      button("Close", close, "quiet"),
    );
  };
  panel.addEventListener("click", (e) => e.target === panel && close());
  root.append(panel);
  return {
    open() {
      show();
      panel.hidden = false;
    },
    close,
    stop: () => panel.remove(),
  };
}
