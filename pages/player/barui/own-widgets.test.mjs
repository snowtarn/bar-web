import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DATA_SOURCE_WIDGET } from "../skirmish/widgets/luaui-data-source.mjs";
import { netPlayerWidget } from "../spectate/worker/luaui-net-player.mjs";
import { RANGE_WIDGETS, rangeWidgetText } from "./option-settings.mjs";
import { overlayWidgetText } from "./overlay-setting.mjs";
import { resetWidgetText } from "./reset-settings.mjs";

const file = (name) =>
  readFileSync(new URL(`../skirmish/widgets/${name}`, import.meta.url), "utf8");

// BAR's settings window leaves out the switches of the widgets that carry this (lua/bridge.lua).
test("every widget the page writes carries the mark of its own", () => {
  const widgets = [
    DATA_SOURCE_WIDGET,
    netPlayerWidget(),
    file("web_auto_ready.lua"),
    file("web_pause.lua"),
    overlayWidgetText(true),
    resetWidgetText(),
    ...RANGE_WIDGETS.map((range) => rangeWidgetText(range, true)),
  ];
  for (const text of widgets) assert.match(text, /author = "bar-web",/);
});
