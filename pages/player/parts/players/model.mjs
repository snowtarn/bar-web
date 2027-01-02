// What the list of players shows, from what the player tells (docs/embedding.md): a group per side,
// a row per player. Plain values.

import { fillOf, stockOf } from "../../../ui/stock.mjs";

const LIGHT = 0.55;

/** What is written in on a player's colour, "#rrggbb": black on light ones, white on dark ones. */
export function inkOn(colour) {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b > LIGHT ? "#000" : "#fff";
}

const filled = (stock) => ({ ...stock, fill: fillOf(stock) });

function rowOf(player, economy, index, view) {
  const { units, killed, lost } = economy;
  return {
    player: player.player,
    side: player.side,
    number: index + 1,
    name: player.ai ? `${player.name} (AI)` : player.name,
    colour: player.colour,
    ink: inkOn(player.colour),
    out: player.out,
    camera: player.camera,
    followed: player.player === view.player,
    metal: filled(stockOf(economy, "metal")),
    energy: filled(stockOf(economy, "energy")),
    ...{ units, killed, lost },
  };
}

// What the header's bars show of all its players.
function sumOf(stocks) {
  const sum = (key) => stocks.reduce((total, stock) => total + stock[key], 0);
  return filled({ current: sum("current"), storage: sum("storage") });
}

function sideOf(side, rows, view) {
  return {
    side,
    label: `Team ${side + 1}`,
    viewing: side === view.side,
    out: rows.every((row) => row.out),
    metal: sumOf(rows.map((row) => row.metal)),
    energy: sumOf(rows.map((row) => row.energy)),
    rows,
  };
}

/**
 * {sides, spectators, chosen, following}: the sides in their order, the players numbered through.
 * `chosen`: whose details are open. `following`: somebody's camera is followed.
 */
export function listOf({ view, players, economy }) {
  const numbers = new Map(
    [...economy.players, ...economy.outOrHidden].map((row) => [row.player, row]),
  );
  const rows = players.players.map((p, i) => rowOf(p, numbers.get(p.player), i, view));
  const sides = [...new Set(rows.map((row) => row.side))];
  return {
    sides: sides.map((side) =>
      sideOf(
        side,
        rows.filter((row) => row.side === side),
        view,
      ),
    ),
    spectators: players.spectators.map(({ name }) => name),
    chosen: view.chosen,
    following: view.player !== null,
  };
}
