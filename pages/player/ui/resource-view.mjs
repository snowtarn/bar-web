// The strip at the top centre: the chosen player's metal and energy in one slim line, their
// details on hover or after a tap, and under it how the ally teams share all income
// (income-split.mjs). It shares the player overview's snapshot and update clock.
import { DomWriter, element } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";
import { resourceFigures } from "./player-view-model.mjs";

const GAP = 8; // CSS px (--gap)

const span = (className, textContent = "") => element("span", { className, textContent });

// One resource's part of a line: its letter, as in the player overview, then `children`.
const cell = (kind, children) =>
  element("span", { className: `cell ${kind}` }, [
    span("letter", kind[0].toUpperCase()),
    ...children,
  ]);

function stockCell(kind, writer) {
  const fill = span("gauge-fill");
  const net = span("net");
  return {
    view: cell(kind, [element("span", { className: "gauge" }, [fill]), net]),
    update(stock, figures) {
      writer.style(fill, "width", `${(stock.fill * 100).toFixed(1)}%`);
      writer.text(net, figures.net);
      net.classList.toggle("out", stock.income < stock.expense);
    },
  };
}

function detailCell(kind, writer) {
  const [stored, income, expense] = [span("stored"), span("in"), span("out")];
  return {
    view: element("span", { className: `detail ${kind}` }, [stored, income, expense]),
    update(_stock, figures) {
      writer.text(stored, figures.stored);
      writer.text(income, figures.income);
      writer.text(expense, figures.expense);
    },
  };
}

// The line is a button, as a finger cannot hover.
function chosenPlayer(writer) {
  const owner = span("owner");
  const name = span("name");
  const metal = [stockCell("metal", writer), detailCell("metal", writer)];
  const energy = [stockCell("energy", writer), detailCell("energy", writer)];
  const line = element("button", { type: "button", className: "chosen" }, [
    owner,
    metal[0].view,
    energy[0].view,
  ]);
  const details = element("div", { className: "details" }, [name, metal[1].view, energy[1].view]);
  line.setAttribute("aria-expanded", "false");
  line.addEventListener("click", () => {
    line.setAttribute("aria-expanded", String(line.getAttribute("aria-expanded") === "false"));
  });
  const fill = (cells, stock) => {
    const figures = resourceFigures(stock);
    for (const c of cells) c.update(stock, figures);
  };
  return {
    line,
    details,
    update(row) {
      line.hidden = details.hidden = row === null;
      if (!row) return;
      writer.text(owner, row.name);
      writer.text(name, row.name);
      writer.style(owner, "borderColor", row.colour);
      fill(metal, row.metal);
      fill(energy, row.energy);
    },
  };
}

function segmentView({ colour, share }) {
  const view = span("segment");
  view.style.background = colour;
  view.style.flexGrow = String(share);
  return view;
}

function figureView({ text, leads, colour }) {
  const view = span(leads ? "figure leads" : "figure", text);
  view.style.borderColor = colour;
  return view;
}

const spoken = (kind, { segments }) =>
  `${kind} income: ${segments.map((s) => `${s.label} ${Math.round(s.share * 100)}%`).join(", ")}`;

// What of a split can be seen to change.
const keyOf = ({ segments }) => segments.map((s) => `${s.colour} ${s.share.toFixed(3)}`).join();

function splitCell(kind) {
  const line = element("span", { className: "gauge" });
  const view = cell(kind, [line]);
  view.setAttribute("role", "img");
  let drawn = "";
  return {
    view,
    update(split) {
      view.style.visibility = split ? "" : "hidden";
      if (!split || drawn === keyOf(split)) return;
      drawn = keyOf(split);
      line.replaceChildren(...split.segments.map(segmentView));
      const figures = split.figures.map(figureView);
      view.replaceChildren(view.firstChild, ...figures.slice(0, -1), line, figures.at(-1));
      view.setAttribute("aria-label", spoken(kind, split));
    },
  };
}

function teamComparison() {
  const metal = splitCell("metal");
  const energy = splitCell("energy");
  const view = element("div", { className: "teams" }, [
    span("title", "Team income"),
    metal.view,
    energy.view,
  ]);
  return {
    view,
    update(splits) {
      view.hidden = splits === null;
      if (!splits) return;
      metal.update(splits.metal);
      energy.update(splits.energy);
    },
  };
}

function matchStats(writer) {
  const speed = span("speed");
  const allies = span("allies");
  const enemies = span("enemies");
  allies.title = "Allied commanders";
  enemies.title = "Enemy commanders";
  const wind = element("span", { className: "wind", title: "Wind speed" }, [
    icon("wind"),
    span("label", "Wind"),
    speed,
  ]);
  const commanders = element("span", { className: "commanders", title: "Living commanders" }, [
    icon("commander"),
    span("label", "Com"),
    allies,
    enemies,
  ]);
  const view = element("div", { className: "match-stats" }, [wind, commanders]);
  return {
    view,
    update(value, counts) {
      wind.hidden = !Number.isFinite(value);
      commanders.hidden = !counts;
      view.hidden = wind.hidden && commanders.hidden;
      if (!wind.hidden) writer.text(speed, value.toFixed(1));
      if (!counts) return;
      writer.text(allies, String(counts.allies));
      enemies.hidden = counts.enemies === null;
      writer.text(enemies, enemies.hidden ? "" : String(counts.enemies));
    },
  };
}

// Where the strip ends, for what is under it, 0 while it is hidden.
function noteBottom(bottom) {
  document.documentElement.style.setProperty("--resources-bottom", `${bottom}px`);
}

export function mountResources(root, players) {
  const writer = new DomWriter();
  const chosen = chosenPlayer(writer);
  const stats = matchStats(writer);
  const teams = teamComparison();
  const bar = element("div", { className: "view meters" }, [
    chosen.line,
    teams.view,
    stats.view,
    chosen.details,
  ]);
  const view = element("div", { id: "resources", className: "ui", hidden: true }, [bar]);
  root.append(view);

  // The list can collapse to its handle and the details can open. What lies below the strip keeps
  // clear of it (interface.css, connection.css).
  const layout = new ResizeObserver((entries) => {
    for (const {
      target,
      borderBoxSize: [size],
    } of entries) {
      if (target === players)
        view.style.right = `calc(var(--safe-r) + 2 * var(--gap) + ${size.inlineSize}px)`;
      else noteBottom(size.blockSize > 0 ? bar.getBoundingClientRect().bottom + GAP : 0);
    }
  });
  layout.observe(players);
  layout.observe(bar);
  return {
    stop() {
      layout.disconnect();
      noteBottom(0);
      view.remove();
    },
    // row: the chosen player's (resourcePlayer) or null; splits: {metal, energy} or null.
    update(row, splits, wind, counts) {
      view.hidden = row === null && splits === null;
      chosen.update(row);
      teams.update(splits);
      stats.update(wind, counts);
    },
  };
}
