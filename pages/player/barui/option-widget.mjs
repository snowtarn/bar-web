// Lua source of a stand-in widget that adds one option to BAR's settings window (WG.options).
// The window shows a new value only when the option is removed and added anew, hence `stale`.
// `state`, `onchange` and `stale` are Lua snippets: shared locals and two function bodies.

const luaValue = (value) => (typeof value === "string" ? JSON.stringify(value) : String(value));

const optionFields = (option) =>
  Object.entries(option)
    .map(([key, value]) => `  ${key} = ${luaValue(value)},`)
    .join("\n");

export function optionWidgetText({ option, info, state, onchange, stale }) {
  return `local OPTION = {
${optionFields(option)}
}

local added = false
${state}

function widget:GetInfo()
  return {
    name = ${JSON.stringify(info.name)},
    desc = ${JSON.stringify(info.desc)},
    author = "bar-web",
    license = "GNU GPL, v2 or later",
    layer = 0,
    enabled = true,
  }
end

OPTION.onchange = function(_, value)
${onchange}
end

local function stale()
${stale}
end

function widget:Update()
  local options = WG.options
  if not options then
    return
  end
  if not added then
    options.addOption(OPTION)
    added = true
  elseif stale() then
    options.removeOption(OPTION.id)
    options.addOption(OPTION)
  end
end

function widget:Shutdown()
  if WG.options and added then
    WG.options.removeOption(OPTION.id)
  end
end
`;
}
