import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILD_MENU, buildingAt } from "./build-menu.mjs";

const picture = (panel, texture) => [{ panel, texture, rect: [0, 500, 80, 580] }];

test("a press on a building of the build menu is told from one on its tabs and other panels", () => {
  assert.equal(buildingAt(picture(BUILD_MENU, "unitpics/ARMMEX.DDS"), [40, 540]), true);
  assert.equal(buildingAt(picture(BUILD_MENU, "unitpics/ARMMEX.DDS"), [90, 540]), false);
  assert.equal(
    buildingAt(picture(BUILD_MENU, "LuaUI/Images/groupicons/energy.png"), [40, 540]),
    false,
  );
  assert.equal(buildingAt(picture("gui_info.lua", "unitpics/ARMCOM.DDS"), [40, 540]), false);
});
