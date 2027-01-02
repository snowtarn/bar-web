// The list of players as it is drawn: a row per side and per player with BAR's stacked energy and
// metal bars; a tap expands a row. Rows are made once and updated in place.

import { amount } from "../../../ui/amount.mjs";
import { DomWriter, element } from "../../../ui/dom.mjs";
import { icon } from "../../../ui/icons.mjs";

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

// By the toggle rule: the same side's again goes back to what was before.
const toggleFog = ({ side }, send) => send("fog", { side, toggle: true });

function setBars(writer, box, metal, energy) {
  const [e, m] = box.children;
  writer.style(e.firstChild, "width", `${(energy.fill * 100).toFixed(1)}%`);
  writer.style(m.firstChild, "width", `${(metal.fill * 100).toFixed(1)}%`);
  writer.title(e, `Energy ${amount(energy.current)} / ${amount(energy.storage)}`);
  writer.title(m, `Metal ${amount(metal.current)} / ${amount(metal.storage)}`);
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

function sideHead(group, send) {
  const head = element("button", {
    type: "button",
    className: "ally-head",
    title: "See the game as this team sees it (again: everything)",
    dataset: { ally: String(group.side), tracked: "fog" },
  });
  const label = element("span", { className: "label" }, [group.label, icon("eye", 12)]);
  head.append(label, bars());
  head.addEventListener("click", () => toggleFog(group, send));
  return head;
}

function playerRow(row, toggleDetails) {
  const li = element("div", {
    className: "player",
    role: "button",
    tabIndex: 0,
    title: "Details (again: close)",
    dataset: { team: String(row.player), tracked: "player_row" },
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
      textContent: row.name,
      style: `--team: ${row.colour}`,
    }),
    bars(),
    flows("metal"),
    flows("energy"),
  );
  li.addEventListener("click", () => toggleDetails(row));
  li.addEventListener("keydown", (e) => {
    if (e.key === "Enter") toggleDetails(row);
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

function details(row, send) {
  const camera = button("", "", () => send("follow", { player: row.player, toggle: true }));
  camera.className = "camera";
  camera.dataset.tracked = "follow";
  const view = button("", "", () => toggleFog(row, send), [icon("eye", 14), "Their fog"]);
  view.className = "their-view";
  view.dataset.tracked = "fog";
  return element("div", { className: "more", dataset: { team: String(row.player) } }, [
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

function fillDetails(more, row, viewing) {
  const [metal, energy, units, actions] = more.children;
  fillLine(metal, row.metal);
  fillLine(energy, row.energy);
  const parts = [];
  if (row.units !== null) parts.push(`${row.units} units`);
  if (row.killed !== null) parts.push(`${row.killed} killed`);
  if (row.lost !== null) parts.push(`${row.lost} lost`);
  if (row.out) parts.push("out");
  units.textContent = parts.join(" · ");
  const [camera, view] = actions.children;
  const label = !row.camera ? "No camera" : row.followed ? "Following" : "Camera";
  if (camera.textContent !== label) camera.replaceChildren(icon("camera", 14), label);
  camera.disabled = !row.camera;
  camera.classList.toggle("on", row.followed);
  camera.title = !row.camera
    ? "This replay has no camera of this player"
    : row.followed
      ? "Stop following (the camera stays where it is)"
      : "Watch through this player's camera (with their team's fog, if a fog is on)";
  view.classList.toggle("on", viewing);
  view.title = viewing ? "Fog of war off (everything shown)" : "See the game as this team sees it";
}

// Marked so that it shows while the view is collapsed.
function markHandle(handle, on) {
  if (handle.classList.contains("on") !== on) handle.classList.toggle("on", on);
}

// What the rows are made of: with another they are made anew.
function structureKey({ sides, chosen, spectators }) {
  const groups = sides.map(
    (g) => `${g.side}:${g.rows.map((r) => `${r.player}/${r.name}/${r.colour}`).join(",")}`,
  );
  return `${groups.join("|")}#${chosen}#${spectators.join(",")}`;
}

/**
 * Draws the list into a place's `element` and puts its `handle` in the head: {update(listOf)}.
 * `send(type, fields)`: to the player.
 */
export function mountListView({ element: view, handle }, send) {
  const fog = element("button", { type: "button", className: "fog", dataset: { tracked: "fog" } });
  fog.addEventListener("click", () => send("fog", { toggle: true }));
  const head = element("div", { className: "head" }, [
    element("span", { className: "title", textContent: "Players" }),
    fog,
    handle,
  ]);
  const body = element("div", { className: "body" });
  view.append(head, barLegend(), body);
  const writer = new DomWriter();
  const state = { key: "", rows: new Map(), heads: new Map(), more: null, chosen: null };
  const toggleDetails = ({ player }) =>
    send("choose", { player: player === state.chosen ? null : player });

  const rebuild = (list) => {
    state.rows.clear();
    state.heads.clear();
    state.more = null;
    const parts = [];
    for (const g of list.sides) {
      const h = sideHead(g, send);
      state.heads.set(g.side, h);
      parts.push(h);
      for (const r of g.rows) {
        const row = playerRow(r, toggleDetails);
        state.rows.set(r.player, row);
        parts.push(row);
        if (r.player === list.chosen) {
          state.more = details(r, send);
          row.classList.add("expanded");
          parts.push(state.more);
        }
      }
    }
    if (list.spectators.length > 0)
      parts.push(
        element("div", {
          className: "spectators",
          textContent: `Spectators: ${list.spectators.join(", ")}`,
        }),
      );
    body.replaceChildren(...parts);
  };

  const fill = (list) => {
    for (const g of list.sides) {
      const h = state.heads.get(g.side);
      setBars(writer, h.lastChild, g.metal, g.energy);
      h.classList.toggle("on", g.viewing);
      h.classList.toggle("dead", g.out);
      for (const r of g.rows) {
        const row = state.rows.get(r.player);
        const [, , box, metal, energy] = row.children;
        setBars(writer, box, r.metal, r.energy);
        writer.text(metal, `+${amount(r.metal.income)}`);
        writer.text(energy, `+${amount(r.energy.income)}`);
        row.classList.toggle("dead", r.out);
        markFollowed(row, r.followed);
        if (r.player === list.chosen) fillDetails(state.more, r, g.viewing);
      }
    }
    const viewing = list.sides.find((g) => g.viewing);
    markHandle(handle, Boolean(viewing) || list.following);
    const label = viewing ? `Fog: ${viewing.label}` : "Fog: off";
    if (fog.textContent !== label) fog.replaceChildren(icon("eye", 14), label);
    fog.classList.toggle("on", Boolean(viewing));
    fog.title = viewing
      ? `Fog of war: as ${viewing.label} sees the game (tap: off, everything shown)`
      : "Fog of war off: everything shown (tap: a team's fog)";
  };

  return {
    update(list) {
      const key = structureKey(list);
      if (key !== state.key) {
        state.key = key;
        rebuild(list);
      }
      fill(list);
      // Scrolled after filling, once its numbers are in.
      if (list.chosen !== state.chosen) {
        state.chosen = list.chosen;
        state.more?.scrollIntoView({ block: "nearest" });
      }
    },
  };
}
