// Maps a BAR lobby room's AIs, given as kind and profile, to the skirmish's opponent keys and back.
// Ref: tools/bar-net page lobby

import { engineAiOf, OPPONENTS } from "../skirmish/teams.mjs";

export const opponentsOf = (ais) => OPPONENTS.filter((o) => ais.includes(o.ai)).map((o) => o.key);

// None for an unknown profile, or for BARb before the autohost names its profile.
const opponentOfAi = ({ ai, profile }) =>
  OPPONENTS.find((o) => o.ai === ai && o.profile === profile)?.key;

function withOpponent(member) {
  if (member.kind !== "ai") return member;
  const opponent = opponentOfAi(member);
  return opponent ? { ...member, opponent } : member;
}

// `ais`: the AI kinds the site runs.
export function withOpponents(room, ais) {
  if (!room) return room;
  return { ...room, ais: opponentsOf(ais), members: room.members.map(withOpponent) };
}

export function lobbyRequest(request) {
  if ((request.kind !== "add-ai" && request.kind !== "set-ai") || request.ai === undefined)
    return request;
  return { ...request, ...engineAiOf(request.ai) };
}
