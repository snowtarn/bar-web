import assert from "node:assert/strict";
import { test } from "node:test";
import { orbsOf, tableModule } from "./write-orb-table.ts";

const WIDGET = `
local fusion = table.merge(defaults, {
	pos = { 0, 51, 0 },
	size = 23,
	--colormap1 = { {1, 1, 1, 1} },
})

local gate = table.merge(defaults, {
	pos = { 0, 23.5, -5 },
	size = 14.5,
	colormap1 = { { 0.9, 0.9, 1, 0.75 }, { 0, 0, 0, 0 } },
	colormap2 = { { 0.2, 0.6, 0.2, 0.4 } },
})

local UnitEffects = {
	["corfus"] = {
		{ class = 'ShieldSphere', options = fusion },
		{ class = 'ShieldJitter', options = { life = math.huge, size = 99 } },
	},
	["armfgate"] = {
		{ class = 'ShieldSphere', options = table.merge(gate, { pos = { 0, 25, 0 } }) },
	},
}
`;

// The widget's lines end as Windows ends them.
const TEXT = WIDGET.replaceAll("\n", "\r\n");

test("an orb has the named options, changed where the unit says so, and the first of its colours", () => {
  assert.deepEqual(orbsOf(TEXT), [
    ["armfgate", [0, 25, 0, 14.5, 0.9, 0.9, 1, 0.2, 0.6, 0.2]],
    ["corfus", [0, 51, 0, 23]],
  ]);
});

test("the module names the commit and has one line a unit", () => {
  const text = tableModule([["corfus", [0, 51, 0, 23]]], "4e0b241e");
  assert.match(text, /from BAR 4e0b241e/);
  assert.match(text, /^ {2}corfus: \[0,51,0,23\],$/m);
});
