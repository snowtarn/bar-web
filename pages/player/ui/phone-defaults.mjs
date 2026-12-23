// What the skirmish and the engine page start from on a touch screen: a lower quality preset, and
// BAR's panels larger (BAR's `ui_scale`) so that buttons can be hit with a finger. Music starts off
// by the page's own switch (sound/music-default.mjs): BAR's would silence that switch.

import { PHONE_SHORT_SIDE } from "../../ui/layout.mjs";

// By the short side however the screen is held: BAR's panels read it once when they load, so a
// game started upright (touch-orders.mjs asks for a turn) has the phone's scale once turned.
const UI_SCALE = Object.freeze({ phone: 1.8, tablet: 1.2, computer: 1 });

export function uiScaleOf({ coarse, width, height }) {
  if (!coarse) return UI_SCALE.computer;
  return Math.min(width, height) < PHONE_SHORT_SIDE ? UI_SCALE.phone : UI_SCALE.tablet;
}

export const startPreset = (coarse, normal) => (coarse ? "low" : normal);

// Left out on a touch screen: the phone bar has their jobs (skirmish/phone-bar.mjs,
// phone-menu.mjs). Idle builders and control groups are too big for a phone: the project
// owner's decision. null on a computer: all panels.
const ORDER_MENU = "gui_ordermenu.lua";
export const MENU_BUTTONS = "gui_top_bar_buttons.lua";
export const TOP_BAR = "gui_top_bar.lua"; // the phone has its own resource bar (skirmish/phone-resources.mjs)
const PLAYERS_LIST = "gui_advplayerslist.lua"; // the phone has its own sheet (skirmish/phone-players.mjs)
export const CHAT = "gui_chat.lua"; // the phone has its own chat (skirmish/phone-chat.mjs)
const IDLE_BUILDERS = "gui_idle_builders.lua";
const UNIT_GROUPS = "gui_unitgroups.lua";
const LEFT_OUT = [
  ORDER_MENU,
  MENU_BUTTONS,
  TOP_BAR,
  PLAYERS_LIST,
  CHAT,
  IDLE_BUILDERS,
  UNIT_GROUPS,
];
export const phonePanels = (coarse, files) =>
  coarse ? files.filter((file) => !LEFT_OUT.includes(file)) : null;

export function phoneBarSettings(screen) {
  if (!screen.coarse) return {};
  return { ui_scale: `${uiScaleOf(screen)}` };
}
