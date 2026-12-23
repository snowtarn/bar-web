// The room's people: a block per team edged in its colour, then the watchers. The owner gets a
// menu on each other row and + AI on each team.

import { element } from "../../ui/dom.mjs";
import { isPing } from "./ping-meter.mjs";
import { menuButton } from "./room-menu.mjs";
import {
  aiLabel,
  flagOf,
  memberActions,
  shownStatus,
  skillText,
  teamSize,
  teamsOf,
} from "./room-model.mjs";

// Ally teams' colours, as on the minimap's start boxes.
export const TEAM_COLOURS = [
  "#4aa3ff",
  "#ff9d4d",
  "#4cd37b",
  "#e66be0",
  "#f2d24a",
  "#37d4d0",
  "#a58bff",
  "#ff6b81",
];
export const teamColour = (ally) => TEAM_COLOURS[ally % TEAM_COLOURS.length];

// A ring fills with the percent downloaded, a dot means ready.
export function statusMark(status) {
  if (status.dot) return element("span", { className: "status dot", title: "Ready" });
  if (status.ring !== undefined) {
    const ring = element("span", { className: "ring" });
    ring.style.setProperty("--p", String(status.ring));
    return element("span", { className: "status files", title: "Downloading the game" }, [
      element("span", { textContent: `${status.ring}%` }),
      ring,
    ]);
  }
  return element("span", { className: "status", textContent: status.text });
}

function flag(member) {
  const text = flagOf(member.country);
  return text
    ? [element("span", { className: "flag", textContent: text, title: member.country })]
    : [];
}

function rank(member) {
  if (!member.rank) return [];
  return [
    element("span", {
      className: `rank r${member.rank}`,
      textContent: String(member.rank),
      title: `Rank ${member.rank}`,
    }),
  ];
}

export function factsOf(member) {
  const parts = [
    member.boss ? "host" : "",
    member.opponent ? `${aiLabel(member.opponent)} AI` : "",
    member.kind !== "spectator" ? (member.faction ?? "") : "",
    skillText(member.skill),
    isPing(member.ping) ? `ping ${member.ping} ms` : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

function rowMenu(member, room, change) {
  const actions = memberActions(room, member);
  if (actions.length === 0) return [];
  const items = actions.map(({ label, group, checked, request }) => ({
    label,
    group,
    checked,
    run: () => change(request),
  }));
  return [
    menuButton("⋮", items, { title: `${member.name}: move or remove`, className: "row-menu" }),
  ];
}

function row(member, room, change) {
  const me = member.name === room.me;
  const classes = [member.kind, me ? "me" : ""].filter(Boolean).join(" ");
  return element("li", { className: classes, dataset: { member: member.name } }, [
    ...flag(member),
    ...rank(member),
    element("span", { className: "who" }, [
      element("span", {
        className: "name",
        textContent: me ? `${member.name} (you)` : member.name,
      }),
      element("small", { className: "facts", textContent: factsOf(member) }),
    ]),
    statusMark(shownStatus(room, member)),
    ...rowMenu(member, room, change),
  ]);
}

function addAi(ally, room, change) {
  const items = (room.ais ?? []).map((ai) => ({
    label: aiLabel(ai),
    run: () => change({ kind: "add-ai", ai, ally }),
  }));
  return menuButton("+ AI", items, { title: `Add an AI to team ${ally + 1}`, className: "add-ai" });
}

function teamBlock(team, room, change, size) {
  const slots = size === null ? `${team.members.length}` : `${team.members.length}/${size}`;
  const head = element("div", { className: "team-head" }, [
    element("h3", { textContent: `Team ${team.ally + 1}` }),
    element("span", { className: "count", textContent: slots }),
    ...(room.owner && !room.running && room.ais?.length ? [addAi(team.ally, room, change)] : []),
  ]);
  const block = element("section", { className: "team", dataset: { ally: String(team.ally) } }, [
    head,
    element(
      "ul",
      {},
      team.members.map((m) => row(m, room, change)),
    ),
  ]);
  block.style.setProperty("--team", teamColour(team.ally));
  return block;
}

function watchersBlock(watchers, room) {
  return element("section", { className: "team watchers" }, [
    element("div", { className: "team-head" }, [
      element("h3", { textContent: "Watching" }),
      element("span", { className: "count", textContent: String(watchers.length) }),
    ]),
    element(
      "ul",
      {},
      watchers.map((m) => row(m, room, () => {})),
    ),
  ]);
}

// The rows' facts again, in place.
export function refreshFacts(container, room) {
  const members = new Map(room.members.map((m) => [m.name, m]));
  for (const row of container.querySelectorAll("li[data-member]")) {
    const facts = row.querySelector(".facts");
    const text = factsOf(members.get(row.dataset.member) ?? {});
    if (facts.textContent !== text) facts.textContent = text;
  }
}

export function renderTeams(container, room, { change = () => {} }) {
  const { teams, spectators } = teamsOf(room);
  const size = teamSize(room);
  const blocks = teams.map((team) => teamBlock(team, room, change, size));
  const watching = room.solo ? [] : [watchersBlock(spectators, room)];
  container.replaceChildren(...blocks, ...watching);
}
