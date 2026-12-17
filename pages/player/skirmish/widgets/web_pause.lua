function widget:GetInfo()
  return {
    name = "Web pause",
    desc = "Keeps who paused the game, the server's frame and the game's end, for the page",
    author = "bar-web",
    license = "GNU GPL, v2 or later",
    layer = 0,
    enabled = true,
  }
end

function widget:GamePaused(playerID, paused)
  local name = Spring.GetPlayerInfo(playerID, false)
  WG.barwebPause = { paused = paused and true or false, by = name or "" }
end

function widget:GameProgress(serverFrame)
  WG.barwebServerFrame = serverFrame
end

function widget:GameOver()
  WG.barwebGameOver = true
end

function widget:Shutdown()
  WG.barwebPause = nil
  WG.barwebServerFrame = nil
  WG.barwebGameOver = nil
end
