// What the resource bars show of the chosen player, from what the player tells
// (docs/embedding.md): their row, and its figures in words. Plain values.

import { amount } from "../../../ui/amount.mjs";

const stockOf = (row, name) => ({
  current: row[name],
  storage: row[`${name}Storage`],
  income: row[`${name}Income`],
  expense: row[`${name}Expense`],
});

// The followed player's economy, or else that of the one whose details are open; null where neither
// viewer nor link chose, so that no one's numbers are taken for another's. Who is out or hidden by
// the fog has none.
function chosenEconomy({ view, players, economy }, asked) {
  const of = (number) => economy.players.find((row) => row.player === number);
  if (view.player !== null) return of(view.player);
  const isOut = players.players.find((p) => p.player === view.chosen)?.out;
  return of(view.chosen) ?? (asked && !isOut ? economy.players[0] : undefined);
}

/**
 * The player the bars show: {name, side, colour, metal, energy}, or null. `asked`: the first one until
 * one is chosen.
 */
export function chosenRow(told, { asked = false } = {}) {
  const row = chosenEconomy(told, asked);
  if (!row) return null;
  const { name, colour } = told.players.players.find((p) => p.player === row.player);
  const { side } = row;
  return { name, side, colour, metal: stockOf(row, "metal"), energy: stockOf(row, "energy") };
}

/**
 * The commanders alive on the side of the player shown, or else of the chosen fog, and on all
 * others: {allies, enemies}. Null where no side is chosen or nobody counted.
 */
export function commandersFor({ view, game }, row) {
  const own = game.sides.find(({ side }) => side === (row?.side ?? view.side));
  return own ? { allies: own.commanders, enemies: game.commanders - own.commanders } : null;
}

/** How full a store is, from 0 to 1. */
export const fillOf = ({ current, storage }) =>
  storage > 0 ? Math.min(1, Math.max(0, current / storage)) : 0;

// Keep four-digit storage capacities and small differences in early-game rates visible.
const stored = (n) => (n < 9999.5 ? `${Math.round(n)}` : amount(n));
const rate = (n) => (n < 99.95 ? n.toFixed(1) : amount(n));

// The amount stored takes its capacity's width, so that a digit more or less moves nothing.
const FIGURE_SPACE = "\u2007";
function storedOf(current, storage) {
  const capacity = stored(storage);
  return `${stored(current).padStart(capacity.length, FIGURE_SPACE)} / ${capacity}`;
}

// Without "-0.0": a loss too small to show has no sign of its own.
function netOf(income, expense) {
  const size = rate(Math.abs(income - expense));
  return `${income < expense && size !== "0.0" ? "−" : "+"}${size}`;
}

export function resourceFigures({ current, storage, income, expense }) {
  return {
    net: netOf(income, expense),
    stored: storedOf(current, storage),
    income: `+${rate(income)}/s`,
    expense: `−${rate(expense)}/s`,
  };
}
