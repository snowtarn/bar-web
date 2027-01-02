// What the end card says, of what the player tells (the topics "time" and "players").

import { clock } from "../../../ui/clock.mjs";

const NEAR_END_S = 30;

/** Whether the recording ends within NEAR_END_S at the speed it plays. */
export const nearEnd = ({ seconds, length, speed }) => length - seconds <= NEAR_END_S * speed;

/** Who won: a lone player by name, more players as their team. Null when it is not told. */
export function winnerName({ winner }, { players }) {
  if (winner === null) return null;
  const side = players.filter((p) => p.side === winner);
  return (side.length === 1 && side[0].startName) || `Team ${winner + 1}`;
}

/** What the next replay is, in a line: "Next: Isidis crack 1.1, 1v1, 7:41". */
export function nextLine({ map, size, durationS }) {
  return `Next: ${[map, size, clock(durationS, 1)].filter(Boolean).join(", ")}`;
}

/** The card's buttons: `again` is run, the others lead somewhere. `pages`: {label, href} each. */
export function endWays({ again, next = null, pages = [] }) {
  return [
    { label: "Watch again", run: again },
    ...(next ? [{ label: "Next replay", href: next.href, opens: next.id }] : []),
    ...pages,
  ];
}
