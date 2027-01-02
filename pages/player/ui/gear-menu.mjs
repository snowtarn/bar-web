// The gear menu: speed, sound, following a player's camera, what the picture shows, the graph's
// metric, sharing, then the advanced section. markMenu(ctx) after a change shows what is on.

import { remember } from "../../shared/settings-store.mjs";
import { element, tagEvent, tagTracked } from "../../ui/dom.mjs";
import { cursorChoices } from "../cursors/wiring.mjs";
import { sharedRangeSettings } from "../features/range-settings.mjs";
import { advancedSection, markAdvanced } from "./advanced.mjs";
import { SPEEDS } from "./bar-model.mjs";
import { NO_FOG } from "./camera-fog-model.mjs";
import { followList, markCameraFogMenu } from "./camera-fog-wiring.mjs";
import { markMetricChoices, metricChoices } from "./graph/wiring.mjs";
import { iconSizeSlider, markIconSize } from "./icon-size.mjs";
import { updatePlayers } from "./player-wiring.mjs";
import { rangeMenu } from "./range-menu-model.mjs";
import { isOn, SETTINGS } from "./settings.mjs";

function choice(text, title, onclick) {
  return element("button", { type: "button", textContent: text, title, onclick });
}

const VOLUMES = [
  { channel: "master", text: "Volume", title: "All sound" },
  { channel: "effects", text: "Effects", title: "Weapons, explosions and units" },
];

function slider(sound, { channel, text, title }) {
  const input = element("input", {
    type: "range",
    min: "0",
    max: "100",
    step: "1",
    value: String(Math.round(sound.volume(channel) * 100)),
    title,
    className: "volume-level menu-level",
  });
  tagEvent(input, "volume", { channel, read: "value", as: "level" });
  input.setAttribute("aria-label", text);
  const shown = element("span", { className: "volume-value", textContent: `${input.value}%` });
  input.addEventListener("input", () => {
    shown.textContent = `${input.value}%`;
    sound.setVolume(channel, Number(input.value) / 100);
  });
  return element("label", { className: "slider" }, [
    element("span", { className: "volume-name", textContent: text }),
    input,
    shown,
  ]);
}

const SOUND_SWITCHES = [
  { name: "musicOn", label: "Music", title: "BAR's music, chosen by how the battle goes" },
  { name: "effectsOn", label: "Sound effects", title: "Weapons, explosions and units" },
];

function soundSwitches(sound) {
  if (!sound.isOn) return [];
  const buttons = SOUND_SWITCHES.map(({ name, label, title }) => {
    const button = choice(label, title, () => sound.setOn(name, !sound.isOn(name)));
    button.dataset.switch = name;
    return tagEvent(button, "setting", { item: name, read: "on" });
  });
  return [element("div", { className: "choices sound-switches" }, buttons)];
}

function soundChoices(sound) {
  return element("div", { className: "sliders" }, [
    ...soundSwitches(sound),
    ...VOLUMES.map((volume) => slider(sound, volume)),
  ]);
}

function section(title, children) {
  return [
    element("h3", { textContent: title }),
    element("div", { className: "choices" }, children),
  ];
}

function frameRateChoice(ctx, choice) {
  const button = choice("Show frame rate", "Frame rate and frame time on the page", () => {
    ctx.setOverlay(!ctx.overlay.shown);
    markMenu(ctx);
  });
  return tagEvent(button, "setting", { item: "frame_rate", read: "on" });
}

const frameRate = (ctx) => (ctx.frameRateButton ? [ctx.frameRateButton] : []);

function settingToggle(name, choice, { on, set }) {
  const { label, hint, item } = SETTINGS[name].toggle;
  const button = choice(label, hint, () => {
    const next = !on();
    set(next);
    remember(name, next ? "1" : "0");
    button.classList.toggle("on", next);
  });
  button.classList.toggle("on", on());
  return tagEvent(button, "setting", { item, read: "on" });
}

function ordersChoice(ctx, choice) {
  if (!ctx.viewer) return [];
  const { viewer } = ctx;
  const set = (on) => {
    viewer.showOrders = on;
  };
  return [settingToggle("orders", choice, { on: () => viewer.showOrders, set })];
}

// Each ally team in its first player's colour.
export function teamColourChoices(viewer, params, choice) {
  if (!viewer?.setOneColourPerAllyTeam) return [];
  let shown = isOn("teamcolours", params);
  const set = (on) => {
    shown = on;
    viewer.setOneColourPerAllyTeam(on);
  };
  return [settingToggle("teamcolours", choice, { on: () => shown, set })];
}

// Not on a phone, whose picture the bar would cover, nor on a large screen, which always has it.
export function keepBarChoice(ctx, choice) {
  if (ctx.layout !== "laptop") return [];
  return [settingToggle("keepbar", choice, { on: () => ctx.keepBar, set: ctx.setKeepBar })];
}

// Not where BAR's own top bar shows them (player-wiring.mjs leavePlayersToBar).
export function resourcesChoice(ctx, choice) {
  if (!ctx.playerView || ctx.playerView.view.hidden) return [];
  const set = (on) => {
    ctx.resources.on = on;
    updatePlayers(ctx);
  };
  return [settingToggle("resources", choice, { on: () => ctx.resources.on, set })];
}

// The groups of marks that are not the statistics' own (graph/own-marks.mjs).
function markGroups(ctx, choice) {
  const buttons = (ctx.marks?.groups ?? []).map((group) => {
    const title = `Marks on the timeline: ${group.label}`;
    const button = choice(group.label, title, () => ctx.marks.toggle(group));
    button.dataset.marks = group.id;
    button.classList.toggle("on", ctx.marks.isOn(group));
    button.setAttribute("aria-pressed", String(ctx.marks.isOn(group)));
    return button;
  });
  return buttons.length > 0 ? section("Marks", buttons) : [];
}

function extras(ctx, choice) {
  const buttons = ctx.extras?.menuChoices(choice) ?? [];
  return buttons.length > 0 ? section("More", buttons) : [];
}

const ALL_RANGES = { fog: true, metalSpots: true };

function rangeChoices(ctx, choice) {
  const settings = sharedRangeSettings();
  ctx.rangeButtons = new Map(
    settings.toggles
      .filter((t) => rangeMenu([t], { ...ALL_RANGES, engineData: ctx.engineData }).length > 0)
      .map((t) => {
        const button = choice(t.label, t.title, () => settings.set(t.name, !settings.isOn(t.name)));
        settings.onChange((name, on) => {
          if (name === t.name) button.classList.toggle("on", on);
          if (name === "metalspots") markRangeChoices(ctx);
        });
        button.classList.toggle("on", settings.isOn(t.name));
        button.dataset.range = t.name;
        return [t.name, button];
      }),
  );
  markRangeChoices(ctx);
  return [...ctx.rangeButtons.values()];
}

function markRangeChoices(ctx) {
  if (!ctx.rangeButtons) return;
  const settings = sharedRangeSettings();
  const state = {
    fog: (ctx.wantedView ?? NO_FOG) !== NO_FOG,
    metalSpots: settings.isOn("metalspots"),
    engineData: ctx.engineData,
  };
  const shown = new Map(rangeMenu(settings.toggles, state).map((t) => [t.name, t]));
  for (const [name, button] of ctx.rangeButtons) {
    const entry = shown.get(name);
    button.hidden = !entry;
    if (!entry) continue;
    if (button.textContent !== entry.label) button.textContent = entry.label;
    button.title = entry.title;
  }
}

export function fillMenu(menu, ctx) {
  const { transport, settings } = ctx;
  const speeds = SPEEDS.map((s) => {
    const b = choice(`×${s}`, `Play at ${s} times speed`, () => {
      // Until the source reports it, the speed asked for last counts.
      const pick = ctx.speedToggle.choose(s, ctx.wantedSpeed ?? transport.speed());
      ctx.wantedSpeed = pick.undo ? pick.before : s;
      transport.setPlayback(ctx.wantedSpeed, false);
      markMenu(ctx);
    });
    b.dataset.speed = String(s);
    return tagTracked(b, "speed");
  });
  ctx.speedButtons = speeds;
  const fog = tagTracked(
    choice("Fog of war", "A team's view (on) or everything (off)", () => ctx.toggleFog()),
    "fog",
  );
  ctx.fogButton = fog;
  const follow = followList(ctx);
  const spoilers = choice(
    "Show spoilers",
    "Unit counts per team over time, and chat ahead of the play head",
    () => {
      settings.spoilers = !settings.spoilers;
      spoilers.classList.toggle("on", settings.spoilers);
      ctx.bar.setSpoilers(settings.spoilers);
    },
  );
  tagEvent(spoilers, "setting", { item: "spoilers", read: "on" });
  const rotate = choice("Two-finger turn", "Turning two fingers turns the camera", () => {
    settings.rotate = !settings.rotate;
    rotate.classList.toggle("on", settings.rotate);
    if (ctx.touch) ctx.touch.rotates = settings.rotate;
  });
  tagEvent(rotate, "setting", { item: "rotate", read: "on" });
  spoilers.classList.toggle("on", settings.spoilers);
  rotate.classList.toggle("on", settings.rotate);
  ctx.spoilersButton = spoilers;
  const share = tagEvent(
    choice("Share this moment", "A link that starts at this time", () => {
      ctx.bar.closeMenu();
      ctx.shareNow();
    }),
    "share",
    { via: "menu" },
  );
  const shareChoices = tagEvent(
    choice("Choose where the link starts…", "A link that starts at another time", () =>
      ctx.shareMenu.set(true, "menu"),
    ),
    "panel",
    { item: "share", open: true },
  );
  const feedback = choice("Send feedback…", "Report a bug or ask for something", () => {
    ctx.bar.closeMenu();
    ctx.feedback.set(true);
  });
  feedback.dataset.action = "feedback";
  tagEvent(feedback, "feedback", { step: "open", kind: "none" });
  ctx.metricButtons = metricChoices(ctx, choice);
  const howTo = ctx.help
    ? [
        tagEvent(
          choice("How to use", "Moving, selecting, the bar and the views", () => {
            ctx.bar.closeMenu();
            ctx.help.show();
          }),
          "button",
          { item: "help" },
        ),
      ]
    : [];
  const about = tagEvent(
    choice("About", "The graph, its marks and the keyboard shortcuts", () => {
      ctx.bar.closeMenu();
      ctx.bar.panel.showLegend();
    }),
    "button",
    { item: "graph_info" },
  );
  const connection = ctx.connection
    ? [
        tagTracked(
          choice("Connection", "Link speed, buffer size and errors", () =>
            ctx.connection.view.toggle(),
          ),
          "panel",
        ),
      ]
    : [];
  ctx.frameRateButton = ctx.overlay ? frameRateChoice(ctx, choice) : null;
  ctx.iconSize = iconSizeSlider(ctx.viewer);
  menu.replaceChildren(
    ...section("Speed", speeds),
    ...(ctx.sound ? section("Sound", [soundChoices(ctx.sound)]) : []),
    ...section("Follow", [follow]),
    ...section("Show", [
      fog,
      ...ordersChoice(ctx, choice),
      ...(ctx.viewer ? rangeChoices(ctx, choice) : []),
      ...cursorChoices(ctx.cursorView, choice),
      ...teamColourChoices(ctx.viewer, new URLSearchParams(location.search), choice),
      spoilers,
      ...resourcesChoice(ctx, choice),
      ...keepBarChoice(ctx, choice),
      ...(touchScreen() ? [rotate] : []), // fingers only
      ...frameRate(ctx),
      ...connection,
    ]),
    ...(ctx.iconSize ? [ctx.iconSize] : []),
    ...(ctx.metricButtons.length > 0 ? section("Graph", ctx.metricButtons) : []),
    ...markGroups(ctx, choice),
    ...extras(ctx, choice),
    ...(ctx.embedded
      ? section("Help", [...howTo, about])
      : section("Share", [share, shareChoices, feedback, ...howTo, about])),
    ...advancedSection(ctx, { choice, section }),
  );
  markMenu(ctx);
}

export function markMenu(ctx) {
  if (ctx.wantedSpeed === ctx.transport.speed()) ctx.wantedSpeed = null;
  const speed = ctx.wantedSpeed ?? ctx.transport.speed();
  for (const b of ctx.speedButtons ?? [])
    b.classList.toggle("on", Number(b.dataset.speed) === speed);
  markMetricChoices(ctx.metricButtons ?? [], ctx.bar.metric);
  markCameraFogMenu(ctx);
  markRangeChoices(ctx);
  markAdvanced(ctx);
  markVolumes(ctx);
  if (ctx.iconSize) markIconSize(ctx.iconSize, ctx.viewer);
}

// The bar's slider sets the sound too.
function markVolumes(ctx) {
  if (!ctx.sound) return;
  for (const button of ctx.bar.ui.menu.querySelectorAll("button[data-switch]")) {
    const on = ctx.sound.isOn(button.dataset.switch);
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", String(on));
  }
  const effects = ctx.bar.ui.menu.querySelector('input.volume-level[data-event-channel="effects"]');
  if (effects && ctx.sound.isOn) effects.disabled = !ctx.sound.isOn("effectsOn");
  for (const input of ctx.bar.ui.menu.querySelectorAll("input.volume-level")) {
    const value = String(Math.round(ctx.sound.volume(input.dataset.eventChannel) * 100));
    if (input === document.activeElement || input.value === value) continue;
    input.value = value;
    input.nextElementSibling.textContent = `${value}%`;
  }
}

// Any pointer, so a touch laptop counts.
const touchScreen = () => matchMedia("(any-pointer: coarse)").matches;
