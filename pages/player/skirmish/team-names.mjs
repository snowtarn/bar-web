// Who plays which team of a skirmish setup, by team number: the player, then the AIs, then a
// room's friends.

// Without a comma, which parts the names in a list of players.
function aiName({ ai, profile }) {
  return profile ? `${ai} ${profile.replaceAll("_", " ")}` : ai;
}

// An AI that plays the player's team is named in their place.
export function teamNames({ ais, friends = [], playerAi, playerName }) {
  const numbered = (slot, i) => (ais.length > 1 ? `${aiName(slot)} ${i + 1}` : aiName(slot));
  const player = playerAi ? aiName(playerAi) : playerName;
  return [player, ...ais.map(numbered), ...friends.map((friend) => friend.name)];
}

const othersOf = ({ ais, friends = [] }) => [...ais, ...friends];

export const allyTeamsOf = (setup) => [0, ...othersOf(setup).map((other) => other.allyTeam)];

export const factionsOf = (setup) => [setup.faction, ...othersOf(setup).map((o) => o.faction)];

// "2v2", "1v1v1v1".
export function shapeOf(setup) {
  const sizes = [];
  for (const allyTeam of allyTeamsOf(setup)) sizes[allyTeam] = (sizes[allyTeam] ?? 0) + 1;
  return sizes.join("v");
}

export function isDuel(setup) {
  const others = othersOf(setup);
  return others.length === 1 && others[0].allyTeam === 1;
}
