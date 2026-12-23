// The Play card before a game, with a Skirmish tab shown as a room of one and a Scenarios tab.
// Picking who can join beyond "me" opens a room by link with these choices at once.

import { browserStorage } from "../../shared/storage.mjs";
import { element } from "../../ui/dom.mjs";
import { trackUiReady } from "../../usage/track.mjs";
import { checkName } from "../spectate/name-check.mjs";
import { keepName, keptName } from "../spectate/player-name.mjs";
import { startAdvice } from "../spectate/room-model.mjs";
import { mountSoloRoom } from "../spectate/room-panel.mjs";
import { field, presetRow, WHO_OPTIONS } from "./card-rows.mjs";
import { NO_SCENARIO } from "./choices.mjs";
import { sideMissing } from "./scenario.mjs";
import { listedScenarios, scenarioInfo } from "./scenario-catalog.mjs";
import { choicesOfRoom, roomOfChoices, SOLO_NAME, soloLobby } from "./solo-lobby.mjs";
import { DEFAULT_TEAMS, FACTION_CHOICES, factionLabel, OPPONENTS } from "./teams.mjs";

const FACTION_OPTIONS = FACTION_CHOICES.map((value) => ({ value, label: factionLabel(value) }));
const SKIRMISH = "skirmish";
const SCENARIOS_TAB = "scenarios";

function scenarioOptions(scenarios, linked) {
  return listedScenarios(scenarios, linked).map((id) => {
    const info = scenarioInfo(scenarios[id]);
    return { value: id, label: info.title, note: info.facts };
  });
}

export function runnableChoices(choices, barb) {
  const cannot = ({ ai }) => !barb && OPPONENTS.find((o) => o.key === ai)?.ai === "BARb";
  if (!choices.teams.some(cannot)) return choices;
  const teams = choices.teams.map((s) => (cannot(s) ? { ...s, ai: DEFAULT_TEAMS[0].ai } : s));
  return { ...choices, teams };
}

export const offeredAis = (barb) =>
  OPPONENTS.filter((o) => barb || o.ai !== "BARb").map((o) => o.key);

function tabs(modes, current, onPick) {
  const buttons = modes.map(({ value, label }) => {
    const button = element("button", { type: "button", className: "tab", textContent: label });
    button.setAttribute("role", "tab");
    button.addEventListener("click", () => onPick(value));
    return { value, button };
  });
  const show = (mode) => {
    for (const b of buttons) b.button.setAttribute("aria-selected", String(b.value === mode));
  };
  show(current);
  const bar = element(
    "div",
    { className: "tabs", role: "tablist" },
    buttons.map((b) => b.button),
  );
  return { bar, show };
}

// `scenarios` may be a promise: the card draws at once and the tab fills in later. Resolves with
// the choices on Start.
export function askSetup(
  root,
  initial,
  { scenarios = {}, barb = false, thumbs = "", openRoom = null } = {},
) {
  const choices = runnableChoices(initial, barb);
  let loaded = null;
  const scenario = () => loaded?.[choices.scenario];
  return new Promise((resolve) => {
    const start = element("button", {
      type: "button",
      className: "button primary",
      textContent: "Start",
    });
    const summary = element("p", { className: "scenario-summary" });
    const hint = element("p", { className: "fit-hint" });
    const missing = (value) => sideMissing(scenario(), value);
    const you = field("You play", FACTION_OPTIONS, choices, "faction", { unavailable: missing });
    const join = { who: "me" };
    const whoPick = field("Who can join", WHO_OPTIONS, join, "who", {}, (who) => {
      if (who !== "me") openRoom(chosen(), who === "anyone");
    });
    const roomPanel = element("div", { id: "room-chat", className: "card-room" });
    const storage = browserStorage();
    const lobby = soloLobby(roomOfChoices(choices, keptName(storage) ?? SOLO_NAME), {
      ais: offeredAis(barb),
      checkName: (name) => checkName(name, location.href),
      onRename: (name) => keepName(storage, name),
      onChange: () => {
        room.update();
        refresh();
      },
    });
    const presets = presetRow((key) => lobby.fill(key));
    const room = mountSoloRoom(roomPanel, lobby, { thumbs, underMap: [presets] });
    const scenarioPick = element("div", { className: "scenario-pick" });
    let mode = choices.scenario === NO_SCENARIO ? SKIRMISH : SCENARIOS_TAB;
    const skirmishPane = element("div", { className: "pane skirmish-pane" }, [
      roomPanel,
      whoPick.element,
    ]);
    const scenarioPane = element("div", { className: "pane scenario-pane" }, [
      you.element,
      scenarioPick,
      summary,
    ]);
    function fit() {
      const advice = mode === SKIRMISH ? startAdvice(lobby.room(), null) : null;
      const ready = mode === SCENARIOS_TAB ? !!scenario() : advice.enabled;
      start.disabled = !ready;
      if (ready) trackUiReady();
      hint.textContent = mode === SKIRMISH ? (ready ? lobby.note() : advice.reason) : "";
      hint.classList.toggle("problem", !ready);
      hint.classList.toggle("changed", ready && hint.textContent !== ""); // the map moved
    }
    const refresh = () => {
      if (missing(choices.faction)) {
        choices.faction = "random";
        you.show("random");
      }
      you.refresh();
      skirmishPane.hidden = mode !== SKIRMISH;
      whoPick.element.hidden = !openRoom;
      scenarioPane.hidden = mode !== SCENARIOS_TAB;
      summary.textContent =
        scenario()?.summary ?? (loaded ? "Pick a scenario." : "Loading the scenarios…");
      tab.show(mode);
      fit();
    };
    const tab = tabs(
      [
        { value: SKIRMISH, label: "Skirmish" },
        { value: SCENARIOS_TAB, label: "Scenarios" },
      ],
      mode,
      (value) => {
        mode = value;
        if (mode === SKIRMISH) choices.scenario = NO_SCENARIO;
        refresh();
      },
    );
    // with no scenarios the tab bar hides, the header keeps its height
    Promise.resolve(scenarios).then((all) => {
      loaded = all;
      tab.bar.hidden = Object.keys(all).length === 0;
      const options = scenarioOptions(all, choices.scenario);
      const picked = field("Scenario", options, choices, "scenario", {}, refresh);
      scenarioPick.replaceChildren(picked.element);
      refresh();
      picked.reveal(choices.scenario); // a direct link's may be far down
    });
    const card = element("section", { className: "problem-card over setup-card" }, [
      element("header", {}, [element("h2", { textContent: "Play" }), tab.bar]),
      element("div", { className: "setup-body" }, [skirmishPane, scenarioPane]),
      element("div", { className: "actions" }, [hint, start]),
    ]);
    room.update();
    refresh();
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Game setup");
    const chosen = () => (mode === SKIRMISH ? choicesOfRoom(lobby.state()) : choices);
    start.addEventListener("click", () => {
      card.remove();
      resolve(chosen());
    });
    root.append(card);
    start.focus({ preventScroll: true });
  });
}
