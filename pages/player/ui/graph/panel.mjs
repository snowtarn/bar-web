// The graph over the playback bar: a label with the metric and its value, which opens the list of
// metrics, the scale at the graph's right end (on a phone the label names the top), event markers that show a tip and seek on a tap (merged ones open a
// list), and the legend the gear menu's "About" opens.

import { amount } from "../../../ui/amount.mjs";
import { clock } from "../../../ui/clock.mjs";
import { element, tagTracked } from "../../../ui/dom.mjs";
import { icon } from "../../../ui/icons.mjs";
import { dismissOnPress } from "../dismiss.mjs";
import { shortcutSections } from "../shortcuts.mjs";
import { drawGraph } from "./draw.mjs";
import { availableMetrics, metricById, scaleTexts, valuesAt } from "./metrics.mjs";
import { eventText, legendKinds, markers, writtenCounts } from "./model.mjs";

const MERGE_PX = 16; // markers of a kind closer than this on screen are one
const COUNT_PX = 14; // the room a count takes
const TIP_MS = 2500;

function buildPanel(bar) {
  const metric = tagTracked(
    element("button", { type: "button", className: "metric" }, [
      element("span", { className: "name" }),
      element("span", { className: "value" }),
    ]),
    "graph",
  );
  metric.setAttribute("aria-haspopup", "true");
  metric.setAttribute("aria-expanded", "false");
  const metrics = element("div", { className: "marker-list metric-list view", hidden: true });
  const label = element("div", { className: "graph-label" }, [metric]);
  const legend = element("div", { id: "bar-legend", className: "ui view", hidden: true });
  const tip = element("div", { className: "marker-tip", hidden: true });
  const list = element("div", { className: "marker-list view", hidden: true });
  const hoverLine = element("div", { className: "hover-line", hidden: true });
  const scale = element("div", { className: "graph-scale", ariaHidden: "true" }, [
    element("span"),
    element("span"),
  ]);
  bar.ui.graph.append(hoverLine, scale);
  bar.ui.bar.append(label, tip, list, metrics);
  bar.ui.bar.parentElement.append(legend);
  return { metric, metrics, label, legend, tip, list, hoverLine, scale };
}

function legendContent(o) {
  const stats = o.stats();
  const m = metricById(o.metric());
  const parts = [element("h3", { textContent: "Graph" })];
  if (m)
    parts.push(
      element("p", {
        textContent: `${m.label}${m.per ? ` ${m.per}` : ""}, ${
          o.spoilers() ? "one line per team" : "all teams together"
        }. The scale runs from 0 to the highest value shown.`,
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
  parts.push(...marksPart(o.ownMarks()));
  parts.push(...keyboardPart(o.cameraKeys, o.shortcuts));
  return parts;
}

function markerShape({ kind, shape = "", icon: name }) {
  if (name) return icon(name, 12);
  return element("span", { className: "marker-shape", dataset: { kind, shape } });
}

function marksPart(ownMarks) {
  const title = element("h3", { textContent: "Marks, press one to go there" });
  const kinds = legendKinds(ownMarks).map((kind) =>
    element("li", {}, [markerShape(kind), kind.label]),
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

const NO_ONES = "#ddd";

function colourOf(o, e) {
  if (e.colour) return e.colour;
  if (e.team !== undefined) return o.teamColour(e.team);
  return e.allyTeam === undefined ? NO_ONES : o.allyColour(e.allyTeam);
}

export function mountGraphPanel(bar, o) {
  const ui = buildPanel(bar);
  const state = { markers: [], tipTimer: 0, hoverFrame: null, top: 0 };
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

  const markerButton = (m, counted) => {
    const text = m.count > 1 ? `${m.label} (${m.count}, tap for the list)` : textOf(m);
    const b = element(
      "button",
      {
        type: "button",
        className: m.own ? "marker own" : "marker",
        dataset: {
          tracked: "seek",
          kind: m.kind,
          shape: m.shape ?? "",
          count: counted ? String(m.count) : "",
        },
        title: text,
        ariaLabel: text,
        style: `left: ${(m.at * 100).toFixed(2)}%; --marker: ${colourOf(o, m)}`,
      },
      m.icon ? [icon(m.icon, 12)] : [],
    );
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
    const width = Math.max(1, bar.ui.graph.clientWidth);
    const marked = {
      frames: o.stats()?.frames ?? o.frames,
      events: [...(o.stats()?.events ?? []), ...o.ownMarks()],
    };
    state.markers = markers(marked, { mergeWithin: MERGE_PX / width });
    const counted = writtenCounts(state.markers, COUNT_PX / width);
    bar.ui.marks.replaceChildren(...state.markers.map((m) => markerButton(m, counted.has(m))));
  };

  const readout = (frame) => {
    const stats = o.stats();
    const m = metricById(o.metric());
    ui.metric.firstChild.textContent = m?.label ?? "";
    if (!stats || !m) {
      ui.metric.lastChild.textContent = "";
      return;
    }
    const at = state.hoverFrame ?? frame;
    const v = valuesAt(stats, m.id, at);
    const value = (x) => (x === null ? "–" : amount(x));
    const values = o.spoilers()
      ? v.perAlly.map((p) =>
          element("span", {
            textContent: value(p.value),
            style: `color: ${o.allyColour(p.allyTeam)}`,
          }),
        )
      : [element("span", { textContent: value(v.total) })];
    const top = element("span", {
      className: "top",
      textContent: `of ${amount(state.top)}${m.unit}`,
    });
    const unit = element("span", { className: "unit", textContent: m.unit });
    ui.metric.lastChild.replaceChildren(...values, unit, top);
    ui.metric.title = `${m.label} at ${clock(at)}`;
  };

  const showScale = () => {
    const texts = scaleTexts(state.top, metricById(o.metric())?.unit ?? "");
    for (const [i, text] of texts.entries()) ui.scale.children[i].textContent = text;
  };

  const setMetricsOpen = (open) => {
    if (open === !ui.metrics.hidden) return;
    ui.metrics.hidden = !open;
    ui.metric.setAttribute("aria-expanded", String(open));
    o.onMetricsOpen(open);
  };

  const metricButton = ({ id, label }) => {
    const chosen = id === o.metric();
    const b = tagTracked(
      element("button", { type: "button", textContent: label, className: chosen ? "on" : "" }),
      "graph",
    );
    b.setAttribute("aria-pressed", String(chosen));
    b.addEventListener("click", () => {
      setMetricsOpen(false);
      if (!chosen) o.onMetric(id);
    });
    return b;
  };

  ui.metric.addEventListener("click", () => {
    if (!ui.metrics.hidden) return setMetricsOpen(false);
    ui.metrics.replaceChildren(...availableMetrics(o.stats()).map(metricButton));
    setMetricsOpen(true);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!ui.list.hidden && !ui.list.contains(e.target)) ui.list.hidden = true;
    if (!ui.metrics.contains(e.target) && !ui.metric.contains(e.target)) setMetricsOpen(false);
  });
  dismissOnPress(ui.legend);

  const showLegend = () => {
    ui.legend.replaceChildren(...legendContent(o));
    ui.legend.hidden = false;
  };

  return {
    ui,
    draw() {
      drawMarkers();
      const drawn = drawGraph(bar.ui.canvas, o.stats(), {
        metric: o.metric(),
        spoilers: o.spoilers(),
        allyColour: o.allyColour,
      });
      state.top = drawn?.max ?? 0;
      showScale();
      if (!ui.legend.hidden) ui.legend.replaceChildren(...legendContent(o));
    },
    readout,
    get metricsOpen() {
      return !ui.metrics.hidden;
    },
    closeMetrics: () => setMetricsOpen(false),
    showLegend,
    toggleLegend() {
      if (ui.legend.hidden) showLegend();
      else ui.legend.hidden = true;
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
