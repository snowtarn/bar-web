import assert from "node:assert/strict";
import { test } from "node:test";
import { Toggle } from "../toggle.mjs";
import { markMetricChoices, metricChoices } from "./wiring.mjs";

// Two ally teams with damage and units alive: two metrics to choose from.
const stats = {
  teams: [
    { team: 0, allyTeam: 0 },
    { team: 1, allyTeam: 1 },
  ],
  unitsAlive: [[1], [2]],
  damageTaken: [[0], [5]],
};

function fakeButton(label, onClick) {
  const classes = new Set();
  return {
    label,
    dataset: {},
    click: onClick,
    classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
    isOn: () => classes.has("on"),
  };
}

// The menu's graph buttons over a bar whose metric change marks them, as the interface wires it.
function graphMenu(metric) {
  const ctx = { stats, graphToggle: new Toggle() };
  const buttons = metricChoices(ctx, (label, _title, onClick) => fakeButton(label, onClick));
  ctx.bar = {
    metric,
    setMetric(id) {
      this.metric = id;
      markMetricChoices(buttons, id);
    },
  };
  markMetricChoices(buttons, metric);
  return { ctx, buttons, byLabel: (label) => buttons.find((b) => b.label === label) };
}

const marked = (buttons) => buttons.filter((b) => b.isOn()).map((b) => b.label);

test("the button of the metric shown is marked", () => {
  const { buttons } = graphMenu("damage");
  assert.deepEqual(marked(buttons), ["Damage taken"]);
});

test("choosing a metric marks its button and only it", () => {
  const { ctx, buttons, byLabel } = graphMenu("damage");
  byLabel("Units alive").click();
  assert.equal(ctx.bar.metric, "units");
  assert.deepEqual(marked(buttons), ["Units alive"]);
});

test("choosing it again goes back and marks the one before", () => {
  const { buttons, byLabel } = graphMenu("damage");
  byLabel("Units alive").click();
  byLabel("Units alive").click();
  assert.deepEqual(marked(buttons), ["Damage taken"]);
});
