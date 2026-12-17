// The phone's players sheet as data: you, your allies and the enemies.

export const GIFTS = Object.freeze([
  ["metal", 100],
  ["energy", 500],
]);

// `mine` is null before the list has you.
export function groupPlayers(players) {
  const mine = players.find((p) => p.mine) ?? null;
  const others = players.filter((p) => !p.mine);
  const allied = (p) => mine !== null && p.ally === mine.ally;
  return {
    mine,
    allies: others.filter(allied),
    enemies: others.filter((p) => !allied(p)),
  };
}

export const giftLine = (player, [resource, amount]) =>
  `shareto ${player.team} ${resource} ${amount}`;

export const nameOf = (p) => `${p.name}${p.ai ? " (AI)" : ""}${p.dead ? " (out)" : ""}`;
