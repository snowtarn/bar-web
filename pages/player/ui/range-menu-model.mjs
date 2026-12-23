// The gear menu's range toggles and their names. The replayer's viewer is a spectator: with no
// team's fog every defence is "enemy" (sideOf), so "Own defence" would do nothing.

const WITH_FOG = {
  defencerange: {
    label: "Other teams' defence",
    title: "Weapon range of the defences of the teams not shown",
  },
  allydefence: {
    label: "Shown team's defence",
    title: "Weapon range of the defences of the team whose view is shown",
  },
};

const WITHOUT_FOG = {
  defencerange: { label: "Defence", title: "Weapon range of every team's defences" },
};

// `engineData`: the page can ask the running game (features/game-data.mjs).
const inMenu = (t, engineData) => (!t.engineOnly || engineData === true) && t.menu !== false;

function shown(t, { fog, metalSpots }) {
  if (t.name === "allydefence") return fog;
  if (t.name === "metalvalues") return metalSpots;
  return true;
}

export function rangeMenu(toggles, state) {
  return toggles
    .filter((t) => inMenu(t, state.engineData) && shown(t, state))
    .map((t) => ({ ...t, ...(state.fog ? WITH_FOG : WITHOUT_FOG)[t.name] }))
    .map(({ name, label, title }) => ({ name, label, title }));
}
