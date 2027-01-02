// The strip at the top centre: the chosen player's metal and energy in one slim line, their
// details on hover or after a tap, and under it how the ally teams share all income
// (income-split.mjs). Beside both the wind and the commanders still alive.
import { DomWriter, element } from "../../../ui/dom.mjs";
import { icon } from "../../../ui/icons.mjs";
import { fillOf } from "../../../ui/stock.mjs";
import { resourceFigures } from "./model.mjs";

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
      writer.style(fill, "width", `${(fillOf(stock) * 100).toFixed(1)}%`);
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

const titled = (className, title) => element("span", { className, title });

function windView(writer) {
  const speed = span("speed");
  const view = titled("wind", "Wind speed");
  view.append(icon("wind"), span("label", "Wind"), speed);
  return {
    view,
    update(wind) {
      view.hidden = wind === null;
      if (wind !== null) writer.text(speed, String(Math.round(wind)));
    },
  };
}

function commandersView(writer) {
  const allies = titled("allies", "Allied commanders");
  const enemies = titled("enemies", "Enemy commanders");
  const view = titled("commanders", "Living commanders");
  view.append(icon("commander"), span("label", "Com"), allies, enemies);
  return {
    view,
    update(counts) {
      view.hidden = counts === null;
      if (!counts) return;
      writer.text(allies, String(counts.allies));
      writer.text(enemies, String(counts.enemies));
    },
  };
}

function matchStats(writer) {
  const wind = windView(writer);
  const commanders = commandersView(writer);
  const view = element("div", { className: "match-stats" }, [wind.view, commanders.view]);
  return {
    view,
    update(speed, counts) {
      wind.update(speed);
      commanders.update(counts);
      view.hidden = speed === null && counts === null;
    },
  };
}

/** Draws the strip into `view`: {update({row, splits, wind, commanders})}. */
export function mountResourceView(view) {
  const writer = new DomWriter();
  const chosen = chosenPlayer(writer);
  const teams = teamComparison();
  const stats = matchStats(writer);
  view.append(
    element("div", { className: "view meters" }, [
      chosen.line,
      teams.view,
      stats.view,
      chosen.details,
    ]),
  );
  return {
    // Each null where it is not shown. row: chosenRow; splits: {metal, energy}; wind: its speed;
    // commanders: commandersFor.
    update({ row, splits, wind, commanders }) {
      chosen.update(row);
      teams.update(splits);
      stats.update(wind, commanders);
    },
  };
}
