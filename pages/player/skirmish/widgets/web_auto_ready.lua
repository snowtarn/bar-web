function widget:GetInfo()
  return {
    name = "Web auto ready",
    desc = "Starts the game where the start script lets players place their start",
    author = "bar-web",
    license = "GNU GPL, v2 or later",
    layer = 1000000,
    enabled = true,
  }
end

local CHOOSE_IN_GAME = 2
local RETRY_UPDATES = 600
local updates = 0

local function waitingToStart()
  return Game.startPosType == CHOOSE_IN_GAME and Spring.GetGameFrame() == 0
    and not Spring.GetSpectatingState()
end

-- The first Update may come before the server has the player in the game, so the command is
-- repeated until the game has started (the widget then gets no pre-game Updates).
function widget:Update()
  updates = updates + 1
  if updates % RETRY_UPDATES ~= 1 or not waitingToStart() then return end
  Spring.SendCommands("forcestart")
end
