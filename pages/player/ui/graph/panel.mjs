// The graph over the playback bar: a metric label with its value, event markers that show a tip
// and seek on a tap (merged ones open a list), and the legend the gear menu's "About" opens.

import { clock } from "../../../ui/clock.mjs";
import { element, tagTracked } from "../../../ui/dom.mjs";
import { amount } from "../../viewer/hud-model.mjs";
import { dismissOnPress } from "../dismiss.mjs";
import { shortcutSections } from "../shortcuts.mjs";
import { drawGraph } from "./draw.mjs";
import { metricById, valuesAt } from "./metrics.mjs";
import { eventText, MARKER_LABELS, markers } from "./model.mjs";

const MERGE_PX = 16; // markers of a kind closer than this on screen are one
const TIP_MS = 2500;

function buildPanel(bar) {
  const metric = tagTracked(
    element("button", { type: "button", className: "metric" }, [
      element("span", { className: "name" }),
      element("span", { className: "value" }),
    ]),
    "graph",
  );
  const label = element("div", { className: "graph-label" }, [metric]);
  const legend = element("div", { id: "bar-legend", className: "ui view", hidden: true });
  const tip = element("div", { className: "marker-tip", hidden: true });
  const list = element("div", { className: "marker-list view", hidden: true });
  const hoverLine = element("div", { className: "hover-line", hidden: true });
  bar.ui.graph.append(hoverLine);
  bar.ui.bar.append(label, tip, list);
  bar.ui.bar.parentElement.append(legend);
  return { metric, label, legend, tip, list, hoverLine };
}

function legendContent(o) {
  const stats = o.stats();
  const m = metricById(o.metric());
  const parts = [element("h3", { textContent: "Graph" })];
  if (m)
    parts.push(
      element("p", {
        textContent: `${m.label}${m.per ? ` ${m.per}` : ""}, ${
          o.spoilers() ? "one line per team" : "all teams together (spoilers off)"
        }; a linear scale from 0 to the highest value shown. Tap its name to change it.`,
      }),
    );
  if (stats && o.spoilers())
    parts.push(
      element(
        "div",
        { className: "teams" },
        [...new Set(stats.teams.map((t) => t.allyTeam))]
          .sort((a, b) => a - b)
          .map((a) =>
            element("span", { className: "swatch-line", style: `--c: ${o.allyColour(a)}` }, [
              o.allyName(a),
            ]),
          ),
      ),
    );
  parts.push(...marksPart(o.spoilers()));
  parts.push(...keyboardPart(o.cameraKeys, o.shortcuts));
  return parts;
}

// The game's events are spoilers, so without spoilers only where they are.
function marksPart(spoilers) {
  const title = element("h3", { textContent: "Marks (tap: go there; again: back)" });
  if (!spoilers)
    return [title, element("p", { textContent: "The game's events show with spoilers on." })];
  const kinds = Object.entries(MARKER_LABELS).map(([kind, text]) =>
    element("li", {}, [element("span", { className: "marker-shape", dataset: { kind } }), text]),
  );
  return [title, element("ul", { className: "kinds" }, kinds)];
}

function keysElements(groups) {
  return groups.flatMap((group, i) => [
    ...(i > 0 ? [" or "] : []),
    ...group.map((key) => element("kbd", { textContent: key })),
  ]);
}

function keyboardPart(cameraKeys, shortcuts) {
  const rows = shortcutSections(cameraKeys, shortcuts).flatMap(({ rows }, i) =>
    rows.flatMap(([keys, does], j) => [
      element("dt", { className: i > 0 && j === 0 ? "next" : "" }, keysElements(keys)),
      element("dd", { className: i > 0 && j === 0 ? "next" : "", textContent: does }),
    ]),
  );
  return [
    element("h3", { className: "keys", textContent: "Keyboard" }),
    element("dl", { className: "keys" }, rows),
  ];
}

function colourOf(o, e) {
  return e.team !== undefined ? o.teamColour(e.team) : o.allyColour(e.allyTeam);
}

export function mountGraphPanel(bar, o) {
  const ui = buildPanel(bar);
  const state = { markers: [], tipTimer: 0, hoverFrame: null };
  const names = { teamName: o.teamName, allyName: o.allyName, clock };
  const textOf = (e) => eventText(e, names);

  const place = (popup, button) => {
    const r = button.getBoundingClientRect();
    const box = bar.ui.bar.getBoundingClientRect();
    const centre = r.left - box.left + r.width / 2 - popup.offsetWidth / 2;
    popup.style.left = `${Math.max(4, Math.min(box.width - popup.offsetWidth - 4, centre))}px`;
  };

  const showTip = (button, text) => {
    ui.tip.textContent = text;
    ui.tip.hidden = false;
    place(ui.tip, button);
    clearTimeout(state.tipTimer);
    state.tipTimer = setTimeout(() => {
      ui.tip.hidden = true;
    }, TIP_MS);
  };

  const openList = (button, m) => {
    ui.list.replaceChildren(
      ...m.events.map((e) => {
        const b = tagTracked(element("button", { type: "button", textContent: textOf(e) }), "seek");
        b.addEventListener("click", () => {
          ui.list.hidden = true;
          o.onEvent(e);
        });
        return b;
      }),
    );
    ui.list.hidden = false;
    place(ui.list, button);
  };

  const markerButton = (m) => {
    const text = m.count > 1 ? `${m.label} (${m.count}, tap for the list)` : textOf(m);
    const b = element("button", {
      type: "button",
      className: "marker",
      dataset: { tracked: "seek", kind: m.kind, count: m.count > 1 ? String(m.count) : "" },
      title: text,
      ariaLabel: text,
      style: `left: ${(m.at * 100).toFixed(2)}%; --marker: ${colourOf(o, m)}`,
    });
    b.addEventListener("pointerdown", (e) => e.stopPropagation()); // not a drag on the graph
    b.addEventListener("pointerenter", (e) => e.pointerType === "mouse" && showTip(b, text));
    b.addEventListener("click", () => {
      if (m.count > 1) return openList(b, m);
      showTip(b, textOf(m));
      o.onEvent(m.events[0]);
    });
    return b;
  };

  const drawMarkers = () => {
    const stats = o.stats();
    state.markers = stats
      ? markers(stats, {
          spoilers: o.spoilers(),
          mergeWithin: MERGE_PX / Math.max(1, bar.ui.graph.clientWidth),
        })
      : [];
    bar.ui.marks.replaceChildren(...state.markers.map(markerButton));
  };

  const readout = (frame) => {
    const stats = o.stats();
    const m = metricById(o.metric());
    ui.metric.firstChild.textContent = m ? m.short : "";
    if (!stats || !m) {
      ui.metric.lastChild.textContent = "";
      return;
    }
    const at = state.hoverFrame ?? frame;
    const v = valuesAt(stats, m.id, at);
    const value = (x) => (x === null ? "–" : `${amount(x)}${m.unit}`);
    if (o.spoilers())
      ui.metric.lastChild.replaceChildren(
        ...v.perAlly.map((p) =>
          element("span", {
            textContent: value(p.value),
            style: `color: ${o.allyColour(p.allyTeam)}`,
          }),
        ),
      );
    else ui.metric.lastChild.textContent = value(v.total);
    ui.metric.title = `${m.label} at ${clock(at)} (tap: another graph)`;
  };

  ui.metric.addEventListener("click", () => {
    o.onMetricTap();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!ui.list.hidden && !ui.list.contains(e.target)) ui.list.hidden = true;
  });
  dismissOnPress(ui.legend);

  return {
    ui,
    draw() {
      drawMarkers();
      drawGraph(bar.ui.canvas, o.stats(), {
        metric: o.metric(),
        spoilers: o.spoilers(),
        allyColour: o.allyColour,
      });
      if (!ui.legend.hidden) ui.legend.replaceChildren(...legendContent(o));
    },
    readout,
    showLegend() {
      ui.legend.replaceChildren(...legendContent(o));
      ui.legend.hidden = false;
    },
    hover(frame, fraction) {
      state.hoverFrame = frame;
      ui.hoverLine.hidden = frame === null;
      if (frame !== null) ui.hoverLine.style.left = `${(fraction * 100).toFixed(2)}%`;
    },
    get markers() {
      return state.markers;
    },
  };
}
