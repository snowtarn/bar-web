// Parses BAR's settings files: springsettings.cfg and the widgets' saved data.

// Named after Game.gameShortName.
export const WIDGET_DATA_PATH = "LuaUI/Config/BYAR.lua";

export function parseConfig(text) {
  const config = {};
  for (const line of text.split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) config[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return config;
}

export function changedConfig(before, after) {
  return Object.fromEntries(Object.entries(after).filter(([key, text]) => before[key] !== text));
}
