// The wrecks' part of our LuaUI data source's "states" answer (luaui-data-source.mjs), as BAR's
// health bars widget (gui_healthbars_gl4.lua) shows them:
//
//   reclaimed    "id percent ...": how much is left of each wreck someone took from
//   resurrected  "id percent ...": how far each is resurrected
//
// BAR's gadget (unit_healthbars_widget_forwarding.lua) names a wreck once, when work on it is first
// in sight; only those are asked for. The engine tells nothing of a wreck out of sight.

export const WRECK_BARS_LUA = `
local workedOn = {} -- wrecks -> true

function widget:FeatureReclaimStartedHealthbars(id) workedOn[id] = true end
function widget:FeatureDestroyed(id) workedOn[id] = nil end

local function wreckBars(answer)
  local reclaimed, resurrected = {}, {}
  for id in pairs(workedOn) do
    local _, _, progress = Spring.GetFeatureHealth(id)
    local _, _, _, _, left = Spring.GetFeatureResources(id)
    if left and left < 1 then reclaimed[#reclaimed + 1] = id .. " " .. math.floor(100 * left) end
    if progress and progress > 0 then
      resurrected[#resurrected + 1] = id .. " " .. math.floor(100 * progress)
    end
  end
  answer.reclaimed = table.concat(reclaimed, " ")
  answer.resurrected = table.concat(resurrected, " ")
end
`;
