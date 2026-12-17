// Play's skirmish setup as a room of one, following the rules of rooms by link. Play's choices
// go in and come out, so the address, stored choices and game records stay as they are.

import {
  allyNumbers,
  createRoom,
  ownerChanged,
  ROOM_AIS,
  renamed,
  statusOf,
  viewOf,
  withFittingMap,
} from "../spectate/link-room.mjs";
import { NO_SCENARIO } from "./choices.mjs";
import { MAPS } from "./maps.mjs";
import { factionLabel, TEAM_PRESETS } from "./teams.mjs";

export const SOLO_NAME = "Player"; // the setup's player name
const SOLO_ID = "play";

const mapOfKey = (key) => MAPS.find((m) => m.key === key) ?? MAPS[0];
const host = (state) => state.members.find((m) => m.peer === 0);

function withSlot(state, { team, ai, faction }) {
  const added = ownerChanged(state, { kind: "add-ai", ai, ally: team }, ROOM_AIS);
  const { name } = added.members.at(-1);
  return ownerChanged(added, { kind: "set-ai", name, faction: factionLabel(faction) }, ROOM_AIS);
}

export function roomOfChoices(choices, name = SOLO_NAME) {
  const room = createRoom(SOLO_ID, name, mapOfKey(choices.map).name);
  const ours = statusOf(room, name, { faction: factionLabel(choices.faction) });
  return choices.teams.reduce(withSlot, ours);
}

export function choicesOfRoom(state) {
  const numbers = allyNumbers(state.members);
  return {
    faction: host(state).faction.toLowerCase(),
    map: MAPS.find((m) => m.name === state.map.name).key,
    scenario: NO_SCENARIO,
    teams: state.members
      .filter((m) => m.kind === "ai")
      .map((m) => ({
        team: numbers.get(m.ally),
        ai: m.opponent,
        faction: m.faction.toLowerCase(),
      })),
  };
}

// Each new AI copies the one the room had in its place, so a preset keeps the difficulties and
// factions picked.
export function filled(state, key) {
  const { teams } = TEAM_PRESETS.find((p) => p.key === key);
  const had = state.members.filter((m) => m.kind === "ai");
  const templateOf = (i) => {
    const ai = had[i] ?? had[0];
    return { ai: ai?.opponent ?? ROOM_AIS[0], faction: ai?.faction ?? "Cortex" };
  };
  const ours = host(state).ally;
  const alone = { ...state, members: state.members.filter((m) => m.kind !== "ai") };
  const otherTeam = (team) => (team === ours ? 0 : team); // the preset's 0 is ours
  return teams.reduce(
    (room, team, i) =>
      withSlot(room, { ...templateOf(i), team: team === 0 ? ours : otherTeam(team) }),
    alone,
  );
}

const soloView = (view) => ({
  ...view,
  solo: true,
  renamable: true,
  members: view.members.map(({ boss: _, ...m }) => m),
});

export function soloLobby(
  initial,
  { ais = ROOM_AIS, onChange = () => {}, checkName = async () => null, onRename = () => {} } = {},
) {
  let state = initial;
  let me = host(initial).name;
  let note = "";
  const update = (next, fit = {}) => {
    const fitted = withFittingMap(state, next, fit);
    note = fitted.said > next.said ? fitted.lines.at(-1).text : "";
    state = fitted;
    onChange();
  };
  return {
    room: () => soloView(viewOf(state, me, { owner: true, ais })),
    state: () => state,
    setStatus: async (status) => update(statusOf(state, me, status)),
    rename: async (next) => {
      const problem = await checkName(next);
      if (problem) throw new Error(problem);
      if (next === me) return;
      const after = renamed(state, 0, next);
      if (after === state) throw new Error("That name is an AI's here.");
      me = next;
      state = after;
      onRename(next);
      onChange();
    },
    change: async (request) => update(ownerChanged(state, request, ais)),
    fill: (key) => update(filled(state, key), { strict: true }), // on a map made for the preset
    // What the last change did besides itself, such as a map change, or "".
    note: () => note,
  };
}
