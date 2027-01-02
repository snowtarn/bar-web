// The player overview in the top right corner: a row per ally team and per team with BAR's
// stacked energy and metal bars; a tap expands a row. Rows are made once and updated in place.
// The page applies the actions by the toggle rule (interface.mjs).

import { element } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";
import { amount } from "../viewer/hud-model.mjs";
import { comparesTeams, incomeSmoother, splitOf } from "./income-split.mjs";
import { commanderCounts, resourcePlayer } from "./player-view-model.mjs";
import { mountResources } from "./resource-view.mjs";

function bars() {
  const energy = element("i", { className: "energy" }, [element("b")]);
  const metal = element("i", { className: "metal" }, [element("b")]);
  return element("span", { className: "bars" }, [energy, metal]);
}

// Names the bars and the numbers of every row below it.
function barLegend() {
  const kind = (name, text) => element("span", { className: name }, [text]);
  return element("div", { className: "legend" }, [
    "Stored",
    kind("energy", "Energy"),
    kind("metal", "Metal"),
    kind("income", "Income"),
  ]);
}

function setBars(box, metal, energy) {
  const [e, m] = box.children;
  e.firstChild.style.width = `${(energy.fill * 100).toFixed(1)}%`;
  m.firstChild.style.width = `${(metal.fill * 100).toFixed(1)}%`;
  e.title = `Energy ${amount(energy.current)} / ${amount(energy.storage)}`;
  m.title = `Metal ${amount(metal.current)} / ${amount(metal.storage)}`;
}

function flows(kind) {
  return element("span", { className: `flow ${kind}` });
}

function button(text, title, onclick, children = []) {
  return element(
    "button",
    { type: "button", title, onclick },
    text ? [text, ...children] : children,
  );
}

function allyHead(group, actions) {
  const head = element("button", {
    type: "button",
    className: "ally-head",
    title: "See the game as this team sees it (again: everything)",
    dataset: { ally: String(group.allyTeam), tracked: "fog" },
  });
  const label = element("span", { className: "label" }, [group.label, icon("eye", 12)]);
  head.append(label, bars());
  head.addEventListener("click", () => actions.view(group.allyTeam));
  return head;
}

function teamRow(row, actions) {
  const li = element("div", {
    className: "player",
    role: "button",
    tabIndex: 0,
    title: "Details (again: close)",
    dataset: { team: String(row.team), tracked: "player_row" },
  });
  li.append(
    element("span", {
      className: "num",
      textContent: String(row.number),
      style: `background: ${row.colour}; color: ${row.ink}`,
      dataset: { number: String(row.number) },
    }),
    element("span", {
      className: "name",
      textContent: row.ai ? `${row.name} (AI)` : row.name,
      style: `--team: ${row.colour}`,
    }),
    bars(),
    flows("metal"),
    flows("energy"),
  );
  li.addEventListener("click", () => actions.expand(row.team));
  li.addEventListener("keydown", (e) => {
    if (e.key === "Enter") actions.expand(row.team);
  });
  return li;
}

function markFollowed(row, followed) {
  if (row.classList.contains("followed") === followed) return;
  row.classList.toggle("followed", followed);
  const num = row.firstChild;
  num.replaceChildren(followed ? icon("camera", 13) : num.dataset.number);
  num.title = followed ? "Following this player's camera" : "";
}

function detailLine(kind, label) {
  return element("div", { className: `line ${kind}` }, [
    element("span", { className: "k", textContent: label }),
    element("span", { className: "v" }),
    element("span", { className: "in" }),
    element("span", { className: "out" }),
  ]);
}

function details(row, actions) {
  const camera = button("", "", () => actions.camera(row));
  camera.className = "camera";
  camera.dataset.tracked = "follow";
  const view = button("", "", () => actions.view(row.allyTeam));
  view.className = "their-view";
  view.dataset.tracked = "fog";
  return element("div", { className: "more", dataset: { team: String(row.team) } }, [
    detailLine("metal", "M"),
    detailLine("energy", "E"),
    element("div", { className: "line units" }),
    element("div", { className: "actions" }, [camera, view]),
  ]);
}

function fillLine(line, r) {
  const [, v, inc, out] = line.children;
  v.textContent = `${amount(r.current)} / ${amount(r.storage)}`;
  inc.textContent = `+${amount(r.income)}`;
  out.textContent = `−${amount(r.expense)}`;
}

function fillDetails(more, row, state, viewing) {
  const [metal, energy, units, actions] = more.children;
  fillLine(metal, row.metal);
  fillLine(energy, row.energy);
  const parts = [];
  if (row.units !== null) parts.push(`${row.units} units`);
  if (row.killed !== null) parts.push(`${row.killed} killed`);
  if (row.lost !== null) parts.push(`${row.lost} lost`);
  if (row.dead) parts.push("out");
  units.textContent = parts.join(" · ");
  const [camera, view] = actions.children;
  const following = row.cameraPlayer !== null && state.followed === row.cameraPlayer;
  const label = row.cameraPlayer === null ? "No camera" : following ? "Following" : "Camera";
  camera.replaceChildren(icon("camera", 14), label);
  camera.disabled = row.cameraPlayer === null;
  camera.classList.toggle("on", following);
  camera.title =
    row.cameraPlayer === null
      ? "This replay has no camera of this player"
      : following
        ? "Stop following (the camera stays where it is)"
        : "Watch through this player's camera (with their team's fog, if a fog is on)";
  view.replaceChildren(icon("eye", 14), "Their fog");
  view.classList.toggle("on", viewing);
  view.title = viewing ? "Fog of war off (everything shown)" : "See the game as this team sees it";
}

// Marked so that it shows while the view is collapsed.
function markHandle(handle, on) {
  if (handle.classList.contains("on") !== on) handle.classList.toggle("on", on);
}

// The ally teams' shares of all income, null where they are not compared.
function teamSplits(overview, state, smooth) {
  const incomes = smooth(overview, state.frame);
  if (!comparesTeams(overview, state.shown)) return null;
  const [metal, energy] = ["metal", "energy"].map((resource) => splitOf(incomes, resource));
  return metal || energy ? { metal, energy } : null;
}

function structureKey(overview, state) {
  const groups = overview.allyTeams.map(
    (g) => `${g.allyTeam}:${g.rows.map((r) => `${r.team}/${r.name}/${r.colour}`).join(",")}`,
  );
  return `${groups.join("|")}#${state.expanded}#${overview.spectators.join(",")}`;
}

export function mountPlayerView(root, actions) {
  const handle = element("button", {
    type: "button",
    className: "handle",
    title: "Players",
    dataset: { panel: "players" },
  });
  handle.append(icon("players", 16));
  const fog = element("button", { type: "button", className: "fog", dataset: { tracked: "fog" } });
  fog.addEventListener("click", () => actions.fog());
  const head = element("div", { className: "head" }, [
    element("span", { className: "title", textContent: "Players" }),
    fog,
    handle,
  ]);
  const body = element("div", { className: "body" });
  const view = element("div", { id: "players", className: "ui view" }, [head, barLegend(), body]);
  root.append(view);
  const resources = mountResources(root, view);
  const smooth = incomeSmoother();
  const state = { key: "", rows: new Map(), heads: new Map(), more: null, expanded: null };

  const rebuild = (overview, s) => {
    state.rows.clear();
    state.heads.clear();
    state.more = null;
    const parts = [];
    for (const g of overview.allyTeams) {
      const h = allyHead(g, actions);
      state.heads.set(g.allyTeam, h);
      parts.push(h);
      for (const r of g.rows) {
        const row = teamRow(r, actions);
        state.rows.set(r.team, row);
        parts.push(row);
        if (r.team === s.expanded) {
          state.more = details(r, actions);
          row.classList.add("expanded");
          parts.push(state.more);
        }
      }
    }
    if (overview.spectators.length > 0)
      parts.push(
        element("div", {
          className: "spectators",
          textContent: `Spectators: ${overview.spectators.join(", ")}`,
        }),
      );
    body.replaceChildren(...parts);
  };

  const fill = (overview, s) => {
    for (const g of overview.allyTeams) {
      const h = state.heads.get(g.allyTeam);
      setBars(h.lastChild, g.metal, g.energy);
      h.classList.toggle("on", g.viewing);
      h.classList.toggle("dead", g.dead);
      for (const r of g.rows) {
        const row = state.rows.get(r.team);
        const [, , box, metal, energy] = row.children;
        setBars(box, r.metal, r.energy);
        metal.textContent = `+${amount(r.metal.income)}`;
        energy.textContent = `+${amount(r.energy.income)}`;
        row.classList.toggle("dead", r.dead);
        markFollowed(row, r.cameraPlayer !== null && r.cameraPlayer === s.followed);
        if (r.team === s.expanded && state.more) fillDetails(state.more, r, s, g.viewing);
      }
    }
    const viewing = overview.allyTeams.find((g) => g.viewing);
    markHandle(handle, Boolean(viewing) || s.followed !== null);
    const label = viewing ? `Fog: ${viewing.label}` : "Fog: off";
    if (fog.textContent !== label) fog.replaceChildren(icon("eye", 14), label);
    fog.classList.toggle("on", Boolean(viewing));
    fog.title = viewing
      ? `Fog of war: as ${viewing.label} sees the game (tap: off, everything shown)`
      : "Fog of war off: everything shown (tap: a team's fog)";
  };

  return {
    view,
    handle,
    stop: resources.stop,
    update(overview, s) {
      const row = view.hidden ? null : resourcePlayer(overview, s);
      const splits = view.hidden ? null : teamSplits(overview, s, smooth);
      // Choosing a team's fog gives the counters a side even in free camera.
      const side = row?.allyTeam ?? overview.allyTeams.find((group) => group.viewing)?.allyTeam;
      const counts =
        !view.hidden && s.shown && side !== undefined && s.viewer?.units
          ? commanderCounts(overview, side, s.viewer)
          : null;
      resources.update(row, splits, s.wind, counts);
      const key = structureKey(overview, s);
      if (key !== state.key) {
        state.key = key;
        rebuild(overview, s);
      }
      fill(overview, s);
      // Scrolled after filling, once its numbers are in.
      if (s.expanded !== state.expanded) {
        state.expanded = s.expanded;
        state.more?.scrollIntoView({ block: "nearest" });
      }
    },
  };
}
