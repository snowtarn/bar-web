// The phone's general menu: large setting switches, the minimap and quitting.
// It replaces BAR's own Settings and Quit buttons, which are about 14 px. BAR's page of keys is
// left out: a phone has none.

import { element } from "../../ui/dom.mjs";
import { RANGE_TOGGLES } from "../features/range-settings.mjs";
import { fullscreenLook } from "../ui/screen.mjs";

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

// `fullscreen` is null where the browser has none for a page (iPhone) or the page is an app.
export function menuRows({ minimapOn, frameOn = false, fullscreen = null }) {
  return [
    { id: "pause", label: "Pause or resume" }, // a phone has no Pause key
    { id: "settings", label: "Settings" },
    { id: "minimap", label: minimapOn ? "Hide the minimap" : "Show the minimap" },
    { id: "frame", label: frameOn ? "Hide the frame rate" : "Show the frame rate" },
    ...(fullscreen ? [{ id: "fullscreen", label: fullscreenLook(fullscreen.on).says }] : []),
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
  fullscreen = null,
}) {
  const actions = {
    "bar-settings": () => send("toggle options"),
    pause: () => act("pause"), // toggles
    minimap: () => minimap?.show(!minimap.visible),
    frame: () => frameInfo?.toggle(),
    fullscreen: () => fullscreen?.toggle(),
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
  let onRows = false; // the menu's own rows are shown, not a question or the settings
  const close = () => {
    panel.hidden = true;
  };
  const ask = () => {
    onRows = false;
    list.replaceChildren(
      element("p", { className: "phone-ask", textContent: "Leave the game?" }),
      button("Leave", leave, "danger"),
      button("Stay", close, ""),
    );
  };
  const showSettings = () => {
    onRows = false;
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
    onRows = true;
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
    // The rows' labels follow what changed outside the menu.
    refresh() {
      if (onRows && !panel.hidden) show();
    },
    stop: () => panel.remove(),
  };
}
